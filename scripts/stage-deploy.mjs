// Copy exactly the files Cloudflare Pages would publish into .deploy/, and check
// them against Pages' limits. The tests serve this folder, so a file that is
// gitignored (and so never deployed) breaks the tests instead of the live site.
//
// "Would publish" = every file git tracks, plus new files that aren't ignored
// (what `git add -A` would commit), as they are in the working folder now, minus
// the files that are for developers rather than the site (DEV_ONLY below).
// There is no build step on Cloudflare: app.js is committed.
//
// Usage: node scripts/stage-deploy.mjs [outDir]

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

// https://developers.cloudflare.com/pages/platform/limits/ (Free plan)
const MAX_FILES = 20_000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_HEADER_RULES = 100;
const MAX_HEADER_LINE = 2_000;

// Kept out of the published site: tests, source, tooling, notes and config.
// (fonts/README.md stays: it carries the font's licence.)
const DEV_ONLY = [
  /^tests\//, /^src\//, /^scripts\//, /^functions\//, /^docs\//,
  /^(package(-lock)?\.json|tsconfig\.json|playwright\.config\.ts|wrangler\.jsonc|README\.md|LICENSE|\.gitignore)$/,
];

const root = process.cwd();
const out = join(root, process.argv[2] || '.deploy');

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\0')
  .filter(f => f && existsSync(f) && statSync(f).isFile()) // drop deleted files
  .filter(f => !DEV_ONLY.some(re => re.test(f)));

const problems = [];
if (files.length > MAX_FILES) problems.push(`${files.length} files; Cloudflare Pages allows ${MAX_FILES}.`);

rmSync(out, { recursive: true, force: true });
let bytes = 0;
for (const f of files) {
  const size = statSync(f).size;
  bytes += size;
  if (size > MAX_FILE_BYTES) problems.push(`${f} is ${(size / 1048576).toFixed(1)} MiB; the limit is 25 MiB.`);
  mkdirSync(dirname(join(out, f)), { recursive: true });
  copyFileSync(f, join(out, f));
}

if (existsSync('_headers')) {
  const lines = readFileSync('_headers', 'utf8').split(/\r?\n/);
  const rules = lines.filter(l => l.trim() && !l.startsWith('#') && !/^\s/.test(l)).length;
  if (rules > MAX_HEADER_RULES) problems.push(`_headers has ${rules} rules; the limit is ${MAX_HEADER_RULES}.`);
  lines.forEach((l, i) => { if (l.length > MAX_HEADER_LINE) problems.push(`_headers line ${i + 1} is over ${MAX_HEADER_LINE} characters.`); });
}

for (const must of ['index.html', 'app.js', '404.html', 'sw.js', 'audio/index.json']) {
  if (!files.includes(must)) problems.push(`${must} would not be deployed (missing or gitignored).`);
}

if (problems.length) {
  console.error('Not deployable to Cloudflare Pages:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`Staged ${files.length} files (${(bytes / 1048576).toFixed(1)} MiB) in ${out}`);
