export function fmtDate(
  iso: string | null | undefined,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', opts);
}

export function fmtDateTime(iso: string | null | undefined, tz?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: tz ?? undefined,
      timeZoneName: 'short',
    });
  } catch {
    return d.toLocaleString('en-GB');
  }
}

export function relTime(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (Math.abs(m) < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return fmtDate(iso);
}

/**
 * The closing date as one day. The official date and the reader's date can differ by one (23:59 in
 * Kigali is already tomorrow in Kampala), so we show the earlier of the two: nobody is told a day late.
 */
export function fmtDeadlineDate(iso: string | null | undefined, tz?: string | null): string {
  if (!iso || !tz) return fmtDate(iso);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    const day = (timeZone?: string) => d.toLocaleDateString('en-CA', { timeZone });
    const official = day(tz) < day();
    return fmtDate(iso, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      ...(official ? { timeZone: tz } : {}),
    });
  } catch {
    return fmtDate(iso);
  }
}

/** How long is left, in the units that matter: minutes and hours on the last days, then days. */
export function deadlineLabel(
  iso: string | null | undefined,
  now = Date.now(),
  tz?: string | null,
): {
  text: string;
  tone: 'bad' | 'warn' | 'ok' | 'muted';
} {
  const at = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(at)) return { text: 'No deadline published', tone: 'muted' };
  const min = Math.floor((at - now) / 60000);
  const n = (v: number, unit: string) => `${v} ${unit}${v === 1 ? '' : 's'}`;
  if (min < 0) return { text: `Closed ${fmtDeadlineDate(iso, tz)}`, tone: 'muted' };
  if (min < 60) return { text: `Closes in ${n(Math.max(1, min), 'minute')}`, tone: 'bad' };
  if (min < 48 * 60) return { text: `Closes in ${n(Math.floor(min / 60), 'hour')}`, tone: 'bad' };
  const days = Math.floor(min / 1440);
  if (days <= 3) return { text: `Closes in ${n(days, 'day')}`, tone: 'bad' };
  if (days <= 14) return { text: `Closes in ${n(days, 'day')}`, tone: 'warn' };
  return { text: `Closes ${fmtDeadlineDate(iso, tz)}`, tone: 'ok' };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}
