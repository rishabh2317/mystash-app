// Only the configured first-party API receives the verified caller credential.
export async function forwardPublication(origin:string|undefined,body:unknown,bearer:string,
  replay:string|null,transport:typeof fetch=fetch):Promise<Response>{
  if(!origin)throw Error('Publication API not configured');
  const url=new URL(origin);
  if(url.protocol!=='https:'||url.origin+'/'!==url.href||url.username||url.password)
    throw Error('Invalid publication API origin');
  const headers=new Headers({'Content-Type':'application/json',Authorization:bearer});
  if(replay)headers.set('Idempotency-Key',replay);
  return transport(new URL('/publish',url),{method:'POST',headers,body:JSON.stringify(body),redirect:'error',
    signal:AbortSignal.timeout(90000)});
}
