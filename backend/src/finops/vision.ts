// GAX may retry a Creator annotation inside a single SDK promise. Install below
// that retry loop. The existing SDK retry, deadline and cancellation policies apply.
import { InterceptingCall, Metadata, status, type CallInvocationTransformer, type Interceptor, type StatusObject } from '@grpc/grpc-js';
import { currentOperation, measured, meteringEnabled } from './meter';

type Feature = 'text_detection' | 'logo_detection';
export function visionCallOptions(feature: Feature) {
  if (!meteringEnabled() && !currentOperation()) return {};
  const seen = new WeakMap<object,number>();
  const transform: CallInvocationTransformer = call => {
    const request = call.argument;
    const retry = seen.get(request) ?? 0;
    seen.set(request, retry + 1);
    const intercept: Interceptor = (options,nextCall) => new InterceptingCall(nextCall(options), {
      start(metadata,listener,start) {
        let unitCount = 0;
        let forward: (()=>void) | undefined;
        const response = () => new Promise<StatusObject>(resolve => {
          start(metadata,{
            onReceiveMessage(message, next) {
              unitCount = message?.responses?.filter((r: {error?: {code?:number}}) => !r.error?.code).length ?? 0;
              next(message);
            },
            onReceiveStatus(result, next) {
              forward = () => next(result);
              resolve(result);
            },
          });
        });
        void measured('cloud_vision',feature,response,result => ({
          complete:result.code === status.OK && unitCount === request.requests.length,
          counters:{grpc_status:result.code}, units:{[feature]:unitCount},
        }), retry).then(() => forward?.(), () => {
          // Non-retryable accounting failure. Leave any dispatched call pending.
          listener.onReceiveStatus({code:status.INTERNAL,details:'Usage accounting unavailable',metadata:new Metadata()});
        });
      },
    });
    return {...call,callOptions:{...call.callOptions,interceptors:[...(call.callOptions.interceptors ?? []),intercept]}};
  };
  return {'grpc.callInvocationTransformer':transform};
}
