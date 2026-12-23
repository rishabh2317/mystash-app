import { readFailure } from '@/src/ui/apiFailure';
import {useCallback,useRef,useState} from 'react';
import {useFocusEffect} from 'expo-router';
import {CartApiError,fetchCartCategories,fetchStashProductPage,type StashProductPage} from '@/src/services/cartApi';
import {bagItemFromLine,type BagItemView} from '@/src/ui/bag';
import type {PrivateFinding} from '@/backend/src/user-import/find/contract';

export type StashProduct = BagItemView | {cartItemId:string;finding:PrivateFinding;addedAt?:string;category?:string|null};

export function pageProducts(page:StashProductPage):StashProduct[] {
  const cart=new Map(page.items.map(row=>[row.cartItemId,row]));
  const findings=new Map(page.findings.map(row=>[row.id,row]));
  const items:StashProduct[]=[];
  for(const key of page.keys) {
    const item=cart.get(key.id),finding=findings.get(key.id);
    if(key.kind==='cart' && item) items.push(bagItemFromLine(item));
    if(key.kind==='finding' && finding) items.push({cartItemId:'private:'+key.id,finding,addedAt:key.stamp,category:finding.observation?.productType});
  }
  return items;
}

export function useStashProductPages(owner:string|undefined,category:string|null,revision:number,query = '') {
  type State={scope:string;rows:StashProduct[];publications:StashProductPage['publications'];cursor:string|null;error:unknown;retryMore?:boolean;loaded:boolean};
  const scope=JSON.stringify([owner,category,query]);
  const current=useRef(scope);current.current=scope;
  const [facets,setFacets]=useState<{owner:string;keys:string[];error:unknown}|null>(null);
  const [facetAttempt,setFacetAttempt]=useState(0);
  useFocusEffect(useCallback(()=>{
    if(!owner) return;
    let current=true;
    void fetchCartCategories(owner).then(keys=>{if(current)setFacets({owner,keys,error:null});})
      .catch(error=>{if(current)setFacets(old=>({owner,keys:old?.owner===owner?old.keys:[],error}));});
    return ()=>{current=false;};
  },[owner,revision,facetAttempt]));
  const generation=useRef(0),busy=useRef(false);
  const [state,setState]=useState<State|null>(null);
  const latest=useRef(state);latest.current=state;
  const load=useCallback(async(append:boolean)=>{
    if(!owner || current.current!==scope) return;
    const previous=latest.current;
    const cursor=append && previous?.scope===scope?previous.cursor:null;
    if(append && (busy.current||!cursor)) return;
    const ticket=++generation.current;
    busy.current=true;
    try {
      let page:StashProductPage;
      try { page=await fetchStashProductPage(owner,category,cursor,query); }
      catch (error) {
        if(!query || !(error instanceof CartApiError) || error.statusCode!==409 || ticket!==generation.current) throw error;
        append=false;
        page=await fetchStashProductPage(owner,category,null,query);
      }
      if(ticket!==generation.current || scope!==current.current) return;
      if(append && cursor && cursor===page.cursor) throw new Error('Product page did not advance');
      const rows=new Map((append?previous?.rows:[])?.map(row=>[row.cartItemId,row]));
      for(const row of pageProducts(page)) rows.set(row.cartItemId,row);
      const publications=new Map((append?previous?.publications:[])?.map(p=>[p.membershipId,p]));
      for(const p of page.publications) publications.set(p.membershipId,p);
      const next={scope,publications:[...publications.values()],rows:[...rows.values()],cursor:page.cursor,loaded:true,error:null};
      latest.current=next;setState(next);
    } catch(error) {
      if(ticket!==generation.current || current.current!==scope) return;
      const failure = readFailure(error, 'Couldn’t load products.');
      setState(old => old?.scope === scope && failure.retain
        ? {...old, error: failure.message, retryMore: append}
        : {scope, rows: [], publications: [], cursor: null, loaded: true, error: failure.message});
    } finally {if(ticket===generation.current) busy.current=false;}
  },[scope,owner,category,query]);
  useFocusEffect(useCallback(()=>{
    void load(false);
    return ()=>{generation.current++;busy.current=false;};
  },[load,revision]));
  return {categories:owner && facets?.owner===owner?facets.keys:[],
    facetError:owner&&facets?.owner===owner?facets.error:null,retryFacets:()=>setFacetAttempt(n=>n+1),state:state?.scope===scope?state:null,more:()=>load(true),refresh:()=>load(false)};
}
