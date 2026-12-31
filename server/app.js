import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createAaa } from './aaa.js';
import { createCars } from './cars.js';
import { createMaps } from './maps.js';
import { HttpError } from './upstream.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

function leafletDir() {
  const require = createRequire(import.meta.url);
  return path.join(path.dirname(require.resolve('leaflet/package.json')), 'dist');
}

function tileSource(tileUrl) {
  // "https://{s}.example.com/{z}/..." becomes "https://*.example.com"
  return tileUrl.replace('{s}', '*').match(/^https?:\/\/[^/]+/)?.[0] ?? '';
}

function text(query, name, { min = 1, max = 100 } = {}) {
  const value = query[name];
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) {
    throw new HttpError(400, `"${name}" is missing or not valid.`);
  }
  return value.trim();
}

function point(query, name) {
  const match = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(text(query, name));
  const [lat, lon] = match ? [Number(match[1]), Number(match[2])] : [];
  if (!match || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new HttpError(400, `"${name}" must look like 40.7,-74.0`);
  }
  return { lat, lon };
}

export function createApp(config) {
  const app = express();
  const aaa = createAaa(config);
  const cars = createCars(config);
  const maps = createMaps(config);

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': [
        "default-src 'self'",
        `img-src 'self' data: ${tileSource(config.tileUrl)}`,
        // Leaflet positions map tiles with inline styles.
        "style-src 'self' 'unsafe-inline'",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join('; '),
      'X-Content-Type-Options': 'nosniff',
      // OpenStreetMap's tile server requires the site address in the Referer header.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    next();
  });

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.get('/api/config', (req, res) =>
    res.json({ tileUrl: config.tileUrl, tileAttribution: config.tileAttribution }),
  );

  app.get('/api/places', async (req, res) => {
    res.json(await maps.search(text(req.query, 'q', { min: 3, max: 200 })));
  });
  app.get('/api/route', async (req, res) => {
    res.json(await maps.route(point(req.query, 'from'), point(req.query, 'to')));
  });

  const year = (query) => {
    const value = text(query, 'year');
    if (!/^\d{4}$/.test(value)) throw new HttpError(400, '"year" must have four digits.');
    return value;
  };
  app.get('/api/cars/years', async (req, res) => res.json(await cars.menu('year')));
  app.get('/api/cars/makes', async ({ query }, res) => {
    res.json(await cars.menu('make', { year: year(query) }));
  });
  app.get('/api/cars/models', async ({ query }, res) => {
    res.json(await cars.menu('model', { year: year(query), make: text(query, 'make') }));
  });
  app.get('/api/cars/options', async ({ query }, res) => {
    res.json(
      await cars.menu('options', { year: year(query), make: text(query, 'make'), model: text(query, 'model') }),
    );
  });
  app.get('/api/cars/:id', async (req, res) => {
    if (!/^\d{1,8}$/.test(req.params.id)) throw new HttpError(400, 'That car id is not valid.');
    res.json(await cars.vehicle(req.params.id));
  });
  app.get('/api/gas-prices', async (req, res) => res.json(await cars.prices()));

  app.get('/api/state-prices', async (req, res) => {
    const codes = text(req.query, 'states', { max: 160 }).split(',');
    if (!codes.every((code) => /^[A-Z]{2}$/.test(code))) throw new HttpError(400, '"states" must look like MA,CT,NY');
    res.json(await aaa.forStates(codes));
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use('/vendor/leaflet', express.static(leafletDir(), { maxAge: '7d' }));
  app.use(express.static(publicDir));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : err.message });
  });

  return app;
}
