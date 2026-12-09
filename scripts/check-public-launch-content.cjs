// Local release check. No policy text or support destination is assumed.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const legal = 'public/home/legal';
const placeholder = /content to be added|draft placeholder|privacy policy coming soon|replace this placeholder/i;

function publicLaunchContentProblems(read = name => fs.readFileSync(path.join(root, name), 'utf8')) {
  const problems = [];
  const footer = read('public/home/index.html').match(/<footer\b[\s\S]*?<\/footer>/i)?.[0] ?? '';
  const pages = [...new Set(Array.from(footer.matchAll(/href="\/(\w[\w-]*)"/g), m => m[1]))];
  if (!pages.includes('privacy') || !pages.includes('contact') || !pages.includes('account-deletion'))
    problems.push('Public footer is missing a privacy, contact or account deletion link');
  for (const name of [...pages.map(slug => legal + '/' + slug + '.html'), 'app/settings/privacy.tsx']) {
    try {
      if (placeholder.test(read(name))) problems.push(name + ' contains draft copy');
    } catch { problems.push(name + ' is missing or unreadable'); }
  }
  return problems;
}

module.exports = { publicLaunchContentProblems };
if (require.main === module) {
  const problems = publicLaunchContentProblems();
  for (const problem of problems) console.error(problem);
  process.exitCode = problems.length ? 1 : 0;
}
