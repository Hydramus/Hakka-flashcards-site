// Cloudflare Pages Function: POST /api/report
//
// Receives a "Report a problem with this word" form from the site (src/ts/report.ts),
// checks Cloudflare Turnstile (the bot check), then opens a GitHub issue labelled
// "word report", or adds a comment if that word already has an open one.
//
// Secrets, set in Cloudflare → the Pages project → Settings → Variables and Secrets:
//   GITHUB_TOKEN           fine-grained token with Issues: read and write on this repo only
//   TURNSTILE_SECRET_KEY   from Cloudflare → Turnstile → the site's secret key
//   GITHUB_REPO            optional, "owner/name"; defaults to the repo below
// Without the two secrets it answers 503 and the site says reporting isn't on yet.
//
// Privacy: nothing about the person is stored or forwarded (not even their IP address
// to Turnstile). The issue holds the word, the ticked problems and the optional comment.

interface Env {
  GITHUB_TOKEN?: string;
  TURNSTILE_SECRET_KEY?: string;
  GITHUB_REPO?: string;
}

const DEFAULT_REPO = 'Hydramus/Hakka-flashcards-site';
const LABEL = 'word report';

/** Must match REPORT_PROBLEMS in src/ts/reportconfig.ts. */
export const PROBLEMS: Record<string, string> = {
  'audio-missing': "The audio doesn't play",
  'audio-wrong': 'The audio sounds wrong',
  'pronunciation': 'The pronunciation spelling or tones look wrong',
  'meaning': 'A meaning is wrong or missing',
  'characters': 'The characters look wrong',
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

/** Plain text for an issue: no control characters, @mentions or #links, no HTML. */
export function clean(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/@/g, '@​')          // don't notify GitHub users
    .replace(/#(?=\d)/g, '#​')    // don't link other issues
    .replace(/</g, '&lt;')
    .trim()
    .slice(0, max);
}

interface Report { chars: string; pron: string; english: string; set: string; problems: string[]; comment: string; token: string }

export function parseReport(raw: unknown): Report | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { word?: Record<string, unknown>; problems?: unknown; comment?: unknown; token?: unknown };
  const w = r.word || {};
  const chars = clean(w.chars, 60);
  const pron = clean(w.pron, 160);
  if (!chars || !pron) return null;
  if (!Array.isArray(r.problems)) return null;
  const problems = [...new Set(r.problems.filter((p): p is string => typeof p === 'string' && p in PROBLEMS))];
  if (!problems.length || problems.length !== r.problems.length) return null;
  if (typeof r.token !== 'string' || !r.token || r.token.length > 2048) return null;
  return {
    chars, pron,
    english: clean(w.english, 300),
    set: clean(w.set, 80),
    problems,
    comment: clean(r.comment, 500),
    token: r.token,
  };
}

export function issueTitle(r: Pick<Report, 'chars' | 'pron'>): string {
  return `Word report: ${r.chars} (${r.pron})`;
}

export function reportText(r: Report): string {
  const lines = [`**Word:** ${r.chars}`, `**Pronunciation:** ${r.pron}`];
  if (r.english) lines.push(`**English:** ${r.english}`);
  if (r.set) lines.push(`**Studying:** ${r.set}`);
  lines.push('', '**Problems:**', ...r.problems.map(p => `- ${PROBLEMS[p]}`));
  if (r.comment) lines.push('', '**Comment:**', ...r.comment.split('\n').map(l => `> ${l}`));
  lines.push('', '<sub>Sent with the "Report a problem" button on the site.</sub>');
  return lines.join('\n');
}

async function turnstileOk(secret: string, token: string): Promise<boolean> {
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  if (!res.ok) return false;
  const data = await res.json() as { success?: boolean };
  return data.success === true;
}

function github(env: Env) {
  const headers = {
    'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'hakka-flashcards-word-report',
    'Content-Type': 'application/json',
  };
  return async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(`https://api.github.com${path}`, {
      method: init.method || 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (!res.ok) throw new Error(`GitHub ${res.status} on ${path}`);
    return res.json() as Promise<any>; // GitHub's JSON; only a few fields are read
  };
}

export async function onRequestPost({ request, env }: { request: Request; env: Env }): Promise<Response> {
  if (!env.GITHUB_TOKEN || !env.TURNSTILE_SECRET_KEY) return json(503, { error: 'not-configured' });

  // Only the site itself may send reports.
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json(403, { error: 'origin' });
  if (Number(request.headers.get('Content-Length') || 0) > 8192) return json(413, { error: 'too-large' });

  let report: Report | null = null;
  try { report = parseReport(await request.json()); } catch { /* not JSON */ }
  if (!report) return json(400, { error: 'invalid' });

  if (!(await turnstileOk(env.TURNSTILE_SECRET_KEY, report.token))) return json(403, { error: 'check-failed' });

  const repo = env.GITHUB_REPO || DEFAULT_REPO;
  const gh = github(env);
  const title = issueTitle(report);
  const body = reportText(report);
  try {
    const q = `repo:${repo} is:issue is:open label:"${LABEL}" in:title "${title.replace(/"/g, '')}"`;
    const found = await gh(`/search/issues?q=${encodeURIComponent(q)}&per_page=10`);
    const existing = (found.items || []).find((i: { title: string }) => i.title === title);
    if (existing) {
      await gh(`/repos/${repo}/issues/${existing.number}/comments`, { method: 'POST', body: { body } });
    } else {
      await gh(`/repos/${repo}/issues`, { method: 'POST', body: { title, body, labels: [LABEL] } });
    }
  } catch (err) {
    console.error('word report failed:', (err as Error).message);
    return json(502, { error: 'github' });
  }
  return json(200, { ok: true });
}
