import test from 'node:test';
import assert from 'node:assert/strict';
import { median, parseAaaPage } from '../server/aaa.js';
import { decodePolyline, thin } from '../server/maps.js';
import { STATES, stateAt, statesOnRoute } from '../server/states.js';
import { aaaPage, encodePolyline } from './mock-services.js';

const codes = (path) => statesOnRoute(path).map((s) => s.code);

test('finds states in driving order', () => {
  // Los Angeles, Barstow, Las Vegas, Mesquite, Littlefield, St George, Salt Lake City
  assert.deepEqual(
    codes([[34.05, -118.24], [34.9, -117.02], [36.17, -115.14], [36.8, -114.07], [36.89, -113.93], [37.1, -113.58], [40.76, -111.89]]),
    ['CA', 'NV', 'AZ', 'UT'],
  );
  // Washington DC, Baltimore, Wilmington, Philadelphia
  assert.deepEqual(codes([[38.9, -77.03], [39.29, -76.61], [39.74, -75.55], [39.95, -75.16]]), ['DC', 'MD', 'DE', 'PA']);
  assert.deepEqual(codes([[42.36, -71.06], [42.35, -71.07]]), ['MA']);
  assert.deepEqual(codes([[43.65, -79.38], [45.5, -73.57]]), [], 'Toronto to Montreal');
});

test('leaves out a state the road only touches', () => {
  // Along the 42nd parallel, dipping from New York into Pennsylvania for about half a mile
  assert.deepEqual(codes([[42.1, -76.5], [42.003, -76.5], [41.996, -76.5], [42.003, -76.499], [42.1, -76.4]]), ['NY']);
});

test('knows every state', () => {
  assert.equal(STATES.length, 51);
  assert.equal(stateAt(61.2, -149.9)?.code, 'AK');
  assert.equal(stateAt(21.33, -157.85)?.code, 'HI');
  assert.equal(stateAt(38.9, -77.03)?.code, 'DC');
});

test('median', () => {
  assert.equal(median([3, 5, 1]), 3);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([2, null]), 2);
  assert.equal(median([]), null);
});

test('reads the AAA page and refuses one it does not recognise', () => {
  const { date, prices } = parseAaaPage(aaaPage());
  assert.equal(date, '12/31/26');
  assert.equal(prices.size, 51);
  assert.deepEqual(prices.get('CT'), { regular: 3.2, midgrade: 3.7, premium: 4.1, diesel: 4.2 });
  // Columns are found by their headings, not their position.
  const swapped = aaaPage().replace('<th>Regular</th>', '<th>X</th>').replace('<th>Diesel</th>', '<th>Regular</th>').replace('<th>X</th>', '<th>Diesel</th>');
  assert.equal(parseAaaPage(swapped).prices.get('CT').diesel, 3.2);
  assert.throws(() => parseAaaPage('<html>Just a moment...</html>'), /could not be read/);
  assert.throws(() => parseAaaPage(aaaPage(STATES.slice(0, 5))), /could not be read/);
});

test('unpacks routes and thins long ones', () => {
  // The example in Google's description of the format
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  const path = Array.from({ length: 10001 }, (_, i) => [40, -100 + i / 1000]);
  assert.deepEqual(decodePolyline(encodePolyline(path)).at(-1), path.at(-1));
  const short = thin(path);
  assert.ok(short.length <= 2502);
  assert.deepEqual([short[0], short.at(-1)], [path[0], path.at(-1)]);
});
