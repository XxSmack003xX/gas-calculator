// Car list, MPG ratings and average gas prices from the EPA (fueleconomy.gov).
import { HttpError, createCache, request } from './upstream.js';

const HOUR = 60 * 60 * 1000;

const decodeXml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

function parseXmlFields(xml) {
  const out = {};
  for (const [, tag, text] of xml.matchAll(/<(\w+)>([^<]*)<\/\1>/g)) out[tag] = decodeXml(text);
  return out;
}

// The service answers in JSON when asked, but its documentation only promises
// XML. Accept either one.
const isXml = (body) => body.trimStart().startsWith('<');

function parse(body, fromXml) {
  if (isXml(body)) return fromXml(body);
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(502, 'The car data service sent an answer that could not be read.');
  }
}

export function parseMenu(body) {
  if (!body.trim()) return [];
  const data = parse(body, (xml) => ({
    menuItem: [...xml.matchAll(/<menuItem>([\s\S]*?)<\/menuItem>/g)].map(([, item]) => parseXmlFields(item)),
  }));
  // A menu with one entry arrives as an object, and an empty one as null.
  const items = data?.menuItem ?? [];
  return (Array.isArray(items) ? items : [items]).map(({ text, value }) => ({
    text: String(text),
    value: String(value),
  }));
}

const positive = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Which average price applies to a fuel, or null if the car does not take gas or diesel. */
export function priceGrade(fuel = '') {
  if (/diesel/i.test(fuel)) return 'diesel';
  if (!/gasoline/i.test(fuel)) return null;
  if (/premium/i.test(fuel)) return 'premium';
  if (/midgrade/i.test(fuel)) return 'midgrade';
  return 'regular';
}

export function parseVehicle(body) {
  const v = parse(body, parseXmlFields);
  if (!v?.id) throw new HttpError(404, 'That car was not found.');
  const grade = priceGrade(v.fuelType1);
  return {
    id: String(v.id),
    name: [v.year, v.make, v.model].filter(Boolean).join(' '),
    fuel: v.fuelType1 || v.fuelType || 'Unknown fuel',
    grade,
    plugInHybrid: /plug-in/i.test(v.atvType || ''),
    // For electric, hydrogen and natural gas cars the EPA figures are "MPGe",
    // which would give a wrong gas cost, so they are left out.
    mpg: grade
      ? { combined: positive(v.comb08), city: positive(v.city08), highway: positive(v.highway08) }
      : null,
  };
}

export function parsePrices(body) {
  const p = parse(body, parseXmlFields) || {};
  return Object.fromEntries(['regular', 'midgrade', 'premium', 'diesel'].map((g) => [g, positive(p[g])]));
}

export function createCars(config) {
  const menus = createCache({ ttl: 24 * HOUR });
  const vehicles = createCache({ ttl: 24 * HOUR });
  const prices = createCache({ ttl: 6 * HOUR });

  async function get(path) {
    const res = await request(`${config.epaUrl}${path}`, { config, service: 'car data' });
    if (res.status === 404) throw new HttpError(404, 'That car was not found.');
    if (res.status === 503) throw new HttpError(502, 'The EPA car list (fueleconomy.gov) is down right now. Try again later.');
    if (!res.ok) throw new HttpError(502, 'The car data service had a problem. Try again in a minute.');
    return res.body;
  }

  return {
    menu(name, params) {
      const query = new URLSearchParams(params).toString();
      const path = `/vehicle/menu/${name}${query ? `?${query}` : ''}`;
      return menus(path, async () => parseMenu(await get(path)));
    },
    vehicle: (id) => vehicles(id, async () => parseVehicle(await get(`/vehicle/${id}`))),
    prices: () => prices('prices', async () => parsePrices(await get('/fuelprices'))),
  };
}
