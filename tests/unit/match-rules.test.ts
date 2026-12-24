/**
 * Cases an outside review (24 December 2026) showed were wrong. Each one once told somebody they could apply
 * when they could not, or the reverse. Keep every case: they are the promises the product makes.
 */
import { describe, expect, it } from 'vitest';
import {
  academicProfileSchema,
  businessProfileSchema,
  careerProfileSchema,
  requirementsSchema,
} from '../../shared/schemas';
import { extractRequirements } from '../../worker/domain/ingestion/extract';
import { findDeadline, readBasic } from '../../worker/domain/notice';
import { mapGreenhouse, mapLever, mapRemotive } from '../../worker/domain/ingestion/connectors/jobs';
import {
  isRecommendable,
  matchProfile,
  rankMatches,
  yearsFromExperience,
  type MatchOpportunity,
} from '../../worker/domain/matching';
import { placeRelation } from '../../shared/countries';

const opp = (o: Record<string, any>): MatchOpportunity =>
  ({
    id: 'x',
    organization: 'Org',
    description: '',
    country: null,
    countries: [],
    location: null,
    remote: 'unknown',
    deadline_at: null,
    status: 'open',
    requirements_source: 'admin',
    meta: {},
    ...o,
    requirements: requirementsSchema.parse(o.requirements ?? {}),
  }) as MatchOpportunity;

const career = (x = {}) =>
  careerProfileSchema.parse({
    headline: 'Data Analyst',
    nationality: 'Uganda',
    country: 'Uganda',
    skills: ['Python', 'SQL'],
    target_titles: ['Data Analyst'],
    work_modes: ['remote'],
    ...x,
  });
const academic = (x = {}) =>
  academicProfileSchema.parse({
    nationality: 'Uganda',
    current_level: 'bachelor',
    field_of_study: 'Data Science',
    target_levels: ['phd'],
    funding_need: 'full',
    accepts_partial: false,
    ...x,
  });
const run = (type: any, data: unknown, o: MatchOpportunity) => matchProfile({ id: 'p', type, data }, o);

const remoteJob = (work: string[]) =>
  opp({
    category: 'job',
    title: 'Data Analyst',
    description: 'Python and SQL',
    remote: 'remote',
    requirements: { skills: ['python', 'sql'], work_countries: work },
  });

describe('where the work may be done from', () => {
  it('rejects a US-only remote job for someone in Uganda, and accepts a worldwide one', () => {
    expect(run('career', career(), remoteJob(['United States'])).eligibility).toBe('not_eligible');
    expect(run('career', career(), remoteJob([])).eligibility).toBe('eligible');
  });
  it('accepts someone who has said they may work there', () => {
    const p = career({ work_authorisation: ['United States'] });
    expect(run('career', p, remoteJob(['United States'])).eligibility).toBe('eligible');
  });
  it('asks a national who lives elsewhere, and asks when sponsorship is offered', () => {
    const national = career({ nationality: 'American' });
    expect(run('career', national, remoteJob(['United States'])).eligibility).toBe('potential');
    const o = remoteJob(['United States']);
    o.requirements.visa_sponsorship = true;
    expect(run('career', career(), o).eligibility).toBe('potential');
  });
  it('asks when the rule is not a place we know', () => {
    expect(run('career', career(), remoteJob(['CET timezone'])).eligibility).toBe('potential');
  });
  it('never recommends an excluded location, even when the person may work there', () => {
    const p = career({ work_authorisation: ['United States'], excluded_locations: ['United States'] });
    const m = run('career', p, remoteJob(['United States']));
    expect(m.conflicts).toHaveLength(1);
    expect(isRecommendable(m)).toBe(false);
  });
  it('reads the rule from older stored listings too', () => {
    const o = remoteJob([]);
    o.meta = { candidate_required_location: 'USA Only' };
    expect(run('career', career(), o).eligibility).toBe('not_eligible');
  });
  it('keeps the source location rule for each job source', () => {
    const rem = mapRemotive(
      {
        id: 1,
        url: 'https://remotive.com/x',
        title: 'Analyst',
        description: 'x',
        candidate_required_location: 'USA Only',
      },
      [],
    )!;
    expect(rem.requirements.work_countries).toEqual(['United States']);
    const gh = mapGreenhouse(
      {
        id: 1,
        absolute_url: 'https://x.test/1',
        title: 'Analyst',
        content: 'x',
        location: { name: 'Nairobi, Kenya' },
      },
      'Org',
    )!;
    expect([gh.country, gh.requirements.work_countries]).toEqual(['Kenya', []]);
    const lv = mapLever(
      {
        id: '1',
        hostedUrl: 'https://x.test/1',
        text: 'Analyst',
        descriptionPlain: 'x',
        country: 'ZA',
        workplaceType: 'remote',
        categories: { location: 'Remote - South Africa' },
      },
      'Org',
    )!;
    expect([lv.country, lv.requirements.work_countries]).toEqual(['South Africa', ['South Africa']]);
  });
  it('asks about permission to work for an on-site job abroad', () => {
    const o = opp({
      category: 'job',
      title: 'Data Analyst',
      description: 'Python SQL',
      country: 'Germany',
      remote: 'onsite',
    });
    expect(run('career', career(), o).missing.join(' ')).toContain('may work in Germany');
  });
  it('leaves out employers the person excluded', () => {
    const o = remoteJob([]);
    o.organization = 'Acme Holdings Ltd';
    expect(isRecommendable(run('career', career({ excluded_employers: ['Acme Holdings'] }), o))).toBe(false);
  });
});

describe('scholarships', () => {
  const phd = (text: string, req = {}) =>
    opp({
      category: 'scholarship',
      title: 'PhD in Data Science',
      description: text,
      requirements: {
        ...extractRequirements(text, { category: 'scholarship', title: 'PhD in Data Science' }),
        fields: ['Data Science'],
        ...req,
      },
    });
  const needsMaster = phd("Fully funded PhD. Applicants must hold a completed master's degree.");

  it('rejects a bachelor holder when a completed master is required', () => {
    expect(run('academic', academic(), needsMaster).eligibility).toBe('not_eligible');
    expect(run('academic', academic({ current_level: 'master' }), needsMaster).eligibility).toBe('eligible');
  });
  it('asks, rather than rejects, when the missing degree is expected', () => {
    const m = run('academic', academic({ expected_level: 'master', expected_date: '2027-03' }), needsMaster);
    expect(m.eligibility).toBe('potential');
    expect(m.missing.join(' ')).toContain('2027-03');
  });
  it('accepts a bachelor holder when the notice says so', () => {
    const m = run(
      'academic',
      academic(),
      phd("Fully funded PhD. Bachelor's degree holders may apply directly."),
    );
    expect(m.eligibility).toBe('eligible');
  });
  it('only asks when the usual entry level is assumed, not stated', () => {
    expect(run('academic', academic(), phd('Fully funded PhD.')).eligibility).toBe('potential');
  });
  it('keeps partial funding out of recommendations when full funding is needed', () => {
    const m = run('academic', academic({ current_level: 'master' }), phd('Partially funded PhD.'));
    expect(m.eligibility).toBe('eligible');
    expect(isRecommendable(m)).toBe(false);
    const ok = run(
      'academic',
      academic({ current_level: 'master', accepts_partial: true }),
      phd('Partially funded PhD.'),
    );
    expect(isRecommendable(ok)).toBe(true);
  });
  it('respects nationalities that are ruled out', () => {
    const m = run('academic', academic(), phd('Fully funded PhD.', { excluded_countries: ['Uganda'] }));
    expect(m.eligibility).toBe('not_eligible');
  });
});

describe('honesty about what was checked', () => {
  it('never says "you qualify" from automatically read requirements', () => {
    for (const requirements_source of ['heuristic', 'none']) {
      const o = { ...remoteJob([]), requirements_source } as MatchOpportunity;
      expect(run('career', career(), o).eligibility).toBe('potential');
    }
  });
  it('does not recommend a call that is only announced', () => {
    const o = remoteJob([]);
    o.meta = { opp_status: 'forecasted' };
    expect(isRecommendable(run('career', career(), o))).toBe(false);
  });
  it('ranks what breaks the person’s rules below what does not', () => {
    const good = { id: 'good', match: { ...run('career', career(), remoteJob([])), score: 50 } };
    const bad = { id: 'bad', match: { ...good.match, score: 99, conflicts: ['x'] } };
    expect(rankMatches([bad, good]).map((x) => x.id)).toEqual(['good', 'bad']);
  });
});

describe('companies', () => {
  const firm = (past: any[]) =>
    businessProfileSchema.parse({
      registration_country: 'Uganda',
      is_registered: true,
      service_lines: ['Software development'],
      procurement_categories: ['services'],
      past_contracts: past,
    });
  const tender = opp({
    category: 'tender',
    title: 'Software development services',
    description: 'software development',
    country: 'Uganda',
    requirements: { min_past_contracts: 2, procurement_categories: ['services'] },
  });
  it('does not count unrelated contracts as similar work', () => {
    const m = run('business', firm([{ title: 'Catering' }, { title: 'Printing' }]), tender);
    expect(m.eligibility).toBe('potential');
    expect(m.missing.join(' ')).toContain('0 of the 2');
  });
  it('counts comparable contracts', () => {
    const m = run(
      'business',
      firm([{ title: 'Payroll software development' }, { title: 'Clinic software' }]),
      tender,
    );
    expect(m.eligibility).toBe('eligible');
  });
});

describe('experience', () => {
  it('counts overlapping jobs once and separate jobs in full', () => {
    const a = { start: '2021-01', end: '2024-01' };
    expect(yearsFromExperience([a, a])).toBe(3);
    expect(yearsFromExperience([a, { start: '2023-01', end: '2025-01' }])).toBe(4);
    expect(yearsFromExperience([a, { start: '2025-01', end: '2026-01' }])).toBe(4);
  });
});

describe('ranking follows the kind of work asked for (found in the live check of 24 December 2026)', () => {
  const role = (title: string, x = {}) =>
    run('career', career({ skills: ['Python', 'SQL', 'Excel'], years_experience: 3 }), {
      ...opp({
        category: 'job',
        title,
        description: 'Use Python and SQL every day.',
        remote: 'remote',
        ...x,
      }),
    });
  it('the right title beats titles that only share words with it', () => {
    const right = role('Senior Data Analyst').score!;
    expect(right).toBeGreaterThan(role('Graduate Recruitment Analyst').score! + 10);
    expect(right).toBeGreaterThan(role('Data Center Infrastructure and Facilities Analyst').score! + 10);
    expect(role('Data and Reporting Analyst').score).toBe(right);
  });
  it('someone who only wants remote work is not recommended an office job', () => {
    const office = role('Data Analyst', { remote: 'onsite', country: 'Canada', location: 'Toronto, Canada' });
    expect(office.score).toBeLessThanOrEqual(35);
    expect(office.reasons.map((r) => r.detail).join(' ')).toContain(
      'On-site role; you asked for remote work.',
    );
  });
  it('another kind of job that shares one skill stays below what we alert about', () => {
    const one = role('Graduate Recruitment Analyst', { description: 'Report on hiring with SQL.' });
    expect(one.score).toBeLessThanOrEqual(45);
    expect(one.reasons.find((r) => r.label === 'Skills')?.detail).toBe(
      'You have SQL, mentioned in this notice.',
    );
    // Several shared skills are real evidence, whatever the title says.
    expect(role('Business Analyst').score).toBeGreaterThan(45);
  });
  it('does not call a role on-site when the notice does not say', () => {
    const unsaid = role('Data Analyst', {
      remote: 'unknown',
      country: 'Uganda',
      location: 'Kampala, Uganda',
    });
    expect(unsaid.reasons.map((r) => r.label)).not.toContain('Work mode');
    expect(unsaid.score).toBeGreaterThan(60);
  });
});

describe('Check a notice: small readings that looked careless', () => {
  it.each([
    [
      'Applications close on 15 January 2027 at 5pm EAT. Applications received later are ignored.',
      'close on 15 January 2027 at 5pm EAT.',
    ],
    ['Closing date. January 15, 2027 5pm GMT', 'Closing date. January 15, 2027 5pm GMT'],
    ['The deadline is 15 January 2027.', 'deadline is 15 January 2027'],
  ])('quotes whole words: %s', (text, want) => expect(findDeadline(text, 'Kenya')!.text).toBe(want));
  it.each([
    ['A hybrid role with some remote days.', 'hybrid'],
    ['This is not a remote position.', 'unknown'],
    ['Fully remote within Africa.', 'remote'],
  ])('%s → %s', (text, want) => expect(readBasic(`Data Analyst\n${text}`, {}).remote).toBe(want));
});

describe('tenders: the place counts as much as the work', () => {
  const builder = businessProfileSchema.parse({
    registered_name: 'Test Works',
    is_registered: true,
    registration_country: 'Uganda',
    operating_locations: ['Uganda', 'Rwanda'],
    preferred_geographies: ['East Africa'],
    service_lines: ['Building construction', 'Road works'],
    industries: ['Construction'],
    procurement_categories: ['works'],
  });
  const works = (country: string, title = 'Building construction and road works') =>
    run('business', builder, opp({ category: 'tender', title, country }));
  it('a perfect job in another part of the world ranks below a fair one at home', () => {
    const away = works('Georgia');
    expect(away.score).toBeLessThanOrEqual(50);
    expect(away.eligibility).not.toBe('not_eligible');
    expect(away.reasons.map((r) => r.detail)).toContain('Georgia is outside the places in your profile.');
    expect(works('Uganda', 'Construction of a mechanisation centre').score!).toBeGreaterThan(away.score!);
  });
  it.each([
    [['Uganda'], 'Uganda', 'yes'],
    [['East Africa'], 'Kenya', 'yes'],
    [['Worldwide'], 'Georgia', 'yes'],
    [['Uganda'], 'Eastern and Southern Africa', 'yes'],
    [['Uganda'], 'Western and Central Africa', 'no'],
    [['Uganda'], 'Caribbean', 'no'],
    [['Brazil'], 'Latin America and the Caribbean', 'yes'],
    [['Uganda'], 'Gambia, The', 'no'],
    [['Uganda'], 'Congo, Democratic Republic of', 'no'],
    [['Uganda'], 'Somewhere unknown', null],
    [['Kampala'], 'Uganda', null],
  ])('%j and %s → %s', (mine, place, want) => expect(placeRelation(mine as string[], place)).toBe(want));
});
