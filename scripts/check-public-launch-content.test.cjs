const { test } = require('node:test');
const assert = require('node:assert/strict');
const { publicLaunchContentProblems } = require('./check-public-launch-content.cjs');

test('flags linked missing pages and app draft copy; does not reject supplied final content', () => {
  const footer = '<footer><a href="/privacy">Privacy</a><a href="/contact">Contact</a><a href="/account-deletion">Delete</a></footer>';
  const read = name => name === 'public/home/index.html' ? footer : 'Final fixture copy';
  assert.deepEqual(publicLaunchContentProblems(read), []);
  const problems = publicLaunchContentProblems(name => {
    if (name.endsWith('contact.html')) throw Error('missing');
    if (name.endsWith('privacy.tsx')) return 'Draft placeholder';
    return read(name);
  });
  assert.deepEqual(problems, ['public/home/legal/contact.html is missing or unreadable','app/settings/privacy.tsx contains draft copy']);
});
