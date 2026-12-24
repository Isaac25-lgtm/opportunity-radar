import { describe, expect, it } from 'vitest';
import {
  CURRENCIES,
  aboutIn,
  convert,
  countryCode,
  currencyOfCountry,
  formatAmount,
  parsePay,
  parseStated,
} from '../../shared/currency';
import { worldCountryNames } from '../../shared/countries';
import { businessProfileSchema, requirementsSchema } from '../../shared/schemas';
import { extractRequirements } from '../../worker/domain/ingestion/extract';
import { matchBusiness } from '../../worker/domain/matching/business';

const rates = { USD: 1, UGX: 3700, GBP: 0.75, EUR: 0.86, KES: 129 };
const plain = (s: string | null) => s?.replace(/\u00a0/g, ' ');

describe('currency of a country', () => {
  it('finds it from the ISO code, and falls back to dollars', () => {
    expect(['UG', 'gb', 'DE', 'HR', 'SN', 'IN', 'US', 'EC', 'ZW'].map(currencyOfCountry)).toEqual([
      'UGX',
      'GBP',
      'EUR',
      'EUR',
      'XOF',
      'INR',
      'USD',
      'USD',
      'USD',
    ]);
    expect(currencyOfCountry(null)).toBe('USD');
    expect(currencyOfCountry('QQ')).toBe('USD');
  });
  it('finds the ISO code from the names people write in a profile', () => {
    expect(['Uganda', 'UK', 'USA', 'United States', 'Kenya'].map(countryCode)).toEqual([
      'UG',
      'GB',
      'US',
      'US',
      'KE',
    ]);
    expect(countryCode('')).toBeNull();
    expect(countryCode('Atlantis')).toBeNull();
  });
  it('knows every country offered in the profile form', () => {
    expect(worldCountryNames().filter((c) => !countryCode(c))).toEqual([]);
  });
  it('lists no currency twice', () => {
    expect(new Set(CURRENCIES).size).toBe(CURRENCIES.length);
  });
});

describe('amounts', () => {
  it('converts through dollars, and not without a rate', () => {
    expect(convert(75, 'GBP', 'UGX', rates)).toBe(370_000);
    expect(convert(75, 'GBP', 'JPY', rates)).toBeNull();
    expect(convert(75, 'GBP', 'GBP', null)).toBe(75);
  });
  it('writes amounts so the currency is always clear', () => {
    expect(plain(formatAmount(55_500, 'UGX'))).toBe('UGX 55,500');
    expect(formatAmount(12.9, 'EUR')).toBe('€12.90');
    expect(formatAmount(20, 'CAD')).toBe('CA$20');
    expect(plain(formatAmount(1_850_000_000, 'UGX'))).toBe('UGX 1.85B');
    expect(plain(aboutIn(15, 'USD', 'UGX', rates))).toBe('about UGX 55,500');
    expect(aboutIn(15, 'USD', 'USD', rates)).toBeNull();
    expect(aboutIn(15, 'USD', 'UGX', null)).toBeNull();
  });
  it('reads stated values only when the currency is certain', () => {
    expect(parseStated('GBP 250,000')).toEqual({ amount: 250_000, currency: 'GBP' });
    for (const x of ['$250,000', 'ABC 5', '250,000', 'GBP 0', null]) expect(parseStated(x)).toBeNull();
  });
  it('reads pay ranges, and leaves unclear ones alone', () => {
    expect(parsePay('$170k - $200k')).toEqual({ from: 170_000, to: 200_000, per: '' });
    expect(parsePay('$50-$75 /hour')).toEqual({ from: 50, to: 75, per: ' an hour' });
    expect(parsePay('$85-155k')).toEqual({ from: 85_000, to: 155_000, per: '' });
    expect(parsePay('$120,000 per year')).toEqual({ from: 120_000, to: 120_000, per: ' a year' });
    for (const x of ['$35,3k- $52k', '70K-80K', '€50k', '$90k - $20', 'Competitive'])
      expect(parsePay(x)).toBeNull();
  });
});

describe('minimum turnover in a notice', () => {
  const read = (s: string) => extractRequirements(`Bidders must meet this rule: ${s}.`, 'tender');
  it('keeps the amount with its currency', () => {
    expect(read('average annual turnover of at least KES 20,000,000')).toMatchObject({
      min_turnover_amount: 20_000_000,
      min_turnover_currency: 'KES',
    });
    expect(read('minimum annual turnover of £2 million')).toMatchObject({
      min_turnover_amount: 2_000_000,
      min_turnover_currency: 'GBP',
    });
  });
  it('does not take a bare number for an amount', () => {
    expect(read('annual turnover for 2023 of at least USD 1.5 million')).toMatchObject({
      min_turnover_amount: 1_500_000,
      min_turnover_currency: 'USD',
    });
    const r = read('annual turnover for 2023 must be shown');
    expect(r.min_turnover_amount ?? null).toBeNull();
    expect(r.min_turnover_text ?? '').not.toContain('2,023');
  });
});

describe('matching a company across currencies', () => {
  const opp = (requirements: object, meta: object = {}) =>
    ({
      category: 'tender',
      title: 'Supply of desks',
      description: 'Supply of desks',
      country: 'Uganda',
      deadline_at: null,
      meta,
      requirements: requirementsSchema.parse({ applicant_type: 'business', ...requirements }),
    }) as any;
  const firm = businessProfileSchema.parse({
    registration_country: 'Uganda',
    turnover_band: '50k_250k',
    products_services: ['desks'],
  }) as any;
  const weights = { domain: 35, eligibility: 20, categories: 15, geography: 15, capacity: 15 } as any;
  const run = (o: any, p = firm, r: any = rates) =>
    JSON.stringify(matchBusiness(p, o, weights, new Date('2026-12-24'), r)).replace(/\u00a0/g, ' ');

  it('compares the minimum in dollars and shows both amounts', () => {
    const over = run(opp({ min_turnover_amount: 3_700_000_000, min_turnover_currency: 'UGX' }));
    expect(over).toContain('UGX 3.7B (about $1M)');
    expect(over).toContain('Requires turnover of');
    expect(run(opp({ min_turnover_amount: 37_000_000, min_turnover_currency: 'UGX' }))).toContain(
      'is above the minimum',
    );
  });
  it('asks instead of ruling out when there is no rate, or the amounts are close', () => {
    const none = run(opp({ min_turnover_amount: 3_700_000_000, min_turnover_currency: 'UGX' }), firm, null);
    expect(none).toContain('Confirm your annual turnover');
    expect(none).not.toContain('Requires turnover of');
    // About $270,000: just over the band, within what an exchange rate can move.
    expect(run(opp({ min_turnover_amount: 1_000_000_000, min_turnover_currency: 'UGX' }))).not.toContain(
      'Requires turnover of',
    );
  });
  it('compares a published value with contract sizes given in another currency', () => {
    const p = {
      ...firm,
      contract_currency: 'UGX',
      preferred_contract_min: 100_000_000,
      preferred_contract_max: 2_000_000_000,
    };
    expect(run(opp({}, { value: 'GBP 75,000' }), p)).toContain(
      '£75,000 (about UGX 370M) is within your preferred range',
    );
    expect(run(opp({}, { value: 'GBP 7,500,000' }), p)).not.toContain('within your preferred range');
  });
});
