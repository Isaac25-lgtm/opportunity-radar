/** Reading requirements out of notices: who may apply, where they must work, degrees, negation. */
import { describe, expect, it } from 'vitest';
import { extractRequirements } from '../../worker/domain/ingestion/extract';
import { placesFromField } from '../../shared/countries';

const job = (t: string) => extractRequirements(t, { category: 'job' });
const study = (t: string, title?: string) => extractRequirements(t, { category: 'scholarship', title });

describe('nationality restrictions', () => {
  it.each([
    ['Open only to South African citizens.', ['South Africa']],
    ['This call is open to East African nationals only.', ['East Africa']],
    ['Open only to US citizens.', ['United States']],
    ['Applicants must be U.S. citizens.', ['United States']],
    ['Applicants must be citizens of the United States.', ['United States']],
    ['Open only to Indian nationals.', ['India']],
    ['Restricted to Nigerian citizens.', ['Nigeria']],
    ['Applicants must be citizens of Germany.', ['Germany']],
    ['Open to citizens of Kenya, Uganda and Tanzania only.', ['Kenya', 'Uganda', 'Tanzania']],
    [
      'Applicants must be nationals of one of the following countries: Ghana, Nigeria or Senegal.',
      ['Ghana', 'Nigeria', 'Senegal'],
    ],
    ['Eligible applicants are Kenyan, Ugandan or Rwandan nationals.', ['Kenya', 'Uganda', 'Rwanda']],
    ['Candidates must hold South Sudanese nationality.', ['South Sudan']],
    ['Only African women may apply.', ['Africa']],
    ['Open to EU citizens only.', ['European Union']],
    ['Only applicants from developing countries are eligible.', ['Developing countries']],
    ['You must be a citizen of a Commonwealth country.', ['Commonwealth']],
  ])('%s', (text, want) => {
    expect(study(text).eligible_countries).toEqual(want);
  });

  it.each([
    'Applicants of any nationality may apply.',
    'Open to all nationalities.',
    'The project serves citizens of Uganda in five districts.',
    'You will work with South African partners.',
    'Applicants from Africa are encouraged to apply.',
    'Open to candidates regardless of nationality.',
    'Please send your application to us.',
    'Kenyan citizenship is not required.',
  ])('records no restriction: %s', (text) => {
    expect(study(text).eligible_countries).toBeUndefined();
  });

  it('records nationalities that are ruled out', () => {
    const r = study('US citizens are not eligible.');
    expect(r.eligible_countries).toBeUndefined();
    expect(r.excluded_countries).toEqual(['United States']);
  });
});

describe('where the work may be done from', () => {
  it.each([
    ['You must be authorized to work in the United States.', ['United States']],
    ['Applicants must have the right to work in the UK.', ['United Kingdom']],
    ['Candidates must be based in Kenya.', ['Kenya']],
    ['This role is remote (US only).', ['United States']],
    ['You must reside in Canada or the United States.', ['Canada', 'United States']],
    ['Applicants must be residents of South Africa.', ['South Africa']],
  ])('%s', (text, want) => {
    const r = job(text);
    expect(r.work_countries).toEqual(want);
    expect(r.eligible_countries).toBeUndefined();
  });

  it('reads visa sponsorship either way', () => {
    expect(job('Visa sponsorship is available.').visa_sponsorship).toBe(true);
    expect(job('We are unable to offer visa sponsorship.').visa_sponsorship).toBe(false);
  });

  it('reads a source location field', () => {
    expect(placesFromField('USA Only')).toEqual(['United States']);
    expect(placesFromField('Worldwide')).toEqual([]);
    expect(placesFromField('')).toEqual([]);
    expect(placesFromField('Europe, Israel')).toEqual(['Europe', 'Israel']);
    expect(placesFromField('LATAM')).toEqual(['Latin America']);
    expect(placesFromField('Remote, Nairobi, Kenya')).toEqual(['Kenya']);
    expect(placesFromField('Home based - EMEA; Office Based - London, UK')).toEqual([
      'EMEA',
      'United Kingdom',
    ]);
    // Not recognised: kept, so eligibility becomes a question instead of a silent yes.
    expect(placesFromField('CET +/- 3 hours')).not.toEqual([]);
  });
});

describe('degrees', () => {
  it('separates the degree offered from the degree needed', () => {
    const r = study("Fully funded PhD scholarship. Applicants must hold a completed master's degree.");
    expect(r.degree_levels).toEqual(['phd']);
    expect(r.education_level).toBe('master');
    expect(r.funding).toBe('full');
  });
  it('takes an explicit bachelor route into a PhD', () => {
    const r = study("PhD positions in biology. Bachelor's degree holders may apply directly.");
    expect(r.degree_levels).toEqual(['phd']);
    expect(r.education_level).toBe('bachelor');
  });
  it('accepts the lower of two alternatives, and the higher of two joint requirements', () => {
    expect(
      study("PhD programme. Applicants must have a bachelor's or master's degree.").education_level,
    ).toBe('bachelor');
    expect(
      study("PhD programme. Applicants must have a bachelor's and a master's degree.").education_level,
    ).toBe('master');
  });
  it('uses the title for the level offered', () => {
    expect(
      study('Applicants must hold a BSc in Physics.', 'MSc scholarship in Physics').degree_levels,
    ).toEqual(['master']);
  });
  it('does not treat a preferred degree as required', () => {
    expect(job("A Master's degree is an advantage.").education_level).toBeUndefined();
  });
  it('reads partial funding even when "fully funded" is negated', () => {
    expect(study('This PhD is not fully funded.').funding).toBe('partial');
    expect(study('Partially funded PhD.').funding).toBe('partial');
  });
});

describe('negation', () => {
  it.each([
    'A tax clearance certificate is not required.',
    'Tax clearance is optional.',
    'Bidders are exempt from providing tax clearance.',
  ])('not a requirement: %s', (t) => {
    expect(extractRequirements(t).tax_clearance_required).toBeUndefined();
  });
  it('still records a real requirement next to a negated one', () => {
    const r = extractRequirements(
      'A valid tax clearance certificate is required. A trading licence is not required.',
    );
    expect(r.tax_clearance_required).toBe(true);
    expect(r.licenses).toBeUndefined();
  });
  it('keeps turnover in the currency the notice uses', () => {
    const r = extractRequirements('Bidders need an average annual turnover of USD 500,000.');
    expect(r.min_turnover_ugx).toBeUndefined();
    expect(r.min_turnover_text).toBe('USD 500,000');
  });
});
