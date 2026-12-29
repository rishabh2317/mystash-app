import type { DatabaseSync } from 'node:sqlite';
import { foldLocation, foldPlace } from './placeClassification';
import { matchPlaceIdentity, type PlaceSearchCandidate } from './placeIdentityMatch';
import { NON_DISTINCTIVE_PLACE_NAMES, type PlaceMentionFields } from './placeMaySearch';
import { normalizedPlaceAddress } from './placeMentionDedupe';
import { addResource } from '../finops/meter';

export type RegionalPlace = PlaceSearchCandidate & { provider: 'overture' | 'osm'; confidence: number };
const venueKey = (name: string) => foldPlace(name.replace(/[’']s\b/gi, ''));
const digits = (s: string) => s.match(/\d+/g)?.join(',') ?? '';

// Phonetic codes only narrow the index scan. Never accept sound alone.
export function phonetic(name: string) {
  const word = foldPlace(name).replaceAll(' ', '').replace(/ph/g, 'f').replace(/ck/g, 'k');
  if (!/^[a-z][a-z0-9]{4,80}$/.test(word)) return '';
  return (
    word[0] +
    word
      .slice(1)
      .replace(/[aeiouyhw]/g, '')
      .replace(/[bfpv]/g, '1')
      .replace(/[cgjkqsxz]/g, '2')
      .replace(/[dt]/g, '3')
      .replace(/[mn]/g, '4')
      .replace(/(.)\1+/g, '$1')
  );
}
function close(a: string, b: string) {
  if (a.length < 6 || Math.abs(a.length - b.length) > 1 || digits(a) !== digits(b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.length === b.length
    ? a.slice(i + 1) === b.slice(i + 1)
    : a.length > b.length
      ? a.slice(i + 1) === b.slice(i)
      : a.slice(i) === b.slice(i + 1);
}

export function createIndex(db: DatabaseSync) {
  db.exec(`CREATE TABLE venues(city TEXT,key TEXT,sound TEXT,provider TEXT,id TEXT,data TEXT,PRIMARY KEY(provider,id)) WITHOUT ROWID;
 CREATE INDEX exact_place ON venues(city,key);
 CREATE INDEX sounding_place ON venues(city,sound);
 PRAGMA user_version=2;`);
  const insert = db.prepare('INSERT INTO venues VALUES (?,?,?,?,?,?)');
  return (row: RegionalPlace) => {
    const city = foldLocation(row.city),
      key = venueKey(row.name);
    if (
      !city ||
      !key ||
      key.length > 120 ||
      !row.providerPlaceId ||
      !Number.isFinite(row.confidence) ||
      row.confidence < 0 ||
      row.confidence > 1 ||
      row.latitude == null ||
      row.longitude == null ||
      !(Math.abs(row.latitude) <= 90 && Math.abs(row.longitude) <= 180)
    )
      return false;
    insert.run(city, key, phonetic(key), row.provider, row.providerPlaceId, JSON.stringify(row));
    return true;
  };
}
export class RegionalIndex {
  private exact;
  private sounding;
  constructor(private db: DatabaseSync) {
    if (db.prepare('pragma user_version').get()?.user_version !== 2) throw Error('unsupported place index');
    this.exact = db.prepare('SELECT data FROM venues WHERE city=? AND key=? LIMIT 25');
    this.sounding = db.prepare('SELECT data FROM venues WHERE city=? AND sound=? LIMIT 25');
  }
  close() {
    this.db.close();
  }
  lookup(input: PlaceMentionFields) {
    const city = foldLocation(input.city),
      name = venueKey(input.name),
      locality = foldLocation(input.locality);
    if (!city || !name || name.length > 120 || NON_DISTINCTIVE_PLACE_NAMES.has(name)) return null;
    const address = normalizedPlaceAddress(input.mentionedAddress);
    const street = address.length >= 8 && /\d/.test(address) && /\p{L}{3}/u.test(address);
    if (!street && (!locality || locality === city)) return null;
    let rows = this.exact.all(city, name);
    const fuzzy = rows.length === 0;
    if (fuzzy) {
      const code = phonetic(name);
      if (!street || !code) return null;
      rows = this.sounding.all(city, code);
    }
    if (!rows.length || rows.length >= 25) return null;
    const candidates: RegionalPlace[] = [];
    for (const row of rows) {
      const place: RegionalPlace = JSON.parse(String(row.data));
      if (place.provider !== 'osm' && place.provider !== 'overture') continue;
      if (fuzzy ? !close(name, venueKey(place.name)) : name !== venueKey(place.name)) continue;
      if (foldLocation(place.city) !== city) continue;
      if (input.country && foldLocation(input.country) !== foldLocation(place.country)) continue;
      if (input.region && foldLocation(input.region) !== foldLocation(place.region)) continue;
      if (locality && locality !== city) {
        if (
          place.locality
            ? foldLocation(place.locality) !== locality
            : !(' ' + foldLocation(place.formattedAddress) + ' ').includes(' ' + locality + ' ')
        )
          continue;
      }
      if (input.mentionedAddress && normalizedPlaceAddress(place.formattedAddress) !== address) continue;
      if (input.category && !place.category) continue;
      candidates.push(place);
    }
    // Ambiguous branches and duplicate source records fall through to verification.
    if (candidates.length !== 1) return null;
    const place = candidates[0];
    if (place.confidence < 0.75) return null;
    const alias = fuzzy || foldPlace(place.name) !== foldPlace(input.name);
    const checked = alias ? { ...input, evidence: { ...input.evidence, aliases: [place.name] } } : input;
    if (matchPlaceIdentity(checked, [place]).outcome !== 'resolved') return null;
    return { place, fuzzy, alias };
  }
}
let live: RegionalIndex | undefined;
let retryAfter = 0;
export function regionalLookup(input: PlaceMentionFields) {
  const file = process.env.FIND_REGIONAL_PLACE_INDEX;
  if (!file || Date.now() < retryAfter) return null;
  const start = performance.now();
  try {
    if (!live) {
      const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
        live = new RegionalIndex(db);
      } catch (error) {
        db.close();
        throw error;
      }
    }
    const match = live.lookup(input);
    addResource(
      !match ? 'find_place_index_miss' : match.fuzzy ? 'find_place_index_phonetic' : 'find_place_index_exact',
    );
    return match;
  } catch {
    live?.close();
    live = undefined;
    retryAfter = Date.now() + 60_000;
    addResource('find_place_index_error');
    return null;
  } finally {
    addResource('find_place_index_ms', Math.round(performance.now() - start));
  }
}
