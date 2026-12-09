/** Retry one startup probe at a time, including when no clients are polling. */
export function schemaReadiness(check:()=>Promise<void>, report:(e:unknown)=>void,
  schedule:(fn:()=>void,ms:number)=>void=(fn,ms)=>{setTimeout(fn,ms).unref();}){
  let ready=false,backoff=1000;
  let signal!:()=>void;
  const whenReady=new Promise<void>(resolve=>{signal=resolve;});
  async function probe(){
    try{await check();ready=true;signal();}
    catch(e){report(e);schedule(()=>void probe(),backoff);backoff=Math.min(30000,backoff*2);}
  }
  const initial=probe();
  return {async available(){await initial;return ready;},whenReady};
}
