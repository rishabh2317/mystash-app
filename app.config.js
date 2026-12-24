const { existsSync, readFileSync } = require('node:fs');

/** Native client configuration is selected by build profile and checked against its project and package. */
module.exports = ({ config }) => {
  if (process.env.MYSTASH_PUBLIC_WEB_PROOF === 'true' || process.env.MYSTASH_PUBLIC_WEB === 'true') {
    return { ...config, plugins: [['expo-router', { root: './public-web/app', sitemap: false }]], web: { ...config.web, output: 'single', favicon: './public/home/media/favicon-orb.png' } };
  }
  config = require('./plugins/crashDiagnostics.cjs')(config, process.env);
  if (process.env.MYSTASH_APP_LINKS_ENABLED === 'true') {
    config = { ...config, android: { ...config.android, intentFilters: [...(config.android?.intentFilters || []), { action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host: 'mystash.in', pathPrefix: '/stash/' }, { scheme: 'https', host: 'mystash.in', pathPrefix: '/creator/' }, { scheme: 'https', host: 'mystash.in', pathPrefix: '/collection/' }], category: ['BROWSABLE', 'DEFAULT'] }] }, ios: { ...config.ios, associatedDomains: [...new Set([...(config.ios?.associatedDomains || []), 'applinks:mystash.in'])] } };
  }
  const versionCode = process.env.MYSTASH_ANDROID_VERSION_CODE;
  if (versionCode) {
    if (!/^\d+$/.test(versionCode) || Number(versionCode) < 1 || Number(versionCode) > 2100000000) {
      throw new Error('Android versionCode must be a positive integer within the Play limit.');
    }
    config = { ...config, android: { ...config.android, versionCode: Number(versionCode) } };
  }
  const qa = process.env.EAS_BUILD_PROFILE === 'universal-find-qa';
  const production = process.env.EAS_BUILD_PROFILE === 'production' && process.env.MYSTASH_PRODUCTION_FIREBASE_PROJECT_ID;
  if (!qa && !production) return config;
  if (production && process.env.EAS_BUILD_PLATFORM === 'ios') return config;
  const profile = qa ? 'Universal Find QA' : 'Production Android';
  const file = process.env.GOOGLE_SERVICES_JSON;
  // EAS secret file variables exist on the builder, not during every local CLI/config read.
  if (!file) {
    if (process.env.EAS_BUILD === 'true') throw new Error(profile + ' requires the approved Firebase client configuration.');
    return config;
  }
  if (!existsSync(file)) throw new Error(profile + ' Firebase client configuration is unavailable.');
  const google = JSON.parse(readFileSync(file, 'utf8'));
  const expectedProject = qa ? process.env.MYSTASH_QA_FIREBASE_PROJECT_ID : process.env.MYSTASH_PRODUCTION_FIREBASE_PROJECT_ID;
  if (google.private_key || google.type === 'service_account' || !expectedProject
    || google.project_info?.project_id !== expectedProject
    || !google.client?.some(client => client.client_info?.android_client_info?.package_name === config.android?.package)) {
    throw new Error(profile + ' requires Firebase client configuration for the approved project and existing Android package.');
  }
  return { ...config, android: { ...config.android, googleServicesFile: file } };
};
