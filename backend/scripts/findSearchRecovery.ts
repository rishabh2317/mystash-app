// Invoked only by the disposable PostgreSQL fixture and a loopback test index.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {LocalEmbeddingProvider} from '../src/search/embeddings/LocalEmbeddingProvider';
import {OpenSearchIndex} from '../src/search/index/OpenSearchIndex';
import {SearchService} from '../src/search/SearchService';
import {drainSearchOutbox} from '../src/search/schedule';
import type {SearchDocument,SearchEntityType} from '../src/search/domain/types';

async function run(){
  const [socket,port,url] = process.argv.slice(2);
  assert.match(socket,/\/mystash-public-stash-pg-[\w-]+$/);
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
  const sql=(query:string)=>execFileSync('psql',['-XAtq','-h',socket,'-p',port,'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
    {input:query,encoding:'utf8'}).trim();
  const owner=randomUUID();
  sql(`insert into auth.users values('${owner}'); insert into users(id,username,display_name,creator_status) values
    ('${owner}','test-owner','Before','ACTIVE');
    insert into collections(id,creator_id,status,visibility,moderation_state,search_eligible,published_at,title)
    select gen_random_uuid(),'${owner}','published','public','clear',true,now(),'Synthetic '||n from generate_series(1,601) n;
    update users set display_name='After' where id='${owner}'`);
  type Claim={kind:SearchEntityType;entity:string;revision:string;doc:SearchDocument|null};
  let first:Claim|undefined;
  const db={rpc(name:string,args:{p_kind:string;p_id:string;p_revision:string}){
    if(name==='search_projection_claim'){
      const rows:Claim[]=JSON.parse(sql("select coalesce(json_agg(c),'[]') from search_projection_claim() c"));
      first ??= rows.find(row=>row.kind==='collection' && row.doc);
      return {data:rows,error:null};
    }
    assert.equal(name,'search_projection_ack');
    assert.match(args.p_kind,/^(product|creator|collection)$/);
    assert.match(args.p_id,/^[\da-f-]{36}$/);
    assert.match(args.p_revision,/^\d+$/);
    sql(`select search_projection_ack('${args.p_kind}','${args.p_id}',${args.p_revision})`);
    return {data:null,error:null};
  }} as unknown as SupabaseClient;
  const embeddings=new LocalEmbeddingProvider(64);
  const prefix='recovery_'+randomUUID().replaceAll('-','');
  const makeIndex=(node:string)=>new OpenSearchIndex({node,indexPrefix:prefix,embeddingSpace:{
    embeddingDimension:64,embeddingVersion:embeddings.version,embeddingModelId:embeddings.modelId}});
  const index=makeIndex(url);
  const service=new SearchService(index,embeddings);
  // An unreachable local transport must not acknowledge any claimed rows.
  await assert.rejects(drainSearchOutbox(db,new SearchService(makeIndex('http://127.0.0.1:1'),embeddings)));
  assert.ok(first?.doc);
  sql(`update collections set visibility='private' where id='${first.entity}';
    update search_projection_outbox set due_at=now()`);
  await index.ensureIndexes();
  const started=performance.now();
  for(let batch=0;batch<100;batch++){
    if(sql('select exists(select from search_projection_outbox union all select from search_creator_fanout)')==='f')break;
    await drainSearchOutbox(db,service);
  }
  assert.equal(sql('select count(*) from search_projection_outbox'),'0');
  assert.equal(sql('select count(*) from search_creator_fanout'),'0');
  // Deliver the old eligible write after revocation; the newer index version must win.
  await service.projectVersion(first.kind,first.entity,first.revision,first.doc);
  const response=await fetch(url+'/'+index.aliasName('collection')+'/_search',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({size:601,query:{term:{searchEligible:true}}})});
  assert.equal(response.status,200);
  const hits=(await response.json()).hits.hits;
  assert.equal(hits.length,600);
  assert.ok(hits.every((hit:{_id:string;_source:{document:{creator?:{displayName?:string}}}})=>
    hit._id!==first!.entity && hit._source.document.creator?.displayName==='After'));
  console.log('PASS 601-collection PostgreSQL to OpenSearch recovery: 600 searchable after rename, revoked result stays hidden after stale replay; drain '+Math.round(performance.now()-started)+' ms');
  const latencies:number[]=[];
  for(let batch=0;batch<4;batch++){
    await Promise.all(Array.from({length:12},async()=>{
      const start=performance.now();
      const results=await index.lexicalSearch({q:'Synthetic',entityTypes:['collection'],limit:20});
      latencies.push(performance.now()-start);
      assert.equal(results.length,20);
      assert.equal(new Set(results.map(hit=>hit.id)).size,20);
      assert.ok(results.every(hit=>hit.id!==first!.entity));
    }));
  }
  latencies.sort((left,right)=>left-right);
  const percentile=(p:number)=>Math.round(latencies[Math.ceil(p*latencies.length)-1]);
  console.log(`PASS 48 bounded lexical searches across 600 visible collections, 12 in flight, p95=${percentile(.95)} ms p99=${percentile(.99)} ms`);
}
run().catch(error=>{console.error(error);process.exitCode=1;});
