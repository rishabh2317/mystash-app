// Pass the .hbc file from an offline Expo export made with --source-maps.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {TraceMap,eachMapping,originalPositionFor}=require('@jridgewell/trace-mapping');
for (const file of process.argv.slice(2)) {
  const map=JSON.parse(fs.readFileSync(file+'.map','utf8'));
  assert.match(map.debugId,/^[a-f0-9-]{36}$/i);
  assert.ok(fs.readFileSync(file).includes(map.debugId),'Hermes bundle and map must share a debug ID');
  const trace=new TraceMap(map);
  const source=map.sources.findIndex(s=>s.endsWith('/diagnostics/bootstrap.native.ts'));
  assert.ok(source>=0);
  const line=map.sourcesContent[source].split('\n').findIndex(s=>s.includes("throw new Error('Mystash synthetic crash')"))+1;
  assert.ok(line>0);
  let frame;
  eachMapping(trace,m=>{
    if (!frame && m.source===map.sources[source] && m.originalLine===line) frame=m;
  });
  assert.ok(frame,'Synthetic JS drill line must have a Hermes mapping');
  const original=originalPositionFor(trace,{line:frame.generatedLine,column:frame.generatedColumn});
  assert.equal(original.source,map.sources[source]);assert.equal(original.line,line);
  console.log('PASS '+file.split('/').slice(-2).join('/')+' maps the synthetic crash to '+original.source+':'+line);
}
if (!process.argv[2]) throw Error('Pass an exported Hermes bundle');
