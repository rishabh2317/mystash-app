import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {searchDiscoveryRows} from './searchDiscoveryRows';

test('discovery sends one viewer-scoped request with explicit bounded parent and child projections',async()=>{
 const urls:URL[]=[];
 const db=createClient('https://fixture.invalid','fixture',{global:{fetch:async(input)=>{
   urls.push(new URL(String(input)));return Response.json([]);
 }}});
 assert.deepEqual(await searchDiscoveryRows(db),[]);
 assert.equal(urls.length,1);
 const params=urls[0].searchParams;
 assert.equal(params.get('limit'),'24');
 assert.equal(params.get('video_products.limit'),'12');
 assert.ok(!params.get('select')!.includes('*'));
 assert.match(params.get('video_products.order')!,/sort_order.asc,id.asc/);
});
test('origin failure propagates instead of returning an empty landing',async()=>{
 const db=createClient('https://fixture.invalid','fixture',{global:{fetch:async()=>Response.json({message:'denied'},{status:403})}});
 await assert.rejects(searchDiscoveryRows(db), {status:403, message:"Your account doesn’t have access to this right now."});
});
