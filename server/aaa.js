// Today's average gas prices by state, from AAA (gasprices.aaa.com).
//
// AAA has no data service, so this reads the table on its web page. AAA allows
// personal, non-commercial use as long as AAA is credited. Prices are fetched
// at most a few times a day, kept in memory only, and shown with a credit.
import { HttpError, createCache, request } from './upstream.js';
import { STATES } from './states.js';

const MINUTE = 60 * 1000;
export const GRADES = ['regular', 'midgrade', 'premium', 'diesel'];
const NOT_READABLE = 'The AAA price page has changed and could not be read.';

const cellText = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function gradeOf(heading) {
  if (/diesel/i.test(heading)) return 'diesel';
  if (/premium/i.test(heading)) return 'premium';
  if (/mid/i.test(heading)) return 'midgrade';
  if (/regular/i.test(heading)) return 'regular';
  return null;
}

function price(text) {
  const n = Number(/^\$?\s*(\d+(?:\.\d+)?)$/.exec(text)?.[1]);
  // Anything outside this range means a wrong column, not a price.
  return n > 0.5 && n < 25 ? n : null;
}

/** Reads the page into { date, prices: Map(code => { regular, midgrade, premium, diesel }) }. */
export function parseAaaPage(html) {
  const byName = new Map(STATES.map(({ name, code }) => [name.toLowerCase(), code]));
  const prices = new Map();
  let columns = null;

  for (const [, row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => cellText(cell));
    const grades = cells.map(gradeOf);
    if (GRADES.every((grade) => grades.includes(grade))) {
      columns = grades;
      continue;
    }
    const code = byName.get(cells[0]?.toLowerCase());
    if (!columns || !code) continue;
    const entry = Object.fromEntries(GRADES.map((grade) => [grade, price(cells[columns.indexOf(grade)] ?? '')]));
    if (entry.regular) prices.set(code, entry);
  }

  // A page with only a few states is not the table we expect.
  if (prices.size < 45) throw new HttpError(502, NOT_READABLE);
  const date = /price as of\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i.exec(cellText(html))?.[1] ?? null;
  return { date, prices };
}

/** The middle value, or halfway between the middle two. */
export function median(values) {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function createAaa(config) {
  // A refusal is remembered for a while too, so that AAA is not asked again on every trip.
  const cached = createCache({ ttl: 6 * 60 * MINUTE, failTtl: 15 * MINUTE });

  async function load() {
    const res = await request(config.aaaUrl, { config, service: 'AAA gas price', accept: 'text/html' });
    if (!res.ok) throw new HttpError(502, `AAA did not give out its prices (answer ${res.status}).`);
    try {
      return parseAaaPage(res.body);
    } catch (err) {
      console.error('AAA page could not be read');
      throw err;
    }
  }

  return {
    async forStates(codes) {
      if (!config.aaaUrl) throw new HttpError(503, 'AAA prices are turned off on this site.');
      const { date, prices } = await cached('page', load);
      const states = STATES.filter(({ code }) => codes.includes(code) && prices.has(code))
        .sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code))
        .map((state) => ({ ...state, ...prices.get(state.code) }));
      return {
        date,
        states,
        median: Object.fromEntries(GRADES.map((grade) => [grade, median(states.map((s) => s[grade]))])),
      };
    },
  };
}
