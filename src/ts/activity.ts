// Daily activity log, kept on this device (localStorage) next to the card progress.
//
// One entry per local calendar day: [answers, right, wrong, newWords], about 30
// bytes a day. It powers the day streak, the weekly chart and "right this week"
// in My progress, and it travels in the backup file. Nothing leaves the device.

const KEY = 'activity_v1';
const KEEP_DAYS = 400;

export type Day = [answers: number, right: number, wrong: number, newWords: number];
export type ActivityLog = Record<string, Day>;

const pad = (n: number) => String(n).padStart(2, '0');
export function dayKey(t: number = Date.now()): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isDay(v: unknown): v is Day {
  return Array.isArray(v) && v.length === 4 && v.every(x => typeof x === 'number' && isFinite(x) && x >= 0);
}

function load(): ActivityLog {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const out: ActivityLog = {};
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && isDay(v)) out[k] = v;
    }
    return out;
  } catch { return {}; }
}

let lastRaw = localStorage.getItem(KEY);
let log: ActivityLog = load();

/** Another tab may have added answers since: count on top of those, not over them. */
function refresh(): void {
  const raw = localStorage.getItem(KEY);
  if (raw === null || raw === lastRaw) return;
  lastRaw = raw;
  log = load();
}

function save(): void {
  const cutoff = dayKey(Date.now() - KEEP_DAYS * 86400000);
  for (const k of Object.keys(log)) if (k < cutoff) delete log[k];
  const raw = JSON.stringify(log);
  try { localStorage.setItem(KEY, raw); lastRaw = raw; } catch { /* quota / private mode */ }
}

/** Record one answer. `isNew`: the first time this word was ever studied. Returns its day. */
export function recordAnswer(ok: boolean, isNew: boolean): string {
  refresh();
  const k = dayKey();
  const d = log[k] || [0, 0, 0, 0];
  d[0] += 1;
  if (ok) d[1] += 1; else d[2] += 1;
  if (isNew) d[3] += 1;
  log[k] = d;
  save();
  return k;
}

/** Take back an answer recorded on `day`. */
export function unrecordAnswer(day: string, ok: boolean, isNew: boolean): void {
  refresh();
  const d = log[day];
  if (!d) return;
  d[0] -= 1;
  d[ok ? 1 : 2] -= 1;
  if (isNew) d[3] -= 1;
  if (d[0] <= 0) delete log[day];
  save();
}

/** The learner says today's last "wrong" answer was right after all. */
export function correctLastAnswer(): void {
  refresh();
  const d = log[dayKey()];
  if (!d || !d[2]) return;
  d[1] += 1;
  d[2] -= 1;
  save();
}

export function getActivity(): ActivityLog { refresh(); return log; }

/** Merge a log from a backup: per day, keep the larger of each count. */
export function mergeActivity(other: unknown): void {
  if (!other || typeof other !== 'object') return;
  refresh();
  for (const [k, v] of Object.entries(other as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !isDay(v)) continue;
    const mine = log[k];
    log[k] = mine ? (mine.map((x, i) => Math.max(x, v[i])) as Day) : [...v] as Day;
  }
  save();
}

/** The last `n` days, oldest first, ending today. */
export function lastDays(n: number): Array<{ key: string; date: Date; day: Day }> {
  refresh();
  const out = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = dayKey(date.getTime());
    out.push({ key, date, day: log[key] || ([0, 0, 0, 0] as Day) });
  }
  return out;
}

/** Days in a row with at least one answer, ending today (or yesterday, if today has none yet). */
export function dayStreak(): number {
  refresh();
  const today = new Date();
  let streak = 0;
  for (let i = 0; i < KEEP_DAYS; i++) {
    const key = dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i).getTime());
    if ((log[key]?.[0] || 0) > 0) streak++;
    else if (i > 0) break; // a gap ends the streak; an empty *today* doesn't (yet)
  }
  return streak;
}
