/** Checking a notice the person already has, and the limits that keep AI spending under control. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Client, createEnv, endTrial, signup, type TestEnv } from './helpers';
import { findDeadline, guessCategory, mergeChecked, readBasic } from '../../worker/domain/notice';
import { helpAnswer } from '../../worker/domain/assistant';

const PHD = `Fully funded PhD in Infectious Disease Modelling, University of Example
The studentship covers full international tuition fees and a stipend of £19,237 per year for four years.
Applicants must hold a completed master's degree in statistics, epidemiology or a related field.
Open to applicants of all nationalities. A driving licence is not required.
The closing date for applications is 31 January 2027 at 17:00 GMT.`;
const TENDER = `INVITATION TO TENDER. Bidders are invited to tender for software development services in Kenya.
Bidders must provide evidence of at least two (2) similar contracts. A tax clearance certificate is not required.
Bids must be submitted no later than 15 February 2027, 11:00 am. Bid security is required from all bidders.`;

let env: TestEnv;
const inDays = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
async function pro(email: string) {
  const c = await signup(env, email);
  const id = (await c.get('/api/auth/me')).json.user.id;
  await env.DB.prepare(
    "INSERT INTO subscriptions (id, user_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?, ?, 'plan_pro', 'active', ?, ?, ?, ?)",
  )
    .bind(`sub_${id}`, id, inDays(-1), inDays(29), inDays(-1), inDays(-1))
    .run();
  await c.put('/api/profiles/academic', {
    data: {
      nationality: 'Uganda',
      current_level: 'bachelor',
      expected_level: 'master',
      expected_date: '2027-03',
      field_of_study: 'Epidemiology',
      target_levels: ['phd'],
      funding_need: 'full',
    },
  });
  return [c, id] as const;
}
const used = async (id: string) =>
  (
    await env.DB.prepare("SELECT count FROM usage_counters WHERE user_id = ? AND metric = 'ai_request'")
      .bind(id)
      .first<any>()
  )?.count ?? 0;
const spend = async () =>
  (await env.DB.prepare('SELECT COALESCE(SUM(micro_usd), 0) n FROM ai_spend').first<any>()).n;

function stub(respond: (body: any) => Response) {
  const seen: any[] = [];
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: any, init?: RequestInit) => {
    if (!String(input).startsWith('https://api.deepseek.com')) return real(input, init);
    seen.push(JSON.parse(String(init?.body)));
    return respond(seen.at(-1));
  });
  return seen;
}
const answer = (o: unknown) =>
  Response.json({
    choices: [{ message: { content: JSON.stringify(o) } }],
    usage: { prompt_tokens: 1000, completion_tokens: 200 },
  });

beforeAll(async () => {
  env = await createEnv({ DEEPSEEK_API_KEY: 'test-key' });
});
afterAll(async () => env.__dispose());
afterEach(async () => {
  vi.unstubAllGlobals();
  await env.DB.prepare('DELETE FROM ai_spend').run();
});

describe('built-in reading', () => {
  it('recognises the kind of notice', () => {
    expect(guessCategory(PHD)).toBe('scholarship');
    expect(guessCategory(TENDER)).toBe('tender');
    expect(guessCategory('Vacancy: Accountant. Reporting to the CFO. Salary negotiable.')).toBe('job');
  });
  it('reads closing times with their zone, and refuses to guess ambiguous dates', () => {
    expect(findDeadline(PHD, null)!.iso).toBe('2027-01-31T17:00:00.000Z');
    expect(findDeadline(TENDER, 'Kenya')!.iso).toBe('2027-02-15T08:00:00.000Z');
    expect(findDeadline('Deadline: 03/04/2027', null)).toBeNull();
    expect(findDeadline('Deadline: 25/04/2027', null)!.iso.slice(0, 10)).toBe('2027-04-25');
    expect(findDeadline('We were founded on 1 May 2020.', null)).toBeNull();
  });
  it('separates what is needed from what is offered or waived', () => {
    const n = readBasic(PHD, {});
    expect(n.requirements).toMatchObject({
      degree_levels: ['phd'],
      education_level: 'master',
      funding: 'full',
      eligible_countries: [],
    });
    const t = readBasic(TENDER, {});
    expect(t.requirements).toMatchObject({
      applicant_type: 'business',
      min_past_contracts: 2,
      tax_clearance_required: null,
    });
  });
});

describe('AI reading is checked against the notice', () => {
  const fact = (value: unknown, quote: string) => ({ value, quote });
  it('keeps facts with a real quote and drops invented ones', () => {
    const n = mergeChecked(
      readBasic(PHD, {}),
      {
        organization: fact('University of Example', 'University of Example'),
        nationalities_required: fact(['Germany'], 'Open only to German citizens'),
        min_experience_years: fact(5, 'stipend of £19,237 per year'),
        funding_details: ['a stipend of £19,237 per year', 'free housing for everyone'],
      } as any,
      PHD,
      {},
    );
    expect(n.organization).toBe('University of Example');
    expect(n.requirements.eligible_countries).toEqual([]);
    expect(n.requirements.min_experience_years).toBeNull();
    expect(n.funding).toEqual(['a stipend of £19,237 per year']);
    expect(n.evidence.map((e) => e.fact)).toEqual(['Organisation']);
  });
});

describe('POST /api/check', () => {
  it('needs an account and enough text', async () => {
    expect((await new Client(env).post('/api/check', { text: PHD })).status).toBe(401);
    const [c] = await pro('check-short@example.test');
    expect((await c.post('/api/check', { text: 'Too short' })).status).toBe(400);
  });

  it('answers with eligibility, the open question and the deadline, and stores nothing', async () => {
    const seen = stub(() =>
      answer({ organization: { value: 'University of Example', quote: 'University of Example' } }),
    );
    const [c, id] = await pro('check-phd@example.test');
    const before = (await env.DB.prepare('SELECT COUNT(*) n FROM opportunities').first<any>()).n;
    const r = await c.post('/api/check', { text: PHD });
    expect(r.status).toBe(200);
    expect(r.json.notice).toMatchObject({
      method: 'ai',
      category: 'scholarship',
      organization: 'University of Example',
    });
    const m = r.json.matches[0];
    expect(m.eligibility).toBe('potential');
    expect(m.missing.join(' ')).toContain('2027-03');
    expect((await env.DB.prepare('SELECT COUNT(*) n FROM opportunities').first<any>()).n).toBe(before);
    expect(await used(id)).toBe(1);
    // Only the notice is sent: nothing about the person.
    const sent = JSON.stringify(seen[0]);
    expect(sent).not.toContain('check-phd@example.test');
    expect(sent).not.toContain('Uganda');
    expect(await spend()).toBe(Math.ceil(1000 * 0.3 + 200 * 1.2));
  });

  it('still works, and costs no allowance, when the AI fails', async () => {
    stub(() => new Response('down', { status: 503 }));
    const [c, id] = await pro('check-down@example.test');
    const r = await c.post('/api/check', { text: PHD });
    expect(r.json.notice.method).toBe('basic');
    expect(r.json.notice.requirements.education_level).toBe('master');
    expect(await used(id)).toBe(0);
    expect(await spend()).toBe(0);
  });

  it('uses the built-in reader on a plan without AI, and names the plan that adds a segment', async () => {
    const seen = stub(() => answer({}));
    const c = await signup(env, 'check-free@example.test');
    await endTrial(env, c, 'small');
    const r = await c.post('/api/check', { text: PHD });
    expect(seen).toHaveLength(0);
    expect(r.json.notice.method).toBe('basic');
    expect(r.json.matches[0]).toMatchObject({ gated: 'plan_segment', upgrade_plan: 'Jobs & Scholarships' });
  });
});

describe('the monthly AI budget', () => {
  const setBudget = (usd: number) =>
    env.DB.prepare(
      "INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES ('ai.monthly_budget_usd', ?, '')",
    )
      .bind(String(usd))
      .run();
  it('stops calls at the ceiling: the chat answers from the help centre, checks use the built-in reader', async () => {
    await setBudget(0);
    const seen = stub(() => answer({}));
    const chat = await new Client(env).post('/api/assistant/chat', {
      messages: [{ role: 'user', content: 'How do I download my CV?' }],
    });
    expect(chat.status).toBe(200);
    expect(chat.json).toContain('Download PDF');
    const [c, id] = await pro('budget@example.test');
    expect((await c.post('/api/check', { text: PHD })).json.notice.method).toBe('basic');
    expect(await used(id)).toBe(0);
    expect(seen).toHaveLength(0);
    await setBudget(5);
  });
  it('records what a chat really cost', async () => {
    stub(
      () =>
        new Response(
          'data: {"choices":[{"delta":{"content":"Hi"}}],"usage":{"prompt_tokens":2000,"completion_tokens":100}}\n\ndata: [DONE]\n\n',
        ),
    );
    const r = await new Client(env).post('/api/assistant/chat', {
      messages: [{ role: 'user', content: 'Hello' }],
    });
    expect(r.json).toBe('Hi');
    await new Promise((x) => setTimeout(x, 20));
    expect(await spend()).toBe(720);
  });
  it('gives an honest short answer when the help centre has none', () => {
    expect(helpAnswer('zzz qqq')).toContain('Help centre');
  });
});

describe('writing letters', () => {
  it('for a role found elsewhere: simple draft by default, AI only when asked, allowance returned on failure', async () => {
    const [c, id] = await pro('letters@example.test');
    const cv = (await c.post('/api/cvs', { title: 'Main', template: 'plain', from: 'blank' })).json.id;
    const seen = stub(() => answer({ paragraphs: ['I am applying for this role.', 'My work fits it.'] }));
    const ask = {
      cv_id: cv,
      role: 'Data Analyst',
      organization: 'Example Trust',
      recipient: 'Dr Maria Santos',
    };

    const basic = await c.post('/api/cover-letters/draft', ask);
    expect([basic.status, basic.json.method, seen.length, await used(id)]).toEqual([201, 'basic', 0, 0]);
    expect(basic.json.body).toContain('Re: Data Analyst\n\nDear Dr Maria Santos,');

    const ai = await c.post('/api/cover-letters/draft', { ...ask, use_ai: true, kind: 'motivation' });
    expect([ai.json.method, seen.length, await used(id)]).toEqual(['ai', 1, 1]);
    expect(ai.json.body).toContain('I am applying for this role.\n\nMy work fits it.\n\nYours sincerely,');
    expect(JSON.stringify(seen[0])).not.toContain('letters@example.test');
    expect(await spend()).toBeGreaterThan(0);

    vi.unstubAllGlobals();
    stub(() => new Response('down', { status: 500 }));
    const down = await c.post('/api/cover-letters/draft', { ...ask, use_ai: true });
    expect([down.status, down.json.method, await used(id)]).toEqual([201, 'basic', 1]);

    const { letters } = (await c.get('/api/cover-letters')).json;
    expect(letters.map((l: any) => l.title).sort()).toEqual([
      'Cover letter — Data Analyst',
      'Cover letter — Data Analyst',
      'Motivation letter — Data Analyst',
    ]);
    expect((await c.post('/api/cover-letters/draft', { cv_id: cv })).status).toBe(400);
    const other = await signup(env, 'letters-free@example.test');
    await endTrial(env, other, 'small');
    expect((await other.post('/api/cover-letters/draft', ask)).status).toBe(402);
  });
});
