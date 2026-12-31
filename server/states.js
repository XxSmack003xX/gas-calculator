// Finds the US states a route passes through, using Census Bureau state outlines.
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';

const CODES = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO',
  Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA',
  Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY',
  Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
  Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH',
  'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND',
  Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI',
  'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT',
  Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY',
};
export const STATES = Object.entries(CODES).map(([name, code]) => ({ code, name }));

const STEP = 0.25; // miles between the points that are checked
const MIN_MILES = 1; // less than this is a road touching a border, not a state to buy gas in

const topology = createRequire(import.meta.url)('us-atlas/states-10m.json');

const outlines = feature(topology, topology.objects.states)
  .features.filter((f) => CODES[f.properties.name])
  .map((f) => {
    const { type, coordinates } = f.geometry;
    const parts = (type === 'Polygon' ? [coordinates] : coordinates).map((rings) => {
      const lons = rings[0].map(([lon]) => lon);
      const lats = rings[0].map(([, lat]) => lat);
      return {
        rings,
        west: lons.reduce((a, b) => Math.min(a, b)),
        east: lons.reduce((a, b) => Math.max(a, b)),
        south: lats.reduce((a, b) => Math.min(a, b)),
        north: lats.reduce((a, b) => Math.max(a, b)),
      };
    });
    return { code: CODES[f.properties.name], name: f.properties.name, parts };
  });

// Even-odd rule over all rings, so holes count as outside.
function insideRings(rings, lat, lon) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [x1, y1] = ring[i];
      const [x2, y2] = ring[j];
      if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
    }
  }
  return inside;
}

const contains = (state, lat, lon) =>
  state.parts.some(
    (p) => lat >= p.south && lat <= p.north && lon >= p.west && lon <= p.east && insideRings(p.rings, lat, lon),
  );

export function stateAt(lat, lon, guess) {
  if (guess && contains(guess, lat, lon)) return guess;
  return outlines.find((state) => contains(state, lat, lon)) ?? null;
}

const RAD = Math.PI / 180;
function milesBetween([lat1, lon1], [lat2, lon2]) {
  const h =
    Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The states along a [lat, lon] path, in driving order. */
export function statesOnRoute(path) {
  const miles = new Map(); // keeps the order in which states are entered
  let current = null;
  const visit = ([lat, lon], distance) => {
    current = stateAt(lat, lon, current);
    if (current) miles.set(current, (miles.get(current) ?? 0) + distance);
  };

  // You can fill up where you set off and where you arrive, however short the stretch.
  visit(path[0], MIN_MILES);
  let untilNext = STEP;
  for (let i = 1; i < path.length; i += 1) {
    const [a, b] = [path[i - 1], path[i]];
    const length = milesBetween(a, b);
    let at = untilNext;
    for (; at <= length; at += STEP) {
      const t = at / length;
      visit([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], STEP);
    }
    untilNext = at - length;
  }
  visit(path.at(-1), MIN_MILES);

  return [...miles].filter(([, m]) => m >= MIN_MILES).map(([{ code, name }]) => ({ code, name }));
}
