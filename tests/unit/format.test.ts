import { describe, expect, it } from 'vitest';
import { deadlineIcs } from '../../src/lib/calendar';
import { deadlineLabel, fmtDeadlineDate } from '../../src/lib/format';
import { pageTitle } from '../../src/lib/pageTitle';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const at = (min: number) => deadlineLabel(new Date(NOW + min * 60_000).toISOString(), NOW).text;

describe('closing date on cards', () => {
  it('never shows a later day than the official one', () => {
    // 23:59 on 15 January in Kigali, whatever time zone the reader is in.
    expect(fmtDeadlineDate('2027-01-15T21:59:00.000Z', 'Africa/Kigali')).toBe('15 Jan 2027');
    expect(['15 Jan 2027', '16 Jan 2027']).toContain(
      fmtDeadlineDate('2027-01-15T14:00:00.000Z', 'Pacific/Auckland'),
    );
  });
  it('copes with missing or unknown values', () => {
    expect(fmtDeadlineDate(null, 'Africa/Kigali')).toBe('—');
    expect(fmtDeadlineDate('2027-01-15T12:00:00.000Z', 'Not/AZone')).toBe('15 Jan 2027');
  });
});

describe('page titles', () => {
  it.each([
    ['/', /^Opportunity Radar — CV builder/],
    ['/pricing', /^Pricing — /],
    ['/app', /^Dashboard — /],
    ['/app/check', /^Check a notice — /],
    ['/app/cvs/import', /^Your CVs — /],
    ['/nope', /^Opportunity Radar — /],
  ])('%s', (path, want) => expect(pageTitle(path)).toMatch(want));
});

describe('time left', () => {
  it.each([
    [-120, 'Closed 24 Dec 2026'],
    [20, 'Closes in 20 minutes'],
    [120, 'Closes in 2 hours'],
    [61, 'Closes in 1 hour'],
    [30 * 60, 'Closes in 30 hours'],
    [3 * 1440, 'Closes in 3 days'],
    [10 * 1440, 'Closes in 10 days'],
  ])('%i minutes → %s', (min, want) => expect(at(min)).toBe(want));
  it('handles a missing deadline', () => expect(deadlineLabel(null).text).toBe('No deadline published'));
});

describe('calendar file', () => {
  const o = {
    id: 'opp_1',
    title: 'PhD, Data; Science',
    deadline: '2027-01-31T17:00:00.000Z',
    details: 'Org',
    url: 'https://x.test',
  };
  it('puts the event at the closing time with two reminders, and keeps its id', () => {
    const ics = deadlineIcs(o);
    expect(ics).toContain('DTEND:20270131T170000Z');
    expect(ics).toContain('UID:opp_1@opportunity-radar');
    expect(ics).toContain('SUMMARY:Deadline: PhD\\, Data\\; Science');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(deadlineIcs({ ...o, deadline: '2027-02-28T17:00:00.000Z' })).toContain(
      'UID:opp_1@opportunity-radar',
    );
  });
  it('keeps every line short enough for calendar apps', () => {
    for (const l of deadlineIcs({ ...o, title: 'x'.repeat(300) }).split('\r\n'))
      expect(l.length).toBeLessThanOrEqual(75);
  });
});
