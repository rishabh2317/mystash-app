import Constants from 'expo-constants';
import {mobileCrashEvent} from './event';

const config=Constants.expoConfig?.extra?.crashDiagnostics;
if (!__DEV__ && config?.enabled===true) {
  const Sentry:typeof import('@sentry/react-native')=require('@sentry/react-native');
  Sentry.init({
    dsn:config.dsn,release:config.release,environment:config.environment,
    enableNative:config.native===true,enableNativeCrashHandling:config.native===true,
    sendDefaultPii:false,maxBreadcrumbs:0,attachScreenshot:false,attachViewHierarchy:false,attachThreads:false,
    enableNdkScopeSync:false,enableAutoSessionTracking:false,enableAutoPerformanceTracing:false,
    enableCaptureFailedRequests:false,enableAppHangTracking:false,enableWatchdogTerminationTracking:false,
    sendClientReports:false,enableLogs:false,tracePropagationTargets:[],maxCacheItems:10,
    defaultIntegrations:[Sentry.reactNativeErrorHandlersIntegration(),Sentry.createReactNativeRewriteFrames()],
    beforeSend:(event,hint)=>{
      if (hint.attachments?.length) return null;
      return mobileCrashEvent(event,config.release,config.environment);
    },
    onReady:({didCallNativeInit})=>{
      if (config.drill==='native' && !didCallNativeInit) return;
      if (config.environment!=='staging' || !['js','native'].includes(config.drill)) return;
      const storage:typeof import('@react-native-async-storage/async-storage').default=
        require('@react-native-async-storage/async-storage').default;
      const key='diagnostics.drill.'+config.release+'.'+config.drill;
      void (async()=>{
        if (await storage.getItem(key)) return;
        await storage.setItem(key,'1');
        setTimeout(()=>{
          if (config.drill==='js') throw new Error('Mystash synthetic crash');
          if (config.native) Sentry.nativeCrash();
        },5000);
      })().catch(()=>undefined);
    },
  });
}
