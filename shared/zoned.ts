/** Wall-clock times in a named time zone, on both sides of a form and in the feeds. */

/** Minutes a zone is ahead of UTC at a moment (handles daylight saving). */
function zoneOffset(tz: string, at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  );
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(at / 60000) * 60000) / 60000;
}

/** Wall-clock time in a zone → UTC milliseconds. */
export function zonedToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const first = wall - zoneOffset(tz, wall) * 60000;
  return wall - zoneOffset(tz, first) * 60000; // second pass settles daylight-saving changes
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** A stored moment as a date-and-time field shows it in the zone ("2027-03-01T17:00"). */
export function toZonedInput(iso: string | null | undefined, tz: string): string {
  const at = Date.parse(iso ?? '');
  if (Number.isNaN(at)) return '';
  return new Date(at + zoneOffset(tz, at) * 60000).toISOString().slice(0, 16);
}

/** What was typed in that field, read in the zone, back to a stored moment. */
export function fromZonedInput(local: string, tz: string): string | null {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  return new Date(zonedToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], tz)).toISOString();
}
