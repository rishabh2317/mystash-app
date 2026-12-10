// Validate the production service and facet repository against a local PostgreSQL
// instance. The fixture supplies private membership metadata in memory.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import type {SupabaseClient} from '@supabase/supabase-js';
import {InMemoryPlaceRepository} from '../src/place/InMemoryPlaceRepository';
import {PlaceService} from '../src/place/PlaceService';
import {SupabasePlaceRepository} from '../src/place/SupabasePlaceRepository';

async function main() {
  const [socket,port,owner]=process.argv.slice(2);
  assert.match(socket,/\/mystash-public-stash-pg-[\w-]+$/);
  assert.match(owner,/^[0-9a-f-]{36}$/);
  const sql=(statement:string)=>execFileSync('psql',['-XAtq','-h',socket,'-p',port,'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
    {input:statement,encoding:'utf8',maxBuffer:4*1024*1024}).trim();
  const literal=(v:unknown)=>v===null ? 'null' : "'"+(typeof v==='object'?JSON.stringify(v):String(v)).replaceAll("'","''")+"'";
  const client={rpc(name:string,args:Record<string,unknown>){
    assert.ok(['stash_place_facets_page','stash_place_revision','stash_place_facets_store'].includes(name));
    const params=Object.entries(args).map(([key,v])=>{assert.match(key,/^p_[a-z]+$/);return key+'=>'+literal(v);});
    const raw=sql('select '+name+'('+params.join(',')+')');
    return {error:null,data:name==='stash_place_revision'?raw:raw?JSON.parse(raw):null};
  }} as unknown as SupabaseClient;
  const disk=new SupabasePlaceRepository(client);
  class Repository extends InMemoryPlaceRepository {
    fullScans=0;
    readRevision=disk.readRevision.bind(disk);
    readFacetPage=disk.readFacetPage.bind(disk);
    storeFacets=disk.storeFacets.bind(disk);
    async loadStash(user:string,ids?:string[],media=true) {
      if (!ids) this.fullScans++;
      return super.loadStash(user,ids,media);
    }
  }
  const repo=new Repository();
  const example=await repo.insertHypothesis({contentSourceId:'source',extractedName:'Fixture Cafe',
    city:'London',country:'UK',category:'cafe',unresolvedReason:'ambiguous',evidence:{summary:'Recorded visit to Fixture Cafe.'}});
  const lead=await repo.insertLead({userId:owner,userImportId:'import',contentSourceId:'source',contentSourcePlaceId:example.id});
  repo.hypotheses.clear();repo.saves.clear();repo.sources.clear();
  const saves: {id:string;hyp:string}[]=JSON.parse(sql(`select json_agg(json_build_object('id',id,'hyp',content_source_place_id) order by id)
    from user_place_saves where user_id='${owner}' and removed_at is null`));
  const size = Number(process.env.MYSTASH_SCALE_RECORDS ?? 1000);
  assert.ok([1000, 10000].includes(size));
  assert.equal(saves.length,size);
  saves.forEach(({id,hyp},i)=>{
    const name='Fixture Cafe '+Math.floor(i/2);
    repo.saves.set(id,{...lead,id,contentSourcePlaceId:hyp});
    repo.hypotheses.set(hyp,{...example,id:hyp,extractedName:name,locality:i%2?'Centre':null,evidence:{summary:'Recorded visit to '+name+'.'}});
  });
  const original=new PlaceService(repo);
  const revision=await repo.readRevision(owner);
  const start = performance.now();
  const summary=await original.listForUser(owner,{summary:true,facets:true,limit:24});
  const buildMs = performance.now() - start;
  const page={category:'cafes' as const,facets:true,limit:24};
  const first=await original.listForUser(owner,page);
  const next=await original.listForUser(owner,{...page,cursor:first.nextCursor!});
  assert.equal(repo.fullScans,1);
  assert.equal(summary.displayItemCount,size/2);
  assert.equal(first.items.length,48);
  const cold=new PlaceService(repo);
  const warmMs: number[] = [];
  for (let sample = 0; sample < 5; sample++) {
    const reader = new PlaceService(repo);
    const started = performance.now();
    const reused = await reader.listForUser(owner,{summary:true,facets:true,limit:24});
    warmMs.push(performance.now() - started);
    assert.deepEqual(reused,summary);
  }
  console.log('Places summary: first build ms',buildMs.toFixed(2),'shared warm median ms',warmMs.sort((a,b)=>a-b)[2].toFixed(2));
  assert.deepEqual(await cold.listForUser(owner,page),first);
  assert.deepEqual(await cold.listForUser(owner,{...page,cursor:first.nextCursor!}),next);
  assert.equal(repo.fullScans,1);
  const other='70000000-0000-4000-8000-000000000099';
  assert.equal(await repo.readFacetPage(other,revision,'cafes',null,null,24),null);
  sql(`update user_place_saves set removed_at=now() where id='${saves[0].id}'`);
  repo.saves.delete(saves[0].id);
  assert.equal(await repo.readFacetPage(owner,revision,'cafes',null,null,24),null);
  assert.equal(sql(`select count(*) from stash_place_facet_cards where owner_id='${owner}'`),'0');
  await assert.rejects(cold.listForUser(owner,{...page,cursor:first.nextCursor!}),/Places changed/);
  assert.equal((await cold.listForUser(owner,{summary:true,facets:true,limit:24})).itemCount,size-1);
  assert.equal(sql("select has_function_privilege('anon','stash_place_facets_store(uuid,text,jsonb,jsonb)','execute')"),'f');
  console.log(`PASS ${size} saves, ${size/2} grouped cards: fresh service summary and two category pages match, full metadata scans 1 to 0 on reuse, revoked revision rejected`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
