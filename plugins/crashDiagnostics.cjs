const {execFileSync} = require('node:child_process');
const path = require('node:path');

module.exports=function crashDiagnostics(config,env) {
  if (env.MYSTASH_CRASH_REPORTING!=='true') return config;
  const profiles = {
    production: 'production',
    'diagnostics-staging': 'staging',
    'diagnostics-staging-js': 'staging',
    'diagnostics-staging-native': 'staging',
  };
  const profileEnvironment = profiles[env.EAS_BUILD_PROFILE];
  const environment = env.MYSTASH_DIAGNOSTICS_ENVIRONMENT || profileEnvironment;
  if (!['production', 'staging'].includes(environment) ||
      (env.EAS_BUILD_PROFILE && environment !== profileEnvironment)) {
    throw Error('Crash reporting requires a matching diagnostics build profile and environment.');
  }
  let release = env.MYSTASH_DIAGNOSTICS_RELEASE;
  if (!release || env.EAS_BUILD_GIT_COMMIT_HASH) {
    const sha = env.EAS_BUILD_GIT_COMMIT_HASH || execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: path.resolve(__dirname, '..'), encoding: 'utf8',
    }).trim();
    const expected = `mystash@${config.version}+${sha}`;
    if (release && release !== expected) throw Error('Configured crash release differs from the build commit.');
    release = expected;
  }
  const dsn=env.MYSTASH_MOBILE_SENTRY_DSN;
  if (!environment || !/^mystash@[0-9]+\.[0-9]+\.[0-9]+\+[0-9a-f]{7,40}$/.test(release??'') ||
      !/^https:\/\/[a-f0-9]{32}@o[0-9]+\.ingest(?:\.[a-z]+)?\.sentry\.io\/[0-9]+$/.test(dsn??'') ||
      ![env.SENTRY_ORG,env.SENTRY_PROJECT].every(v=>/^[a-z0-9][a-z0-9-]*$/.test(v??''))) {
    throw Error('Crash reporting requires a release profile, version and Git SHA, mobile project DSN, organization and project.');
  }
  const native=env.MYSTASH_NATIVE_CRASH_REPORTING==='true';
  const drill=env.MYSTASH_DIAGNOSTICS_DRILL;
  if (drill && (environment!=='staging' || !['js','native'].includes(drill) || (drill==='native' && !native)))
    throw Error('Crash drills require a staging diagnostics candidate and matching capture mode.');
  if (env.EAS_BUILD==='true' && !env.SENTRY_AUTH_TOKEN) throw Error('Crash reporting builds require the symbol upload token.');
  if (env.EAS_BUILD==='true' && [env.SENTRY_DISABLE_AUTO_UPLOAD,env.SENTRY_ALLOW_FAILURE].includes('true'))
    throw Error('Crash reporting builds require successful symbol uploads.');
  return {...config,extra:{...config.extra,crashDiagnostics:{enabled:true,dsn,release,environment,native,drill}},
    plugins:[...(config.plugins??[]),['@sentry/react-native/expo',{organization:env.SENTRY_ORG,project:env.SENTRY_PROJECT,
      experimental_android:{enableAndroidGradlePlugin:true,includeProguardMapping:true,autoUploadProguardMapping:true,
        uploadNativeSymbols:true,autoUploadNativeSymbols:true,includeNativeSources:false,includeSourceContext:false}}]]};
};
