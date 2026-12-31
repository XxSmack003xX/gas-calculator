// The route map. The calculator still works if the map cannot load.
export function createMap(element, { tileUrl, tileAttribution }) {
  const L = window.L;
  if (!L) {
    element.className = 'map-missing';
    element.textContent = 'The map could not load. You can still calculate your trip.';
    return { show() {}, clear() {} };
  }

  const map = L.map(element).setView([39.5, -97], 4);
  L.tileLayer(tileUrl, {
    maxZoom: 19,
    attribution: `${tileAttribution} | Route: <a href="https://routing.openstreetmap.de/about.html">OSRM</a>`,
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);

  const pin = (place, className) =>
    L.marker([place.lat, place.lon], {
      icon: L.divIcon({ className, iconSize: [18, 18] }),
      alt: place.name,
      keyboard: false,
    });

  return {
    clear: () => layer.clearLayers(),
    show(from, to, path) {
      layer.clearLayers();
      // White under green keeps the route visible on any road colour.
      L.polyline(path, { color: '#fff', weight: 9, interactive: false }).addTo(layer);
      const route = L.polyline(path, { color: '#00623f', weight: 5, interactive: false }).addTo(layer);
      pin(from, 'pin').addTo(layer);
      pin(to, 'pin end').addTo(layer);
      map.fitBounds(route.getBounds(), { padding: [40, 40] });
    },
  };
}
