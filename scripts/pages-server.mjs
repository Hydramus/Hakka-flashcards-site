// A small local server that serves a folder the way Cloudflare Pages serves a
// static site, so the tests see what the live site will do. No dependencies.
//
// What it copies from Pages (https://developers.cloudflare.com/pages/configuration/serving-pages/
// and .../configuration/headers/):
//   - _headers rules: one * per pattern, :placeholders, every matching rule's headers
//     applied in file order, a repeated header joined with ", ", "! Name" removes a
//     header an earlier rule added. _headers and _redirects themselves are not served.
//   - Pages' default headers (Access-Control-Allow-Origin, Referrer-Policy,
//     X-Content-Type-Options, ETag, Cache-Control: public, max-age=0, must-revalidate),
//     which _headers can override. 304 for a matching If-None-Match.
//   - .html addresses redirect to the address without it (/index.html -> /,
//     /about.html -> /about), and /about serves about.html.
//   - A missing file gets the nearest 404.html with status 404, or, if the site
//     has no 404.html at all, the home page with status 200.
//   - Range requests get the whole file with 200.
// Not copied: _redirects, Functions, compression. Pages doesn't document the status
// code of the .html redirect; this uses 308. The hosting tests check it loosely so
// they pass against the real site too (BASE_URL=... npm run test:e2e).
//
// Usage: node scripts/pages-server.mjs <folder> [port]

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve as absolute, sep } from 'node:path';

const root = absolute(process.argv[2] || '.');
const port = Number(process.argv[3] || 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript',
  '.mjs': 'application/javascript', '.json': 'application/json', '.map': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.csv': 'text/csv; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

// ----- _headers -----
function parseHeaders(file) {
  if (!existsSync(file)) return [];
  const rules = [];
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = line.trim();
      if (/^https?:/.test(pattern)) { console.warn(`pages-server: skipping absolute-URL rule ${pattern}`); rules.push(null); continue; }
      if ((pattern.match(/\*/g) || []).length > 1) throw new Error(`_headers: more than one * in ${pattern}`);
      const names = [];
      const re = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/, () => { names.push('splat'); return '(.*)'; })
        .replace(/:([A-Za-z]\w*)/g, (_, n) => { names.push(n); return '([^/]+)'; });
      rules.push({ re: new RegExp(`^${re}$`), names, ops: [] });
      continue;
    }
    const rule = rules[rules.length - 1];
    if (rule === undefined) throw new Error(`_headers: header before any URL: ${line}`);
    if (rule === null) continue;
    const t = line.trim();
    if (t.startsWith('!')) rule.ops.push({ remove: t.slice(1).trim().toLowerCase() });
    else {
      const i = t.indexOf(':');
      if (i < 1) throw new Error(`_headers: not "Name: value": ${line}`);
      rule.ops.push({ name: t.slice(0, i).trim(), value: t.slice(i + 1).trim() });
    }
  }
  return rules.filter(Boolean);
}

function customHeaders(rules, path) {
  const out = new Map(); // lower-case name -> [Name, value]
  for (const rule of rules) {
    const m = rule.re.exec(path);
    if (!m) continue;
    const vars = Object.fromEntries(rule.names.map((n, i) => [n, m[i + 1]]));
    for (const op of rule.ops) {
      if (op.remove) { out.delete(op.remove); continue; }
      const value = op.value.replace(/:([A-Za-z]\w*)/g, (s, n) => (n in vars ? vars[n] : s));
      const key = op.name.toLowerCase();
      out.set(key, out.has(key) ? [out.get(key)[0], `${out.get(key)[1]}, ${value}`] : [op.name, value]);
    }
  }
  return out;
}

const headerRules = parseHeaders(join(root, '_headers'));

// ----- files -----
const isFile = p => existsSync(p) && statSync(p).isFile();
const isDir = p => existsSync(p) && statSync(p).isDirectory();
const HIDDEN = new Set(['/_headers', '/_redirects']);

function nearest404(path) {
  const parts = path.split('/').slice(1, -1);
  for (let i = parts.length; i >= 0; i--) {
    const f = join(root, ...parts.slice(0, i), '404.html');
    if (isFile(f)) return f;
  }
  return null;
}

// Returns { redirect } or { file, status }.
function resolve(path) {
  if (path.endsWith('/index.html')) return { redirect: path.slice(0, -'index.html'.length) };
  if (path.endsWith('.html')) return { redirect: path.slice(0, -'.html'.length) };
  if (!HIDDEN.has(path)) {
    const p = join(root, path);
    if (path.endsWith('/') && isFile(join(p, 'index.html'))) return { file: join(p, 'index.html'), status: 200 };
    if (!path.endsWith('/') && isFile(p)) return { file: p, status: 200 };
    if (!path.endsWith('/') && isFile(p + '.html')) return { file: p + '.html', status: 200 };
    if (!path.endsWith('/') && isDir(p) && isFile(join(p, 'index.html'))) return { redirect: path + '/' };
  }
  const notFound = nearest404(path);
  if (notFound) return { file: notFound, status: 404 };
  return { file: join(root, 'index.html'), status: 200 }; // no 404.html: Pages assumes a single-page app
}

createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  const url = new URL(req.url, 'http://localhost');
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  if (path.split('/').includes('..') || path.includes('\0')) { res.writeHead(400).end(); return; }

  const r = resolve(path);
  if (r.redirect !== undefined) {
    res.writeHead(308, { Location: encodeURI(r.redirect) + url.search }).end();
    return;
  }
  if (!r.file.startsWith(root + sep) && r.file !== root) { res.writeHead(400).end(); return; }

  const body = readFileSync(r.file);
  const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
  const headers = new Map([
    ['access-control-allow-origin', ['Access-Control-Allow-Origin', '*']],
    ['referrer-policy', ['Referrer-Policy', 'strict-origin-when-cross-origin']],
    ['x-content-type-options', ['X-Content-Type-Options', 'nosniff']],
    ['content-type', ['Content-Type', TYPES[extname(r.file).toLowerCase()] || 'application/octet-stream']],
    ['etag', ['ETag', etag]],
    ['cache-control', ['Cache-Control', 'public, max-age=0, must-revalidate']],
  ]);
  for (const [k, v] of customHeaders(headerRules, path)) headers.set(k, v); // _headers overrides defaults
  const out = Object.fromEntries([...headers.values()]);

  if (r.status === 200 && req.headers['if-none-match'] === etag) { res.writeHead(304, out).end(); return; }
  res.writeHead(r.status, { ...out, 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving ${root} like Cloudflare Pages on http://127.0.0.1:${port}/`);
});
