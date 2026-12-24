import { describe, expect, it } from 'vitest';
import { deadlineIcs } from '../../src/lib/calendar';
import { deadlineLabel } from '../../src/lib/format';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const at = (min: number) => deadlineLabel(new Date(NOW + min * 60_000).toISOString(), NOW).text;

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
