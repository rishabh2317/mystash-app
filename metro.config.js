const {getDefaultConfig}=require('expo/metro-config');
const enabled=process.env.MYSTASH_CRASH_REPORTING==='true' && process.env.MYSTASH_PUBLIC_WEB!=='true' && process.env.MYSTASH_PUBLIC_WEB_PROOF!=='true';
module.exports=enabled
  ? require('@sentry/react-native/metro').getSentryExpoConfig(__dirname,{includeWebReplay:false,injectReleaseForWeb:false})
  : getDefaultConfig(__dirname);
