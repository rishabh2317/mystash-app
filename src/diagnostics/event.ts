import type { ErrorEvent, StackFrame } from '@sentry/react-native';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const errorTypes = new Set(['Error','TypeError','RangeError','ReferenceError','SyntaxError','URIError']);
function bundle(path?: string) {
  // Preserve the same artifact name on the frame and its debug image.
  const name = path?.split(/[?#]/,1)[0].split('/').pop();
  return name && /^(?:main\.jsbundle|(?:index(?:\.(?:android|ios))?|main)\.bundle)$/.test(name)
    ? 'app:///'+name : undefined;
}
function frame(input:StackFrame):StackFrame[] {
  const filename=bundle(input.filename ?? input.abs_path);
  if (!filename || !Number.isSafeInteger(input.lineno) || input.lineno!<0) return [];
  const result:StackFrame={filename,lineno:input.lineno,in_app:true};
  if (Number.isSafeInteger(input.colno) && input.colno!>=0) result.colno=input.colno;
  return [result];
}

export function mobileCrashEvent(event:ErrorEvent, release:string, environment:string):ErrorEvent|null {
  const error=event.exception?.values?.at(-1);
  if (!error) return null;
  const images=event.debug_meta?.images?.flatMap(image=>{
    const file=bundle(image.code_file);
    return image.type==='sourcemap' && file && uuid.test(image.debug_id)
      ? [{type:'sourcemap' as const,code_file:file,debug_id:image.debug_id}] : [];
  });
  return {
    type:undefined, event_id:event.event_id && /^[0-9a-f]{32}$/i.test(event.event_id)?event.event_id:undefined,
    timestamp:event.timestamp, platform:'javascript',release,environment,
    level:event.level==='fatal'?'fatal':'error',
    exception:{values:[{type:errorTypes.has(error.type??'')?error.type:'Error',value:'Mobile exception',
      mechanism:{type:'generic',handled:error.mechanism?.handled===true},
      stacktrace:{frames:(error.stacktrace?.frames??[]).slice(-50).flatMap(frame)}}]},
    debug_meta:images?.length?{images}:undefined,
  };
}
