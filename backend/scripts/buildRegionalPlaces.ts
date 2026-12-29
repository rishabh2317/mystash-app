// Build offline from local Overture Places rows or OSM GeoJSONSeq points.
// One JSON object per line. Never fetch a dataset on the request path.
import { DatabaseSync } from 'node:sqlite';
import { createInterface } from 'node:readline';
import { existsSync, renameSync } from 'node:fs';
import { createIndex, type RegionalPlace } from '../src/place/regionalIndex';

function country(value: unknown) {
  const code = field(value);
  if (!code || !/^[A-Z]{2}$/.test(code)) return code;
  return countries.of(code) ?? code;
}
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const field = (v: unknown) => (typeof v === 'string' && v.trim().length <= 256 ? v.trim() : undefined);
function parse(row: any): RegionalPlace | null {
  const osm = row?.type === 'Feature';
  const p = osm ? row.properties : row;
  const point = row.geometry?.type === 'Point' ? row.geometry.coordinates : [row.lon, row.lat];
  const address = p?.addresses?.[0];
  const id = field(osm ? (row.id ?? p?.['@id']) : p?.id);
  const name = field(osm ? p?.name : (p?.names?.primary ?? p?.name));
  const category = field(
    osm ? (p?.amenity ?? p?.tourism ?? p?.shop ?? p?.historic) : (p?.categories?.primary ?? p?.category),
  );
  if (!id || !name || !Array.isArray(point) || !point.every(Number.isFinite)) return null;
  if (
    osm &&
    (!/^node\/[1-9]\d*$/.test(id) ||
      !category ||
      p.disused ||
      p.abandoned ||
      p.closed ||
      p['end_date'] ||
      p.access === 'private')
  )
    return null;
  if (!osm && p.operating_status && p.operating_status !== 'open') return null;
  return {
    provider: osm ? 'osm' : 'overture',
    providerPlaceId: id,
    name,
    category: category?.replaceAll('_', ' '),
    confidence: osm ? 1 : p.confidence,
    longitude: point[0],
    latitude: point[1],
    city: field(osm ? p['addr:city'] : (address?.locality ?? p.city)),
    locality: field(
      osm ? (p['addr:suburb'] ?? p['addr:neighbourhood']) : (address?.neighborhood ?? p.locality),
    ),
    region: field(osm ? p['addr:state'] : (address?.region ?? p.region)),
    country: country(osm ? p['addr:country'] : (address?.country ?? p.country)),
    formattedAddress: field(
      osm
        ? (p['addr:full'] ?? [p['addr:housenumber'], p['addr:street']].filter(Boolean).join(' '))
        : (address?.freeform ?? p.address),
    ),
  };
}
async function build() {
  const file = process.argv[2];
  if (!file || existsSync(file) || existsSync(file + '.partial')) throw Error('Provide a new index filename');
  const db = new DatabaseSync(file + '.partial');
  let kept = 0,
    skipped = 0;
  try {
    db.exec('BEGIN');
    const add = createIndex(db);
    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      const place = parse(JSON.parse(line.replace(/^\x1e/, '')));
      if (place && add(place)) kept++;
      else skipped++;
    }
    if (!kept) throw Error('No venues indexed');
    db.exec('COMMIT');
  } finally {
    db.close();
  }
  renameSync(file + '.partial', file);
  console.log({ kept, skipped });
}
void build();
