const {test}=require('node:test');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {BrowserClient,defaultStackParser}=require('@sentry/browser');
const {createTransport}=require('@sentry/core');
const configure=require('../plugins/crashDiagnostics.cjs');
const {mobileCrashEvent}=require('../src/diagnostics/event');
const release='mystash@1.0.0+abcdef0';
const env={MYSTASH_CRASH_REPORTING:'true',EAS_BUILD_PROFILE:'diagnostics-staging',MYSTASH_DIAGNOSTICS_RELEASE:release,
  MYSTASH_MOBILE_SENTRY_DSN:'https://00000000000000000000000000000001@o0.ingest.sentry.io/1',SENTRY_ORG:'fixture',SENTRY_PROJECT:'test'};
test('diagnostics is explicit, secret-free and excludes public web and production crash drills',()=>{
  const config={plugins:['expo-router']};
  assert.equal(configure(config,{}),config);
  const build=configure(config,{...env,EAS_BUILD:'true',SENTRY_AUTH_TOKEN:'upload-secret'});
  assert.equal(build.extra.crashDiagnostics.native,false);
  assert.ok(!JSON.stringify(build).includes('upload-secret'));
  assert.throws(()=>configure(config,{...env,EAS_BUILD:'true'}));
  assert.throws(()=>configure(config,{...env,EAS_BUILD:'true',SENTRY_AUTH_TOKEN:'fixture',SENTRY_DISABLE_AUTO_UPLOAD:'true'}));
  assert.throws(()=>configure(config,{...env,MYSTASH_DIAGNOSTICS_DRILL:'native'}));
  assert.throws(()=>configure(config,{...env,EAS_BUILD_PROFILE:'production',MYSTASH_DIAGNOSTICS_DRILL:'js'}));
  assert.equal(configure(config,{...env,MYSTASH_NATIVE_CRASH_REPORTING:'true',MYSTASH_DIAGNOSTICS_DRILL:'native'}).extra.crashDiagnostics.drill,'native');
});
test('the public web app config never registers the crash plugin or exposes the DSN',()=>{
  for (const mode of ['MYSTASH_PUBLIC_WEB','MYSTASH_PUBLIC_WEB_PROOF']) {
    const raw=execFileSync(process.execPath,['-e',"process.stdout.write(JSON.stringify(require('./app.config.js')({config:{plugins:[]}})))"],
      {cwd:require('node:path').resolve(__dirname,'..'),env:{...process.env,...env,[mode]:'true'},encoding:'utf8'});
    assert.ok(!raw.includes('sentry') && !raw.includes('crashDiagnostics'));
    assert.ok(raw.includes('public-web/app'));
  }
});
test('actual Sentry JS client emits only the reviewed crash fields and preserves symbolication coordinates',async()=>{
  const sent=[];
  const client=new BrowserClient({dsn:env.MYSTASH_MOBILE_SENTRY_DSN,release,environment:'staging',integrations:[],stackParser:defaultStackParser,
    sendClientReports:false,transport:options=>createTransport(options,async request=>{sent.push(request.body);return {statusCode:200};}),
    beforeSend:(event,hint)=>hint.attachments?.length?null:mobileCrashEvent(event,release,'staging')});
  const secret='private-sentinel';
  const file='file:///private/'+secret+'/main.jsbundle';
  const id='01234567-89ab-4def-8888-0123456789ab';
  const event={message:secret,user:{id:secret,email:secret},request:{url:secret,headers:{Authorization:secret}},
    extra:{privateFind:secret},contexts:{device:{name:secret}},tags:{account:secret},breadcrumbs:[{message:secret}],
    exception:{values:[{type:'TypeError',value:secret,stacktrace:{frames:[{filename:file,lineno:1,colno:713,
      function:secret,vars:{token:secret}},{filename:'https://private.invalid/'+secret,lineno:2}]}}]},
    debug_meta:{images:[{type:'sourcemap',code_file:file,debug_id:id}]}};
  client.init();
  client.captureEvent(event);
  client.captureEvent(event,{attachments:[{filename:secret,data:secret}]});
  await client.flush(2000);
  assert.equal(sent.length,1);
  const envelope=String(sent[0]);
  assert.ok(!envelope.includes(secret));
  const payload=JSON.parse(envelope.trim().split('\n').at(-1));
  assert.equal(payload.exception.values[0].value,'Mobile exception');
  assert.deepEqual(payload.exception.values[0].stacktrace.frames,[{filename:'app:///main.jsbundle',lineno:1,colno:713,in_app:true}]);
  assert.equal(payload.debug_meta.images[0].debug_id,id);
  assert.equal(payload.release,release);
  await client.close();
});
test('EAS launch profiles resolve one project locally and on the builder', () => {
  const profiles = require('../eas.json').build;
  const sha = 'abcdef01'.repeat(5);
  const config = {version: '1.0.0'};
  for (const name of ['production', 'diagnostics-staging', 'diagnostics-staging-js', 'diagnostics-staging-native']) {
    const profile = profiles[name];
    const settings = {...env, ...profiles[profile.extends]?.env, ...profile.env,
      EAS_BUILD_PROFILE: undefined, MYSTASH_DIAGNOSTICS_RELEASE: undefined};
    const local = configure(config, settings).extra.crashDiagnostics;
    assert.match(local.release, /^mystash@1\.0\.0\+[a-f0-9]{40}$/);
    const remote = configure(config, {...settings, EAS_BUILD_PROFILE:name, EAS_BUILD_GIT_COMMIT_HASH:sha,
      EAS_BUILD:'true', SENTRY_AUTH_TOKEN:'fixture'}).extra.crashDiagnostics;
    assert.equal(remote.release, 'mystash@1.0.0+'+sha);
    assert.equal(remote.dsn, env.MYSTASH_MOBILE_SENTRY_DSN);
    assert.equal(remote.environment, name === 'production' ? 'production' : 'staging');
    assert.equal(remote.drill, profile.env.MYSTASH_DIAGNOSTICS_DRILL);
    assert.throws(() => configure(config, {...settings, EAS_BUILD_PROFILE:'preview'}));
    assert.throws(() => configure(config, {...settings, EAS_BUILD_GIT_COMMIT_HASH:sha, MYSTASH_DIAGNOSTICS_RELEASE:release}));
  }
});
