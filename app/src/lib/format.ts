// Single minutes definition (PRD M1): floor((check_out ?? now) - check_in) in minutes.
export function minutesBetween(startIso: string, endIso: string | null, now = Date.now()): number {
  const end = endIso ? Date.parse(endIso) : now;
  return Math.max(0, Math.floor((end - Date.parse(startIso)) / 60000));
}

export function hmm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

const IST = 'Asia/Kolkata';

export function timeIst(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit' });
}

// Today's date in Pune as YYYY-MM-DD (matches the server's ist_today()).
export function todayIst(): string {
  return toYmd(new Date());
}

export function toYmd(d: Date): string {
  // en-CA formats as YYYY-MM-DD
  return d.toLocaleDateString('en-CA', { timeZone: IST });
}

export function dateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
}

// "Thursday, 10 December"
export function longDateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
}

// Greeting by the hour in Pune.
export function greeting(now = new Date()): string {
  const h = Number(now.toLocaleTimeString('en-GB', { timeZone: IST, hour: '2-digit', hour12: false }).slice(0, 2));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function rangeLabel(start: string, end: string): string {
  return start === end ? dateLabel(start) : `${dateLabel(start)} – ${dateLabel(end)}`;
}

// Weekdays between two YYYY-MM-DD dates, inclusive (preview only; the server computes the real value).
// Mon–Fri in the range, minus any `skip` days (company holidays); mirrors working_days() in 0007.
export function weekdays(start: string, end: string, skip: string[] = []): number {
  let n = 0;
  const d = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (d <= last) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !skip.includes(d.toISOString().slice(0, 10))) n++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return n;
}

// Calendar maths on YYYY-MM-DD strings (UTC, no time zone drift).
export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// 1 = Monday … 7 = Sunday
export function isoDow(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay() || 7;
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

// ₹1,850 / ₹1,850.50 (Indian digit grouping).
export function inr(n: number): string {
  return `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}
