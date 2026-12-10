import { normalizedPlaceAddress, sourceRefinements, samePlaceMention } from './placeMentionDedupe';
import type { ContentSourcePlaceRecord, UserPlaceSaveRecord } from './domain/types';

const LOCATION_FIELDS = ['locality', 'city', 'region', 'country', 'mentionedAddress'] as const;
function fold(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}
function evidenceAnchors(row: ContentSourcePlaceRecord): Set<string> {
  const summary = typeof row.evidence.summary === 'string' ? row.evidence.summary : '';
  const name = fold(row.extractedName);
  const anchors = [...summary.matchAll(/['"“]([^'"”]{6,200})['"”]/g)].map(m => fold(m[1]));
  // Identical grounded summaries also support providers that omit quotation marks.
  if (fold(summary).includes(name)) anchors.push(fold(summary));
  return new Set(anchors.filter(anchor => anchor.includes(name)));
}

/** Reversible presentation only. Never changes hypotheses, saves, or canonical identity.
 * Require the same source, exact name/category, grounded shared evidence, and one
 * unambiguous location refinement. Sparse mentions cannot bridge two branches. */
export function placePresentationGroups(
  saves: UserPlaceSaveRecord[], hypotheses: ContentSourcePlaceRecord[],
): Map<string, string> {
  const byId = new Map(hypotheses.map(h => [h.id, h]));
  const clusters = new Map<string, { save: UserPlaceSaveRecord; hypothesis: ContentSourcePlaceRecord }[]>();
  for (const save of saves) {
    const hypothesis = byId.get(save.contentSourcePlaceId ?? '');
    if (save.placeId || !hypothesis || hypothesis.resolutionState !== 'unresolved') continue;
    if (!fold(hypothesis.city) || !fold(hypothesis.country)) continue;
    const key = JSON.stringify([save.userId, save.contentSourceId, fold(hypothesis.extractedName), fold(hypothesis.category)]);
    const cluster = clusters.get(key) ?? [];
    cluster.push({ save, hypothesis }); clusters.set(key, cluster);
  }
  const groups = new Map<string, string>();
  for (const cluster of clusters.values()) {
    if (cluster.length < 2) continue;
    const conflicts = LOCATION_FIELDS.some(field =>
      new Set(cluster.map(({hypothesis}) => fold(hypothesis[field])).filter(Boolean)).size > 1);
    if (conflicts) continue;
    // One shared anchor proves every pair agrees. Without a universal anchor,
    // preserve the original pairwise rule on distinct evidence sets.
    const signatures = new Map<string,Set<string>>();
    for (const {hypothesis} of cluster) {
      const anchors = evidenceAnchors(hypothesis);
      signatures.set(JSON.stringify([...anchors].sort()), anchors);
    }
    const sets = [...signatures.values()];
    if (sets.some(set => !set.size)) continue;
    const common = [...sets[0]].some(anchor => sets.every(set => set.has(anchor)));
    if (!common && sets.some((set,i) => sets.slice(i+1).some(other =>
      ![...set].some(anchor => other.has(anchor))))) continue;
    const specificity = (row: ContentSourcePlaceRecord) => LOCATION_FIELDS.filter(field => fold(row[field])).length;
    if (new Set(cluster.map(row => specificity(row.hypothesis))).size < 2) continue;
    const stable = [...cluster].sort((a, b) => a.save.createdAt.localeCompare(b.save.createdAt) || a.save.id.localeCompare(b.save.id))[0];
    for (const { save } of cluster) groups.set(save.id, stable.save.id);
  }
  // A full normalized address identifies a branch even if extraction formatted it
  // differently. Require pairwise agreement: a sparse row cannot bridge branches.
  type Member = {save: UserPlaceSaveRecord; row: ContentSourcePlaceRecord};
  type Cluster = {members:Member[]; representatives:Map<string,Member>};
  const exactClusters = new Map<string, Cluster[]>();
  for(const save of saves) {
    const row=byId.get(save.contentSourcePlaceId ?? '');
    if(!row || save.placeId || !row.mentionedAddress)continue;
    const compatible=(other:{save:UserPlaceSaveRecord;row:ContentSourcePlaceRecord})=>other.save.userId===save.userId && other.save.contentSourceId===save.contentSourceId
      && samePlaceMention({...other.row,name:other.row.extractedName},{...row,name:row.extractedName});
    const key = JSON.stringify([save.userId, save.contentSourceId, normalizedPlaceAddress(row.mentionedAddress)]);
    const candidates = exactClusters.get(key) ?? [];
    // The predicate reads these fields only. Repeated evidence needs one
    // representative, but different aliases or branch evidence still get checked.
    const signature=JSON.stringify([row.extractedName,row.category,row.locality,row.city,row.region,row.country,
      row.mentionedAddress,row.evidence.aliases,row.evidence.branch,row.evidence.locationAliases,row.evidence.summary]);
    let cluster = candidates.find(c => [...c.representatives.values()].every(compatible));
    if (!cluster) { cluster={members:[],representatives:new Map()}; candidates.push(cluster); }
    const member={save,row};
    cluster.members.push(member);
    cluster.representatives.set(signature,member);
    exactClusters.set(key, candidates);
  }
  for(const clusters of exactClusters.values())for(const {members:cluster} of clusters)if(cluster.length>1){
    const stable=[...cluster].sort((a,b)=>a.save.createdAt.localeCompare(b.save.createdAt)||a.save.id.localeCompare(b.save.id))[0];
    for(const {save} of cluster)groups.set(save.id,stable.save.id);
  }
  const bySource = new Map<string, typeof saves>();
  for (const save of saves) {
    if (save.placeId || !byId.has(save.contentSourcePlaceId ?? '')) continue;
    const key = JSON.stringify([save.userId,save.contentSourceId]);
    const list = bySource.get(key) ?? [];
    list.push(save);
    bySource.set(key,list);
  }
  for (const list of bySource.values()) {
    const refinements = sourceRefinements(list,save=>{
      const h=byId.get(save.contentSourcePlaceId!)!;
      return {...h,name:h.extractedName};
    });
    for (const [save,best] of refinements) groups.set(save.id,best.id);
  }
  return groups;
}
