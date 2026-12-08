import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';

const required={youtube:45,instagram:35,image:40,web:30};
export function cohortErrors(manifest:unknown):string[] {
  const cases=(manifest as {cases?:unknown})?.cases;
  if(!Array.isArray(cases)) return ['Missing cases'];
  const errors:string[]=[], ids=new Set<string>(), inputs=new Set<string>();
  const counts:Record<string,number>={};
  for(const row of cases) {
    if(!row || !Object.hasOwn(required,row.source) || typeof row.id!=='string' || !row.id.trim() ||
        typeof row.input!=='string' || !row.input.trim()) {errors.push('Invalid case'); continue;}
    if(ids.has(row.id) || inputs.has(row.source+'/'+row.input)) errors.push('Duplicate benchmark case '+row.id);
    ids.add(row.id); inputs.add(row.source+'/'+row.input); counts[row.source]=(counts[row.source]??0)+1;
    if(!row.review || !['product','place','both'].includes(row.review.intent) ||
       !['none','target','tie','unsupported'].includes(row.review.noteDisposition) ||
       !Array.isArray(row.review.products) || !Array.isArray(row.review.places) ||
       !Array.isArray(row.review.acceptableImages) || !Array.isArray(row.review.usefulActions) ||
       typeof row.review.reviewer!=='string' || !row.review.reviewer.trim()) errors.push('Missing human annotation for '+row.id);
  }
  for (const [source,expected] of Object.entries(required))
    if(counts[source]!==expected) errors.push(source+' has '+(counts[source]??0)+' of '+expected);
  for (const video of ['ECVWt5eQEIQ','lh6CgoSNrXI','YektcCZrNHE','Sf5fqmFq71c'])
    if(!inputs.has('youtube/'+video)) errors.push('Missing audited YouTube input '+video);
  return errors;
}
if(require.main===module) {
  const content=readFileSync(process.argv[2]??resolve(__dirname,'../docs/finops/find-quality-cohort.json'));
  const errors=cohortErrors(JSON.parse(content.toString('utf8')));
  if(errors.length) {console.error(errors.join('\n'));process.exitCode=1;}
  else console.log('Benchmark cohort SHA-256 '+createHash('sha256').update(content).digest('hex'));
}
