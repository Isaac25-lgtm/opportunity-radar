import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fromZonedInput, isTimeZone, toZonedInput } from '../../shared/zoned';
import { canonicalCountry } from '../../shared/countries';

it.each([
  ['UTC', '2027-03-01T17:00:00.000Z', '2027-03-01T17:00'],
  ['Africa/Kampala', '2027-03-01T14:00:00.000Z', '2027-03-01T17:00'],
  ['Europe/London', '2027-07-01T16:00:00.000Z', '2027-07-01T17:00'],
  ['Europe/London', '2027-01-15T17:00:00.000Z', '2027-01-15T17:00'],
  ['America/New_York', '2027-03-14T21:00:00.000Z', '2027-03-14T17:00'],
  ['Asia/Kathmandu', '2027-03-01T20:15:00.000Z', '2027-03-02T02:00'],
])('a closing time in %s reads and saves as the same moment', (tz, iso, local) => {
  expect(toZonedInput(iso, tz)).toBe(local);
  expect(fromZonedInput(local, tz)).toBe(iso);
});

it('refuses what is not a zone or a time', () => {
  expect([isTimeZone('Europe/London'), isTimeZone('London')]).toEqual([true, false]);
  expect([toZonedInput(null, 'UTC'), fromZonedInput('', 'UTC')]).toEqual(['', null]);
});

it('the Python service knows the same countries', () => {
  const list = JSON.parse(readFileSync('ai-service/app/countries.json', 'utf8')) as Record<string, string[]>;
  expect(Object.keys(list).length).toBeGreaterThan(190);
  for (const [name, also] of Object.entries(list))
    for (const x of [name, ...also]) expect(canonicalCountry(x), x).toBe(name);
});
