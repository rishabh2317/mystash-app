import assert from 'node:assert/strict';import {test} from 'node:test';import {retentionDecision,MediaDependency} from './policy';
const base:MediaDependency={role:'master',activeJob:false,retryable:false,referenced:false,keepOriginal:false,completedAt:0,capabilityUntil:null};
test('active, retryable, referenced or explicitly retained media is never age eligible',()=>{
 for(const key of ['activeJob','retryable','referenced','keepOriginal'] as const)assert.equal(retentionDecision({...base,completedAt:1,[key]:true},1e12),'retain');
 assert.equal(retentionDecision({...base,completedAt:1},1e12),'eligible');
 assert.equal(retentionDecision({...base,completedAt:1},100),'retain');
});
