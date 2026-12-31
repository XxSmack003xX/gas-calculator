// Place search (Photon) and driving distance (OSRM). Both use OpenStreetMap data.
import { statesOnRoute } from './states.js';
import { HttpError, createCache, createThrottle, request } from './upstream.js';

const HOUR = 60 * 60 * 1000;
export const METERS_PER_MILE = 1609.344;

function json(body, service) {
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(502, `The ${service} service sent an answer that could not be read.`);
  }
}

export function toPlace({ geometry, properties: p }) {
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const parts = [p.name, street, p.city || p.county, p.state, p.country];
  const label = parts.filter((part, i) => part && parts.indexOf(part) === i);
  const [lon, lat] = geometry.coordinates;
  return { name: p.name || street || label[0] || '', label: label.join(', '), lat, lon };
}

/** Unpacks an encoded polyline into [lat, lon] points. */
export function decodePolyline(encoded) {
  const points = [];
  const last = [0, 0];
  let i = 0;
  while (i < encoded.length) {
    for (const axis of [0, 1]) {
      let value = 0;
      let shift = 0;
      let byte;
      do {
        byte = encoded.charCodeAt(i) - 63;
        i += 1;
        value |= (byte & 31) << shift;
        shift += 5;
      } while (byte >= 32);
      last[axis] += value & 1 ? ~(value >> 1) : value >> 1;
    }
    points.push([last[0] / 1e5, last[1] / 1e5]);
  }
  return points;
}

/** Keeps the line drawn on the map to a reasonable size on long trips. */
export function thin(path, max = 2500) {
  const every = Math.ceil(path.length / max);
  return path.filter((_, i) => i % every === 0 || i === path.length - 1);
}

export function createMaps(config) {
  const places = createCache({ ttl: 24 * HOUR });
  const routes = createCache({ ttl: 24 * HOUR });
  const photonSlot = createThrottle(config.photonInterval);
  const osrmSlot = createThrottle(config.osrmInterval);

  async function loadPlaces(query) {
    const params = new URLSearchParams({ q: query, limit: '6', lang: 'en' });
    const res = await photonSlot(() =>
      request(`${config.photonUrl}/api/?${params}`, { config, service: 'place search' }),
    );
    if (!res.ok) throw new HttpError(502, 'Place search had a problem. Try again in a minute.');
    const seen = new Set();
    return (json(res.body, 'place search').features ?? []).map(toPlace).filter(({ label }) => {
      if (!label || seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  }

  async function loadRoute(from, to) {
    const params = new URLSearchParams({ overview: 'full', geometries: 'polyline' });
    const points = `${from.lon},${from.lat};${to.lon},${to.lat}`;
    const res = await osrmSlot(() =>
      request(`${config.osrmUrl}/route/v1/driving/${points}?${params}`, { config, service: 'driving distance' }),
    );
    if (res.status === 429 || res.status >= 500) {
      throw new HttpError(502, 'The driving distance service is busy. Try again in a minute.');
    }
    const data = json(res.body, 'driving distance');
    if (data.code === 'NoRoute' || data.code === 'NoSegment') {
      throw new HttpError(422, 'There is no driving route between those two places.');
    }
    const route = data.routes?.[0];
    if (data.code !== 'Ok' || !route) {
      throw new HttpError(502, 'The driving distance service had a problem. Try again in a minute.');
    }
    const path = decodePolyline(route.geometry);
    return {
      miles: route.distance / METERS_PER_MILE,
      seconds: route.duration,
      path: thin(path),
      // Worked out from every point, since a rough line could stray over a border.
      states: statesOnRoute(path),
    };
  }

  return {
    search: (query) => places(query.toLowerCase(), () => loadPlaces(query)),
    route: (from, to) =>
      routes([from.lat, from.lon, to.lat, to.lon].join(), () => loadRoute(from, to)),
  };
}
