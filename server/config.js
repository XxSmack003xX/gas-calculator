// Every outside service is set here and can be swapped with an environment
// variable, so changing provider never needs a code change.
const trim = (url) => url.replace(/\/+$/, '');

export function loadConfig(env = process.env) {
  const contact = env.CONTACT?.trim();
  return {
    port: Number(env.PORT) || 3000,
    epaUrl: trim(env.EPA_URL || 'https://www.fueleconomy.gov/ws/rest'),
    // Set AAA_URL to "off" to leave AAA prices out, for example on a commercial site.
    aaaUrl: env.AAA_URL === 'off' ? null : env.AAA_URL || 'https://gasprices.aaa.com/state-gas-price-averages/',
    photonUrl: trim(env.PHOTON_URL || 'https://photon.komoot.io'),
    osrmUrl: trim(env.OSRM_URL || 'https://router.project-osrm.org'),
    tileUrl: env.TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    tileAttribution:
      env.TILE_ATTRIBUTION ||
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    // Shortest gap between two calls to each shared public server, in ms.
    // The OSRM server allows at most one request per second.
    photonInterval: Number(env.PHOTON_INTERVAL_MS ?? 500),
    osrmInterval: Number(env.OSRM_INTERVAL_MS ?? 1000),
    timeout: Number(env.UPSTREAM_TIMEOUT_MS) || 10_000,
    userAgent: `GasCalculator/2.1${contact ? ` (${contact})` : ''}`,
  };
}
