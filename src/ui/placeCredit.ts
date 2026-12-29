export function placeCredit(provider?: string) {
  if (provider === 'osm')
    return { label: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' };
  if (provider === 'overture')
    return { label: 'Overture Maps contributors', url: 'https://docs.overturemaps.org/attribution/' };
  return null;
}
