// The Cloudflare Function behind "Report a problem" (functions/api/report.ts),
// with Turnstile and GitHub faked: what it accepts, what it sends to GitHub.
import { test, expect } from '@playwright/test';
import { onRequestPost, clean, parseReport } from '../../functions/api/report';

const ENV = { GITHUB_TOKEN: 'gh-token', TURNSTILE_SECRET_KEY: 'ts-secret' };
const GOOD = {
  word: { chars: '月光', pron: 'ngiet6 gong1', english: 'moonlight', set: 'Core vocabulary' },
  problems: ['audio-wrong'], comment: 'Sounds like @someone said #12', token: 'tok',
};

type Call = { url: string; method: string; body: unknown; auth?: string | null };
function fakeFetch(opts: { turnstile?: boolean; existing?: number } = {}) {
  const calls: Call[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    calls.push({ url, method, body, auth: headers.get('Authorization') });
    const reply = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
    if (url.includes('turnstile')) return reply({ success: opts.turnstile !== false });
    if (url.includes('/search/issues')) return reply({ items: opts.existing ? [{ number: opts.existing, title: 'Word report: 月光 (ngiet6 gong1)' }] : [] });
    return reply({ number: 1 });
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = real; } };
}

const post = (body: unknown, env: Record<string, string> = ENV, origin = 'https://hakka.pages.dev') =>
  onRequestPost({
    request: new Request('https://hakka.pages.dev/api/report', {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: origin },
    }),
    env,
  });

test('opens a labelled issue for a new word', async () => {
  const f = fakeFetch();
  try {
    const res = await post(GOOD);
    expect(res.status).toBe(200);
    const verify = f.calls.find(c => c.url.includes('siteverify'))!;
    expect((verify.body as FormData).get('secret')).toBe('ts-secret');
    expect((verify.body as FormData).get('remoteip')).toBeNull(); // no IP address leaves the Function
    const create = f.calls.find(c => c.method === 'POST' && c.url.endsWith('/repos/Hydramus/Hakka-flashcards-site/issues'))!;
    expect(create.auth).toBe('Bearer gh-token');
    const issue = create.body as { title: string; body: string; labels: string[] };
    expect(issue.title).toBe('Word report: 月光 (ngiet6 gong1)');
    expect(issue.labels).toEqual(['word report']);
    expect(issue.body).toContain('- The audio sounds wrong');
    expect(issue.body).toContain('> Sounds like @​someone said #​12'); // no pings, no issue links
  } finally { f.restore(); }
});

test('adds a comment when the word already has an open report', async () => {
  const f = fakeFetch({ existing: 42 });
  try {
    expect((await post(GOOD)).status).toBe(200);
    expect(f.calls.some(c => c.method === 'POST' && c.url.endsWith('/issues/42/comments'))).toBe(true);
    expect(f.calls.some(c => c.method === 'POST' && c.url.endsWith('/issues'))).toBe(false);
  } finally { f.restore(); }
});

test('refuses: failed bot check, other sites, bad input, missing secrets', async () => {
  const f = fakeFetch({ turnstile: false });
  try {
    expect((await post(GOOD)).status).toBe(403);
    expect(f.calls.some(c => c.url.includes('api.github.com'))).toBe(false);
  } finally { f.restore(); }
  const g = fakeFetch();
  try {
    expect((await post(GOOD, ENV, 'https://evil.example')).status).toBe(403);
    expect((await post({ ...GOOD, problems: ['made-up'] })).status).toBe(400);
    expect((await post({ ...GOOD, problems: [] })).status).toBe(400);
    expect((await post({ ...GOOD, word: { chars: '', pron: 'x' } })).status).toBe(400);
    expect((await post({ ...GOOD, token: '' })).status).toBe(400);
    expect((await post(GOOD, {})).status).toBe(503);
    expect(g.calls).toEqual([]);
  } finally { g.restore(); }
});

test('clean() strips what could misbehave in an issue', () => {
  expect(clean('<img src=x> hi\u0007', 100)).toBe('&lt;img src=x> hi');
  expect(clean('x'.repeat(900), 500)).toHaveLength(500);
  expect(clean(42, 10)).toBe('');
  expect(parseReport({ ...GOOD, problems: ['audio-wrong', 'audio-wrong'] })).toBeNull();
});
