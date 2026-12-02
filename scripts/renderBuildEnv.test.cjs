/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { transformSync } = require('@babel/core');
const root = path.resolve(__dirname, '..');
const target = require('../eas.json').build['render-test'].env.EXPO_PUBLIC_MYSTASH_INGEST_URL;

function compile(profile, source = 'const endpoint = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;', backend = 'render') {
  const oldProfile = process.env.EAS_BUILD_PROFILE;
  const oldUrl = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;
  const oldBackend = process.env.MYSTASH_QA_BACKEND;
  try {
    if (profile) process.env.EAS_BUILD_PROFILE = profile;
    else delete process.env.EAS_BUILD_PROFILE;
    process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL = 'https://api-dev.mystash.in';
    process.env.MYSTASH_QA_BACKEND = backend;
    return transformSync(source, {
      filename: path.join(root, 'src/renderBuildEndpointFixture.js'),
      configFile: path.join(root, 'babel.config.js'), babelrc: false,
      caller: { name: 'metro', bundler: 'metro', platform: 'android', isDev: false },
    }).code;
  } finally {
    if (oldProfile === undefined) delete process.env.EAS_BUILD_PROFILE;
    else process.env.EAS_BUILD_PROFILE = oldProfile;
    if (oldUrl === undefined) delete process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;
    else process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL = oldUrl;
    if (oldBackend === undefined) delete process.env.MYSTASH_QA_BACKEND;
    else process.env.MYSTASH_QA_BACKEND = oldBackend;
  }
}

test('Render release embeds its profile endpoint despite stale shared preview environment', () => {
  for (const profile of ['render-test', 'android-share-validation', 'universal-find-qa', 'universal-find-qa-core']) {
    const code = compile(profile);
    assert.ok(code.includes(target));
    assert.ok(!code.includes('api-dev.mystash.in'));
  }
});
test('GitHub QA Mac selection embeds the verified Mac endpoint', () => {
  const code = compile('universal-find-qa-core', undefined, 'mac');
  assert.ok(code.includes('https://api-dev.mystash.in'));
  assert.ok(!code.includes(target));
  assert.ok(compile('universal-find-qa', undefined, 'mac').includes('https://api-dev.mystash.in'));
  assert.throws(() => compile('universal-find-qa', undefined, 'other'), /Unknown QA backend/);
  assert.throws(() => compile('universal-find-qa-core', undefined, 'other'), /Unknown QA backend/);
});
test('local, preview, pilot and production endpoints remain untouched across cached configs', () => {
  for (const profile of [undefined, 'preview', 'analytics-pilot', 'production', 'render-test', undefined]) {
    const code = compile(profile);
    assert.ok(code.includes(profile === 'render-test' ? target : 'https://api-dev.mystash.in'));
  }
});
test('all endpoint reads in a module use the Render endpoint', () => {
  const code = compile('render-test', 'const a = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL; const b = process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL?.replace(/\\/$/, "");');
  assert.equal(code.split(target).length - 1, 2);
});
test('rejects insecure or credential-bearing build targets', () => {
  for (const backendUrl of ['http://localhost:8787', 'https://user:password@example.com', 'https://example.com?token=x']) {
    assert.throws(() => transformSync('process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;', {
      configFile: false, babelrc: false,
      plugins: [[require('./renderBuildEnv.cjs'), { backendUrl }]],
    }), /public HTTPS/);
  }
});

test("public web uses its current origin for every shared API read",()=>{const code=transformSync("const url=process.env.EXPO_PUBLIC_MYSTASH_INGEST_URL;",{configFile:false,babelrc:false,plugins:[[require("./renderBuildEnv.cjs"),{sameOrigin:true}]]}).code;assert.match(code,/window.location.origin/);assert.ok(!code.includes("mystash.in"));});
