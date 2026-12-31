// Stand-ins for the outside services, so the tests need no internet.
import http from 'node:http';

const menu = (...items) => ({ menuItem: items.map(([text, value = text]) => ({ text, value })) });

const VEHICLES = {
  // The XML sample published in the EPA service description.
  31873: `<?xml version="1.0"?><vehicle><id>31873</id><year>2012</year><make>Ford</make><model>E150 Van FFV</model>
    <city08>13</city08><highway08>17</highway08><comb08>15</comb08><fuelType>Gasoline or E85</fuelType>
    <fuelType1>Regular Gasoline</fuelType1><fuelType2>E85</fuelType2><atvType>FFV</atvType></vehicle>`,
  100: { id: '100', year: '2020', make: 'Honda', model: 'Accord', city08: '30', highway08: '38', comb08: '33', fuelType1: 'Regular Gasoline' },
  200: { id: '200', year: '2020', make: 'Tesla', model: 'Model 3', city08: '138', highway08: '124', comb08: '131', fuelType1: 'Electricity', atvType: 'EV' },
  300: { id: '300', year: '2020', make: 'BMW', model: '330i', city08: '26', highway08: '36', comb08: '30', fuelType1: 'Premium Gasoline' },
};

const place = (name, state, lon, lat) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { name, state, country: 'United States' },
});
const PLACES = [
  place('Boston', 'Massachusetts', -71.0588, 42.3554),
  place('New York', 'New York', -74.006, 40.7127),
  place('Honolulu', 'Hawaii', -157.8557, 21.3045),
];

export async function startMocks() {
  const calls = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://mock');
    const p = url.pathname;
    const q = url.searchParams;
    calls.push({ path: req.url, time: Date.now(), agent: req.headers['user-agent'] });
    const send = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'application/xml' : 'application/json' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };

    if (p === '/fuelprices') {
      return send({ regular: '3.05', midgrade: '3.55', premium: '3.92', diesel: '3.70', e85: '2.60', electric: '0.17' });
    }
    if (p === '/vehicle/menu/year') return send(menu(['2020'], ['2012']));
    if (p === '/vehicle/menu/make') {
      // One entry arrives as an object rather than a list.
      if (q.get('year') === '2012') return send({ menuItem: { text: 'Ford', value: 'Ford' } });
      return send(menu(['BMW'], ['Honda'], ['Tesla']));
    }
    if (p === '/vehicle/menu/model') {
      const models = { Ford: 'E150 Van FFV', BMW: '330i', Honda: 'Accord', Tesla: 'Model 3' };
      return send(menu([models[q.get('make')]]));
    }
    if (p === '/vehicle/menu/options') {
      if (q.get('make') === 'Honda') return send(menu(['Auto (AV), 4 cyl, 1.5 L, Turbo', '100'], ['Auto (S10), 4 cyl, 2.0 L, Turbo', '101']));
      if (q.get('make') === 'Ford') {
        return send('<menuItems><menuItem><text>Auto 4-spd, 8 cyl, 4.6 L &amp; FFV</text><value>31873</value></menuItem></menuItems>');
      }
      return send(menu(['Auto', q.get('make') === 'BMW' ? '300' : '200']));
    }
    if (p === '/vehicle/503') return send('<html>Site Down for Maintenance</html>', 503);
    if (p.startsWith('/vehicle/')) {
      const v = VEHICLES[p.split('/')[2]];
      return v ? send(v) : send('', 404);
    }
    if (p === '/api/') {
      const text = q.get('q').toLowerCase();
      if (text === 'broken') return send({ message: 'oops' }, 500);
      const found = PLACES.filter((f) => f.properties.name.toLowerCase().startsWith(text));
      return send({ type: 'FeatureCollection', features: [...found, ...found] });
    }
    if (p.startsWith('/route/v1/driving/')) {
      const points = p.split('/').pop().split(';').map((c) => c.split(',').map(Number));
      if (points.some(([lon]) => lon < -150)) return send({ code: 'NoRoute', message: 'Impossible route' }, 400);
      const [a, b] = points;
      return send({
        code: 'Ok',
        waypoints: [],
        routes: [{
          distance: 346000, duration: 13500,
          geometry: { type: 'LineString', coordinates: [a, [-72.68, 41.76], [-72.92, 41.31], b] },
        }],
      });
    }
    return send('', 404);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    calls,
    env: { EPA_URL: url, PHOTON_URL: url, OSRM_URL: url },
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }),
  };
}
