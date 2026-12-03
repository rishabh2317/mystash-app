import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appAlerts} from './appAlert';

test('alerts queue in order, invoke each action once and preserve dismiss callbacks',()=>{
  const seen:string[]=[];
  appAlerts.alert('Remove?',undefined,[{text:'Remove',style:'destructive',onPress:()=>seen.push('remove')}]);
  appAlerts.alert('Permission',undefined,undefined,{cancelable:true,onDismiss:()=>seen.push('dismiss')});
  const first=appAlerts.current()!;
  appAlerts.finish(first,first.buttons[0].onPress);
  appAlerts.finish(first,first.buttons[0].onPress);
  const second=appAlerts.current()!;
  assert.equal(second.title,'Permission');
  appAlerts.finish(second,second.options?.onDismiss);
  assert.deepEqual(seen,['remove','dismiss']);
  assert.equal(appAlerts.current(),undefined);
});
