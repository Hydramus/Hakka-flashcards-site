// "Your week" at the top of My progress: day streak, words learned, accuracy,
// a 7-day chart of answers, and a nudge to keep progress safe.
// Covers all sets (the lists below it follow the chosen set).
import { $, escapeHTML, setText } from './dom';
import { app } from './state';
import { dayStreak, lastDays } from './activity';
import { daysSinceBackup, downloadBackup } from './backup';
import { isIOS, isStandalone } from './pwa';

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function chartHTML(): { html: string; answers: number; right: number; fresh: number } {
  const days = lastDays(7);
  const max = Math.max(1, ...days.map(d => d.day[0]));
  let answers = 0, right = 0, fresh = 0;
  const slots = days.map((d, i) => {
    const [n, ok, , nw] = d.day;
    answers += n; right += ok; fresh += nw;
    const today = i === days.length - 1;
    const name = today ? 'Today' : d.date.toLocaleDateString(undefined, { weekday: 'short' });
    const full = d.date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    const tip = n ? `${today ? 'Today' : full}: ${plural(n, 'answer')}, ${ok.toLocaleString()} right, ${plural(nw, 'new word')}` : `${today ? 'Today' : full}: no study`;
    const h = n ? Math.max(4, Math.round((n / max) * 100)) : 0;
    return `
      <button type="button" class="bar-slot${today ? ' today' : ''}" data-tip="${escapeHTML(tip)}" aria-label="${escapeHTML(tip)}">
        <span class="bar-plot">${today && n ? `<span class="bar-value">${n}</span>` : ''}${h ? `<span class="bar" style="height:${h}%"></span>` : ''}</span>
        <span class="bar-day">${escapeHTML(name)}</span>
      </button>`;
  }).join('');
  return { html: slots, answers, right, fresh };
}

function keepSafeHTML(learned: number): string {
  if (!learned) return '';
  if (isIOS() && !isStandalone()) {
    return `<p><strong>Keep your progress safe on iPhone.</strong> Safari can clear a website's saved data if you don't visit for about a week. Add this site to your Home Screen to stop that: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>`;
  }
  const since = daysSinceBackup();
  if (learned >= 20 && (since === null || since > 30)) {
    return `<p>You've learned ${plural(learned, 'word')}. Progress lives only in this browser, so ${since === null ? 'download a backup now and then' : `your last backup was ${since} days ago`}.</p>
      <button type="button" class="btn" id="keep-safe-backup">Download backup</button>`;
  }
  return '';
}

export function renderWeek(): void {
  let learned = 0;
  for (const c of app.pool.cards.values()) if ((c.reps || 0) > 0) learned++;
  const { html, answers, right, fresh } = chartHTML();

  const streak = dayStreak();
  setText('stat-streak', streak);
  setText('stat-streak-label', streak === 1 ? 'day streak' : 'days in a row');
  setText('stat-learned', learned.toLocaleString());
  setText('stat-learned-label', learned === 1 ? 'word learned' : 'words learned');
  setText('stat-accuracy', answers ? `${Math.round((right / answers) * 100)}%` : '–');
  const chart = $('week-chart');
  if (chart) chart.innerHTML = html;
  setText('week-note', answers
    ? `${plural(answers, 'answer')} and ${plural(fresh, 'new word')} in the last 7 days.`
    : 'No study in the last 7 days yet. Flashcards is a good place to start.');

  const safe = $('keep-safe');
  if (safe) {
    safe.innerHTML = keepSafeHTML(learned);
    safe.hidden = !safe.innerHTML;
    $('keep-safe-backup')?.addEventListener('click', () => { downloadBackup(); renderWeek(); });
  }
}
