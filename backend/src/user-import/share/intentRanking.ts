import type { ShareIntent } from './contracts';

const filler = new Set('a an the find stash save me please at of from in on and to for one shown video reel this that near it is i want would like wearing'.split(' '));
const tokens = (value:string) => value.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
type Target<T> = {item:T;text:string;timeMs?:number};
export type NoteSelection<T> = {ordered:T[];closest:T|null;tied:T[]};

/** Pure owner-side ranking. Text and notes never change shared identity or outbound queries. */
export function selectForNote<T>(candidates:Target<T>[], note:string|null):NoteSelection<T> {
  const terms = new Set(tokens(note??'').filter(word=>!filler.has(word)));
  const start = terms.has('first') || terms.has('beginning') || terms.has('start');
  const end = terms.has('last') || terms.has('end');
  for (const word of ['first','beginning','start','last','end']) terms.delete(word);
  const scored=candidates.map((candidate,index)=>{
    const facts=new Set(tokens(candidate.text));
    const matches=[...terms].filter(term=>facts.has(term)).length;
    return {...candidate,index,matches};
  }).sort((a,b)=>b.matches-a.matches || a.index-b.index);
  const ordered=scored.map(row=>row.item);
  if (!scored.length || (!terms.size && !start && !end) || (terms.size && !scored[0].matches))
    return {ordered,closest:null,tied:[]};
  // A distinctive unmatched term may be the whole point of the note (e.g. red vs black).
  if (scored[0].matches!==terms.size) return {ordered,closest:null,tied:[]};
  let winners=scored.filter(row=>row.matches===scored[0].matches);
  if (start!==end && winners.length>1 && winners.every(row=>Number.isFinite(row.timeMs))) {
    const times=winners.map(row=>row.timeMs!);
    const preferred=start?Math.min(...times):Math.max(...times);
    winners=winners.filter(row=>row.timeMs===preferred);
  }
  const selected=winners.map(row=>row.item);
  return {ordered:[...selected,...scored.filter(row=>!winners.includes(row)).map(row=>row.item)],
    closest:selected.length===1?selected[0]:null,tied:selected.length>1?selected:[]};
}

export function rankForIntent<T>(items: readonly T[], intent: ShareIntent, text: (item:T)=>string): T[] {
  return selectForNote(items.map(item=>({item,text:text(item)})),intent.note).ordered;
}

export function selectFindTarget(products:import('../find/contract').FindProduct[], places:import('../find/contract').FindPlace[],note:string|null) {
    const candidates = [
      ...products.map(p => {
        const attrs=p.observation?.attributes??[];
        const times=attrs.flatMap(a=>a.timestampMs==null?[]:[a.timestampMs]);
        return {item:p.id,text:[p.title,p.observation?.productType,...attrs.map(a=>a.value)].filter(Boolean).join(' '),
          timeMs:times.length?Math.min(...times):undefined};
      }),
      ...places.map(p=>({item:p.id,text:[p.name,p.locality,p.city].filter(Boolean).join(' ')})),
    ];
    return selectForNote(candidates,note);
}
