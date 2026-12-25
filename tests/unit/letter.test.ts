import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { cvDataSchema } from '../../shared/cv';
import { composeLetter, letterBlocks, letterDraftSchema, letterName } from '../../shared/letter';
import { SAMPLE_CV } from '../../src/cv/sample';
import { LetterDocument, PlainPageStyle } from '../../src/cv/plain';
import { letterToDocx, plainCvToDocx } from '../../src/cv/plainDocx';
import { CvDocument } from '../../src/cv/templates';
import { factsForLetter, keepProven, writeLetter } from '../../worker/domain/letter';
import { draftCoverLetter, letterAround } from '../../worker/domain/tailor';

const cv = cvDataSchema.parse({
  ...SAMPLE_CV,
  references: 'Dr Referee Person, referee@example.org, +44 20 7946 0999',
  summary: 'Analyst with 6 years of work. Reach me on +44 20 7946 0000 or me@example.com. Studied 2015-2021.',
});
const body = composeLetter({
  name: 'Ana Lima',
  contact: ['Lisbon, Portugal', 'ana@example.com'],
  date: '19 December 2026',
  recipient: 'Prof. Jo Marsh',
  organization: 'Example University',
  place: 'Department of Statistics',
  subject: 'PhD in statistics',
  salutation: 'Dear Prof. Jo Marsh,',
  paragraphs: ['First paragraph.', '- one\n- two', 'Last paragraph.'],
});

describe('letters: layout', () => {
  it('reads back the parts of a formal letter', () => {
    expect(letterBlocks(body).map((b) => `${b.kind}:${b.text}`)).toEqual([
      'name:Ana Lima',
      'line:Lisbon, Portugal | ana@example.com',
      'line:19 December 2026',
      'strong:Prof. Jo Marsh',
      'line:Example University',
      'line:Department of Statistics',
      'strong:Re: PhD in statistics',
      'para:Dear Prof. Jo Marsh,',
      'para:First paragraph.',
      'item:one',
      'item:two',
      'para:Last paragraph.',
      'para:Yours sincerely,',
      'strong:Ana Lima',
    ]);
    expect(letterName(body)).toBe('Ana Lima');
  });
  it('older letters without a heading are plain paragraphs', () => {
    const old = letterBlocks('Dear Acme team,\n\nI am applying.\n\nYours sincerely,\nSam\nsam@example.com');
    expect(old.map((b) => b.kind)).toEqual(['para', 'para', 'para', 'strong', 'line']);
    expect(letterBlocks('')).toEqual([]);
  });
  it('needs a listing or a role', () => {
    expect(letterDraftSchema.safeParse({ cv_id: 'c' }).success).toBe(false);
    expect(letterDraftSchema.parse({ cv_id: 'c', role: 'Nurse' }).use_ai).toBe(false);
  });
});

describe('plain documents have no colour', () => {
  const colours = (html: string) =>
    [...html.matchAll(/#[0-9a-f]{3,8}\b/gi)].map((m) => m[0].slice(1).toLowerCase());
  const grey = (h: string) =>
    h.length === 3
      ? h[0] === h[1] && h[1] === h[2]
      : h.slice(0, 2) === h.slice(2, 4) && h.slice(2, 4) === h.slice(4, 6);
  it.each([
    ['CV', createElement(CvDocument, { data: { ...SAMPLE_CV, accent: '#8b1e3f' }, template: 'plain' })],
    ['letter', createElement(LetterDocument, { body })],
  ])('%s', (_n, el) => {
    const html = renderToStaticMarkup(el);
    expect(colours(html).length).toBeGreaterThan(0);
    expect(colours(html).every(grey)).toBe(true);
    expect(html).not.toMatch(/background|rgb/);
  });
  it('shows every visible section of the CV', () => {
    const html = renderToStaticMarkup(createElement(CvDocument, { data: cv, template: 'plain' }));
    for (const s of ['Profile', 'Employment history', 'Education', 'Skills', 'References', 'Referee Person'])
      expect(html).toContain(s);
  });
  it('a name cannot break out of the page footer rule', () => {
    const html = renderToStaticMarkup(
      createElement(PlainPageStyle, { name: '"; } body { display:none } </style><script>', label: 'CV' }),
    );
    expect(html).not.toMatch(/display:none|<script|"; }/);
    expect(renderToStaticMarkup(createElement(PlainPageStyle, { name: 'Zoë Ōta', label: 'CV' }))).toContain(
      'Zoë Ōta | CV | Page',
    );
  });
  it('Word files are created', async () => {
    expect((await plainCvToDocx(cv)).size).toBeGreaterThan(5000);
    expect((await letterToDocx('T', 'Cover letter', body)).size).toBeGreaterThan(4000);
  });
});

describe('letters: only the person’s own facts', () => {
  const opp = {
    title: 'Data Analyst',
    organization: 'Example Trust',
    description: 'SQL needed',
    requirements: {},
  };
  it('the built-in draft is a complete formal letter', () => {
    const l = draftCoverLetter(cv, opp, { recipient: 'Dr Maria Santos', date: '24 December 2026' });
    expect(l).toContain(
      '\n24 December 2026\n\nDr Maria Santos\nExample Trust\n\nRe: Data Analyst\n\nDear Dr Maria Santos,',
    );
    expect(l).toContain('the Data Analyst position at Example Trust');
    expect(l.trimEnd().endsWith(`Yours sincerely,\n${cv.personal.fullName}`)).toBe(true);
    const study = draftCoverLetter(
      cv,
      { ...opp, title: 'MSc Statistics', organization: '' },
      { kind: 'motivation' },
    );
    expect(study).toContain('Dear Selection Committee,');
    expect(study).toContain('the MSc Statistics programme.');
  });
  it('sends no name, contact details or referees', () => {
    const facts = factsForLetter(cv);
    expect(facts).not.toMatch(/Sophia|example\.(com|org)|7946|linkedin|Referee|London, United Kingdom/);
    expect(facts).toContain('Global Logistics Group');
    expect(facts).toContain('Studied 2015-2021');
    expect(facts).toContain('2021-01');
  });
  it('removes contact details written inside the text, and leaves ordinary words alone', () => {
    const text =
      'Find me at www.sophia-writes.com or sophia.dev/work. Home: 12 Oak Street, Leeds. Post: P.O. Box 7062. MARTIN SOPHIA led it; Sophia Martin wrote it. ' +
      'Used ASP.NET, Node.js and Vue.js on 20 Rural Road projects in 2019. M.Ed in 2010 with the team.We grew.';
    const own = { ...cv, personal: { ...cv.personal, fullName: 'Sophia Martin' }, summary: text };
    const facts = factsForLetter({
      ...own,
      experience: [{ ...cv.experience[0], employer: 'Booking.com' }],
    });
    expect(facts).not.toMatch(/sophia|martin|oak street|7062/i);
    for (const kept of [
      'ASP.NET, Node.js and Vue.js',
      '20 Rural Road projects in 2019',
      'Booking.com',
      'Leeds',
    ])
      expect(facts).toContain(kept);
  });
  it('drops sentences with figures that are in neither the CV nor the notice', () => {
    expect(
      keepProven(
        ['I have 6 years of experience. I led 45 people. I write SQL.', 'I saved $9m.'],
        'Analyst with 6 years. 1,365 patients',
      ),
    ).toEqual(['I have 6 years of experience. I write SQL.']);
    expect(keepProven(['A study of 1365 patients.'], '1,365 patients')).toHaveLength(1);
  });
  it('builds the letter from the AI paragraphs, and falls back when the answer is poor', async () => {
    const DB = {
      prepare: () => ({ bind: () => ({ first: async () => ({ calls: 1 }), run: async () => ({}) }) }),
    };
    const env = { DEEPSEEK_API_KEY: 'k', DB } as any;
    let sent = '';
    const answer = (content: string, status = 200) =>
      (async (_u: any, init: any) => {
        sent = String(init.body);
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
      }) as typeof fetch;
    const to = { role: 'Data Analyst', organization: 'Example Trust', notice: '', kind: 'cover' as const };
    const good = await writeLetter(
      env,
      cv,
      to,
      answer('{"paragraphs":["I am applying.","I have 6 years of work."]}'),
    );
    expect(good).toHaveLength(2);
    expect(sent).not.toMatch(/Sophia|7946/);
    expect(letterAround(cv, opp, {}, good!)).toContain('Dear Hiring Manager,\n\nI am applying.');
    expect(await writeLetter(env, cv, to, answer('sorry'))).toBeNull();
    expect(await writeLetter(env, cv, to, answer('{}', 500))).toBeNull();
    expect(await writeLetter({ DB } as any, cv, to)).toBeNull();
  });
});
