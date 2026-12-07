import assert from 'node:assert/strict';
import test from 'node:test';
import { Metadata, status, type CallProperties, type Interceptor, type StatusObject } from '@grpc/grpc-js';
import { withOperation, type MeterStore } from './meter';
import { visionCallOptions } from './vision';

// Exercise the same grpc-js InterceptingCall and GAX invocation transformer as
// the SDK. The terminal transport is in-memory, including its retryable status.
for (const feature of ['text_detection','logo_detection'] as const) {
  test(feature+' counts physical RPCs including SDK retries and preserves statuses',async () => {
    const events=new Map<string,Record<string,unknown>>();
    const store:MeterStore={
      async admit(){},
      async start(row){events.set(String(row.id),{...row,state:'pending'});},
      async finish(id,row){Object.assign(events.get(id)!,row);},
    };
    await withOperation({id:'test',kind:'create',action:'automatic'},async()=>{
      const config=visionCallOptions(feature);
      const transform=config['grpc.callInvocationTransformer']!;
      const request={requests:[{image:{content:'private-canary'}}]};
      for(const code of [status.UNAVAILABLE,status.OK]){
        const props=transform({argument:request,callOptions:{}} as CallProperties<unknown,unknown>);
        const intercept=props.callOptions.interceptors![0];
        const call=intercept({} as Parameters<Interceptor>[0],()=>({
          start(_md,listener){
            const active=[...events.values()].filter(r=>r.provider==='cloud_vision' && r.state==='pending');
            assert.equal(active.length,1);
            if(code===status.OK) listener!.onReceiveMessage!({responses:[{textAnnotations:[]}]});
            listener!.onReceiveStatus!({code,details:'',metadata:new Metadata()});
          },
          cancelWithStatus(){},getPeer(){return '';},sendMessage(){},sendMessageWithContext(){},startRead(){},halfClose(){},
          getAuthContext(){return null;},
        }));
        const result=await new Promise<StatusObject>(resolve=>call.start(new Metadata(),{onReceiveStatus:resolve}));
        assert.equal(result.code,code);
      }
    },0,store);
    const attempts=[...events.values()].filter(e=>e.provider==='cloud_vision');
    assert.deepEqual(attempts.map(e=>e.provider_retry),[0,1]);
    assert.deepEqual(attempts.map(e=>e.state),['unknown','observed']);
    assert.deepEqual(attempts[1].units,{[feature]:1});
    assert.doesNotMatch(JSON.stringify(attempts),/private-canary/);
  });
}
