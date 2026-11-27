// Local fixtures only. Never pushes, deploys or opens a linked database.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
for(const [label,dir]of [['backend','backend/src'],['client','src']]){
 const tests=files(dir).filter(p=>p.endsWith('.test.ts')&&!p.endsWith('.integration.test.ts')&&!p.includes('/pipeline/legacy/'));
 const result=spawnSync(process.execPath,['--import','./backend/node_modules/tsx/dist/loader.mjs','--test','--test-concurrency=4','--test-timeout=20000',...tests],{encoding:'utf8',env:{...process.env,NODE_ENV:'production'},maxBuffer:30*1024*1024});
 fs.writeFileSync(`/private/tmp/mystash-release-${label}.txt`,result.stdout+result.stderr);
 console.log(label,tests.length,'files',result.status,(result.stdout.match(/# (tests|pass|fail|cancelled|skipped) \d+/g)||[]).join(', '));
 if(result.status!==0)process.exitCode=1;
}
