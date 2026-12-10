// Cold category calculation on the same 1,000-save source, with no remote I/O.
import assert from 'node:assert/strict';
import {InMemoryPlaceRepository} from '../src/place/InMemoryPlaceRepository';
import {PlaceService} from '../src/place/PlaceService';

async function main() {
  const repo = new InMemoryPlaceRepository();
  const first = await repo.insertHypothesis({contentSourceId:'source',extractedName:'Example Palace',
    city:'London',country:'UK',category:'attraction',unresolvedReason:'category_conflict',
    evidence:{summary:'A recorded visit to "Example Palace London".'}});
  const lead = await repo.insertLead({userId:'owner',userImportId:'import',contentSourceId:'source',contentSourcePlaceId:first.id});
  repo.hypotheses.clear();
  repo.saves.clear();
  repo.sources.clear();
  for (let i=0;i<1000;i++) {
    const id=String(i).padStart(4,'0');
    repo.hypotheses.set(id,{...first,id,locality:i%2 ? 'Westminster' : null});
    repo.saves.set(id,{...lead,id,contentSourcePlaceId:id});
  }
  const times:number[]=[];
  for (let sample=0;sample<5;sample++) {
    const service = new PlaceService(repo);
    const start=performance.now();
    const view=await service.listForUser('owner',{facets:true,summary:true,limit:24});
    times.push(performance.now()-start);
    assert.equal(view.itemCount,1000);
    assert.equal(view.displayItemCount,1);
    assert.equal(view.facets?.[0].count,1);
  }
  console.log('1000 saves, cold Place category summary median ms',times.sort((a,b)=>a-b)[2].toFixed(2));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
