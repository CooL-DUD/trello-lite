/** "Alice (owner)" -> "A", "Иван Петров" -> "ИП" */
export const initials = (name = '') =>
  (name.match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => !['owner', 'member', 'viewer', 'invited'].includes(w.toLowerCase()))
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** SQLite stores UTC "YYYY-MM-DD HH:MM:SS"; show it in the user's local time. */
export function formatDateTime(value) {
  if (!value) return '';
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
}
