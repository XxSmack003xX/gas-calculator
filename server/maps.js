// Place search (Photon) and driving distance (OSRM). Both use OpenStreetMap data.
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
    const params = new URLSearchParams({ overview: 'simplified', geometries: 'geojson' });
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
    return {
      miles: route.distance / METERS_PER_MILE,
      seconds: route.duration,
      // Leaflet wants [lat, lon]; GeoJSON stores [lon, lat].
      path: route.geometry.coordinates.map(([lon, lat]) => [lat, lon]),
    };
  }

  return {
    search: (query) => places(query.toLowerCase(), () => loadPlaces(query)),
    route: (from, to) =>
      routes([from.lat, from.lon, to.lat, to.lon].join(), () => loadRoute(from, to)),
  };
}
