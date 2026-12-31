import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createThrottle } from '../server/upstream.js';
import { startMocks } from './mock-services.js';

let mocks;
let server;
let base;

before(async () => {
  mocks = await startMocks();
  const config = loadConfig({ ...mocks.env, CONTACT: 'me@example.com', PHOTON_INTERVAL_MS: '0', OSRM_INTERVAL_MS: '150' });
  server = createApp(config).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  server.closeAllConnections();
  await mocks.close();
});

const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json() };
};

test('car menus handle lists, single entries and XML', async () => {
  assert.deepEqual((await get('/api/cars/makes?year=2020')).body.map((m) => m.text), ['BMW', 'Honda', 'Tesla']);
  assert.deepEqual((await get('/api/cars/makes?year=2012')).body, [{ text: 'Ford', value: 'Ford' }]);
  assert.deepEqual((await get('/api/cars/options?year=2012&make=Ford&model=E150%20Van%20FFV')).body, [
    { text: 'Auto 4-spd, 8 cyl, 4.6 L & FFV', value: '31873' },
  ]);
});

test('car records give MPG and the right grade of gas', async () => {
  const ford = (await get('/api/cars/31873')).body;
  assert.equal(ford.name, '2012 Ford E150 Van FFV');
  assert.deepEqual(ford.mpg, { combined: 15, city: 13, highway: 17 });
  assert.equal(ford.grade, 'regular');
  assert.equal((await get('/api/cars/300')).body.grade, 'premium');
});

test('electric cars have no gas MPG', async () => {
  const tesla = (await get('/api/cars/200')).body;
  assert.equal(tesla.mpg, null);
  assert.equal(tesla.fuel, 'Electricity');
});

test('gas prices are numbers', async () => {
  assert.deepEqual((await get('/api/gas-prices')).body, { regular: 3.05, midgrade: 3.55, premium: 3.92, diesel: 3.7 });
});

test('state prices come in route order with the median of each fuel', async () => {
  const { body } = await get('/api/state-prices?states=MA,CT,NY');
  assert.equal(body.date, '12/31/26');
  assert.deepEqual(body.states.map((s) => [s.name, s.regular]), [['Massachusetts', 3], ['Connecticut', 3.2], ['New York', 3.1]]);
  assert.deepEqual(body.median, { regular: 3.1, midgrade: 3.6, premium: 4, diesel: 4.2 });
  await get('/api/state-prices?states=TX');
  assert.equal(mocks.calls.filter((c) => c.path === '/aaa').length, 1, 'AAA is asked once');
});

test('AAA is not asked again right after it refuses, and can be turned off', async () => {
  const run = async (AAA_URL, times) => {
    const app = createApp(loadConfig({ AAA_URL })).listen(0);
    await new Promise((resolve) => app.once('listening', resolve));
    let res;
    for (let i = 0; i < times; i += 1) res = await fetch(`http://127.0.0.1:${app.address().port}/api/state-prices?states=MA`);
    const body = await res.json();
    app.close();
    app.closeAllConnections();
    return { status: res.status, error: body.error };
  };
  const refused = await run(`${mocks.env.EPA_URL}/refused`, 3);
  assert.equal(refused.status, 502);
  assert.match(refused.error, /AAA did not give out its prices/);
  assert.equal(mocks.calls.filter((c) => c.path === '/refused').length, 1);
  assert.match((await run('off', 1)).error, /turned off/);
});

test('place search returns each place once, and is cached', async () => {
  const { body } = await get('/api/places?q=Boston');
  assert.deepEqual(body, [{ name: 'Boston', label: 'Boston, Massachusetts, United States', lat: 42.3554, lon: -71.0588 }]);
  const before = mocks.calls.length;
  await get('/api/places?q=boston');
  assert.equal(mocks.calls.length, before);
});

test('route gives miles and a [lat, lon] path', async () => {
  const { body } = await get('/api/route?from=42.3554,-71.0588&to=40.7127,-74.006');
  assert.ok(Math.abs(body.miles - 214.994) < 0.01);
  assert.deepEqual(body.path[0], [42.3554, -71.0588]);
  assert.deepEqual(body.states.map((s) => s.code), ['MA', 'CT', 'NY']);
});

test('problems come back as readable messages', async () => {
  const noRoad = await get('/api/route?from=42.3554,-71.0588&to=21.3045,-157.8557');
  assert.equal(noRoad.status, 422);
  assert.match(noRoad.body.error, /no driving route/);
  assert.equal((await get('/api/places?q=broken')).status, 502);
  assert.equal((await get('/api/cars/999')).status, 404);
  const down = await get('/api/cars/503');
  assert.equal(down.status, 502);
  assert.match(down.body.error, /fueleconomy.gov\) is down/);
  for (const bad of ['/api/places?q=ab', '/api/route?from=1&to=2', '/api/route?from=95,0&to=1,1', '/api/cars/abc',
    '/api/cars/makes?year=20', '/api/state-prices', '/api/state-prices?states=Ohio', '/api/cars/makes?year=2020&year=2021']) {
    assert.equal((await get(bad)).status, 400, bad);
  }
  assert.equal((await get('/api/nothing')).status, 404);
});

test('calls to the route service are spaced out and identify the app', async () => {
  const start = mocks.calls.length;
  await Promise.all([1, 2, 3].map((n) => get(`/api/route?from=4${n},-71&to=40,-74`)));
  const calls = mocks.calls.slice(start);
  assert.equal(calls.length, 3);
  assert.ok(calls[2].time - calls[0].time >= 280, `${calls[2].time - calls[0].time} ms`);
  assert.equal(calls[0].agent, 'GasCalculator/2.1 (me@example.com)');
});

test('a long queue turns callers away', async () => {
  const slot = createThrottle(20, 2);
  const results = await Promise.allSettled([1, 2, 3, 4].map((n) => slot(async () => n)));
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
});

test('a service that is down gives a 502', async () => {
  const app = createApp(loadConfig({ EPA_URL: 'http://127.0.0.1:1' })).listen(0);
  await new Promise((resolve) => app.once('listening', resolve));
  const res = await fetch(`http://127.0.0.1:${app.address().port}/api/cars/years`);
  assert.equal(res.status, 502);
  app.close();
  app.closeAllConnections();
});
