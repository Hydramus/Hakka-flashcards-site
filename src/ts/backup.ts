// Backup file: card progress (storage v3 format) plus the daily activity log.
import { app } from './state';
import { snapshot } from './storage';
import { getActivity } from './activity';

const LAST_BACKUP_KEY = 'last_backup_at';

export function downloadBackup(): void {
  const data = { ...snapshot(app.pool), activity: getActivity() };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `hakka-progress-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  try { localStorage.setItem(LAST_BACKUP_KEY, String(Date.now())); } catch { /* ignore */ }
}

/** Days since the last download, or null if never. */
export function daysSinceBackup(): number | null {
  const t = Number(localStorage.getItem(LAST_BACKUP_KEY));
  return t ? Math.floor((Date.now() - t) / 86400000) : null;
}
