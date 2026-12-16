import { TimeBreak, TimeEntry } from '../types/database';

export const TZ = 'America/New_York';

/** Returns YYYY-MM-DD in America/New_York */
export function todayNY(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

/**
 * HP Home Improvements pay week: Saturday -> Friday.
 * Given any YYYY-MM-DD date, returns { start: Saturday, end: Friday }.
 */
export function getPayWeekRange(dateStr: string): { start: string; end: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = dt.getUTCDay(); // 0=Sun .. 6=Sat
  const daysSinceSat = (dow + 1) % 7;
  const sat = new Date(dt.getTime() - daysSinceSat * 86400000);
  const fri = new Date(sat.getTime() + 6 * 86400000);
  return {
    start: sat.toISOString().slice(0, 10),
    end: fri.toISOString().slice(0, 10)
  };
}

export function shiftDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export function formatShortDate(dateStr: string, lang: 'en' | 'es'): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  }).format(dt);
}

export function formatTimeNY(iso: string | null, lang: 'en' | 'es'): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', {
    timeZone: TZ,
    hour: 'numeric',
    minute: '2-digit'
  }).format(new Date(iso));
}

export function computeBreakMinutes(breaks: TimeBreak[] = [], nowMs = Date.now()): number {
  let totalMs = 0;
  for (const b of breaks) {
    const start = new Date(b.break_start_at).getTime();
    const end = b.break_end_at ? new Date(b.break_end_at).getTime() : nowMs;
    if (end > start) totalMs += end - start;
  }
  return Math.round(totalMs / 60000);
}

export function computeNetHours(entry: TimeEntry, nowMs = Date.now()): number {
  // Live timers use formatElapsed. Totals only include finished shifts.
  if (!entry.clock_out_at || entry.time_breaks?.some(b => !b.break_end_at)) return 0;
  const start = new Date(entry.clock_in_at).getTime();
  const end = entry.clock_out_at ? new Date(entry.clock_out_at).getTime() : nowMs;
  const breakMins = computeBreakMinutes(entry.time_breaks || [], nowMs);
  const netMins = Math.max(0, Math.round((end - start) / 60000) - breakMins);
  return Math.round((netMins / 60) * 100) / 100;
}

export function formatElapsed(startIso: string, breaks: TimeBreak[] = []): string {
  const now = Date.now();
  const start = new Date(startIso).getTime();
  const breakMs = computeBreakMinutes(breaks, now) * 60000;
  const diff = Math.max(0, now - start - breakMs);
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}
