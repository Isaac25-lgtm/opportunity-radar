/**
 * Nobody misses out as the site grows: ranking looks at every listing, alerts and digests reach every member,
 * and changes after publication (approvals, extensions, new restrictions) are acted on.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../../worker/lib/util';
import {
  processDigests,
  processMatchAlerts,
  processReminders,
  queueNoticeEmails,
  sendDeliveries,
} from '../../worker/domain/alerts';
import { upsertItems } from '../../worker/domain/ingestion/pipeline';
import { rereadStored } from '../../worker/domain/ingestion/reread';
import { mapRemotive } from '../../worker/domain/ingestion/connectors/jobs';
import { localToUtc } from '../../worker/domain/ingestion/normalize';
import { Client, createEnv, endTrial, signup, type TestEnv } from './helpers';

let env: TestEnv;
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const analyst = {
  headline: 'Data Analyst',
  country: 'Uganda',
  nationality: 'Ugandan',
  target_titles: ['Data Analyst'],
  skills: ['SQL', 'Python', 'Power BI', 'Excel', 'Statistics'],
  preferred_countries: ['Uganda'],
  highest_education: 'bachelor',
};

async function addOpp(o: Record<string, any> = {}) {
  const id = o.id ?? newId('opp');
  const ts = o.first_seen_at ?? inHours(0);
  const row: Record<string, any> = {
    id,
    canonical_key: id,
    category: 'job',
    title: 'Data Analyst',
    organization: 'Org',
    description: 'SQL, Python and Excel',
    country: 'Uganda',
    location: 'Kampala',
    remote: 'onsite',
    source_id: 'src_curated_jobs',
    source_url: `https://example.org/${id}`,
    status: 'open',
    requirements: JSON.stringify({ skills: ['SQL', 'Python', 'Excel'] }),
    requirements_source: 'admin',
    published_at: ts,
    first_seen_at: ts,
    last_seen_at: ts,
    last_checked_at: ts,
    created_at: ts,
    updated_at: ts,
    ...o,
  };
  const k = Object.keys(row);
  await env.DB.prepare(`INSERT INTO opportunities (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`)
    .bind(...k.map((x) => row[x]))
    .run();
  return id as string;
}
const cursorNow = () =>
  env.DB.prepare(
    "INSERT OR REPLACE INTO system_config (key, value, updated_at) VALUES ('alerts.cursor', ?, ?)",
  )
    .bind(JSON.stringify(inHours(-0.001)), inHours(0))
    .run();
const notes = async (user: string, kind: string) =>
  (
    await env.DB.prepare('SELECT * FROM notifications WHERE user_id = ? AND kind = ? ORDER BY created_at')
      .bind(user, kind)
      .all<any>()
  ).results;
async function member(email: string, profile: any = analyst): Promise<[Client, string]> {
  const c = await signup(env, email);
  if (profile) expect((await c.put('/api/profiles/career', { data: profile })).status).toBeLessThan(300);
  return [c, (await c.get('/api/auth/me')).json.user.id];
}

beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => env.__dispose());
beforeEach(async () => {
  await env.DB.prepare('DELETE FROM opportunities').run();
});

describe('ranking', () => {
  it('finds the right job behind 400 newer unrelated ones, in the feed and on the dashboard', async () => {
    const [c] = await member('flood@example.test');
    const right = await addOpp({ published_at: inHours(-100) });
    for (let i = 0; i < 400; i++)
      await addOpp({
        title: 'Truck Driver',
        description: 'Driving trucks',
        requirements: '{"skills":["driving"]}',
      });
    const feed = (await c.get('/api/opportunities?view=career&min_score=60')).json;
    expect(feed.items.map((o: any) => o.id)).toContain(right);
    expect(feed.capped).toBe(false);
    expect((await c.get('/api/opportunities?view=career')).json.total).toBe(401);
    expect((await c.get('/api/dashboard')).json.top_matches[0].id).toBe(right);
  });

  it('says what blocks a listing, and can show only what the person can apply for', async () => {
    const [c] = await member('blocked@example.test');
    const us = await addOpp({
      remote: 'remote',
      country: null,
      location: 'Remote',
      requirements: '{"skills":["SQL"],"work_countries":["United States"]}',
    });
    const ok = await addOpp();
    const all = (await c.get('/api/opportunities?view=career')).json.items;
    expect(all.map((o: any) => o.id)).toEqual([ok, us]);
    expect(all[1].match.blocker).toContain('United States');
    const can = (await c.get('/api/opportunities?view=career&eligibility=can_apply')).json.items;
    expect(can.map((o: any) => o.id)).toEqual([ok]);
  });
});

describe('new-match alerts', () => {
  it('works through every member in pages, once each, and resumes after stopping', async () => {
    const [, first] = await member('page-a@example.test');
    const base = await env.DB.prepare('SELECT * FROM profiles WHERE user_id = ?').bind(first).first<any>();
    const total = 620;
    for (let i = 0; i < total; i++) {
      const uid = `usr_bulk${i}`;
      await env.DB.prepare(
        "INSERT INTO users (id, email, name, password_hash, role, status, timezone, created_at, updated_at) VALUES (?, ?, 'B', 'x', 'user', 'active', 'UTC', ?, ?)",
      )
        .bind(uid, `${uid}@example.test`, inHours(0), inHours(0))
        .run();
      await env.DB.prepare(
        "INSERT INTO profiles (id, user_id, type, title, data, completeness, created_at, updated_at) VALUES (?, ?, 'career', '', ?, 80, ?, ?)",
      )
        .bind(`pro_bulk${i}`, uid, base.data, inHours(0), inHours(0))
        .run();
    }
    await cursorNow();
    const id = await addOpp();
    let r: any;
    let rounds = 0;
    do {
      r = await processMatchAlerts(env, new Date(), 25, 250);
      rounds++;
    } while (r.opportunities && !r.finished);
    expect(rounds).toBeGreaterThan(2);
    const n = await env.DB.prepare(
      "SELECT COUNT(*) n, COUNT(DISTINCT user_id) u FROM notifications WHERE opportunity_id = ? AND user_id LIKE 'usr_bulk%'",
    )
      .bind(id)
      .first<any>();
    expect(n).toMatchObject({ n: total, u: total });
    expect((await processMatchAlerts(env)).opportunities).toBe(0);
    await env.DB.prepare("DELETE FROM users WHERE id LIKE 'usr_bulk%'").run();
  });

  it('never recommends something the person cannot apply for', async () => {
    const [, uid] = await member('exclusion@example.test');
    await cursorNow();
    await addOpp({
      requirements: '{"skills":["SQL","Python"],"work_countries":["United States"]}',
      remote: 'remote',
    });
    await addOpp({ meta: '{"opp_status":"forecasted"}' });
    await processMatchAlerts(env);
    expect(await notes(uid, 'new_match')).toHaveLength(0);
  });

  it('tells people when a listing is approved late', async () => {
    const [, uid] = await member('late@example.test');
    const admin = await signup(env, 'admin@example.test', 'Admin');
    const id = await addOpp({ moderation: 'pending', first_seen_at: inHours(-48) });
    await cursorNow();
    await processMatchAlerts(env);
    expect(await notes(uid, 'new_match')).toHaveLength(0);
    expect((await admin.post(`/api/admin/opportunities/${id}/moderate`, { action: 'approve' })).status).toBe(
      200,
    );
    await processMatchAlerts(env);
    await processMatchAlerts(env);
    expect(await notes(uid, 'new_match')).toHaveLength(1);
  });
});

describe('deadline reminders', () => {
  it('warns about something saved hours before it closes, after the first run of the day', async () => {
    const [c, uid] = await member('hurry@example.test');
    const two = await addOpp({ deadline_at: inHours(48) });
    await c.post(`/api/opportunities/${two}/save`);
    await processReminders(env);
    const six = await addOpp({ title: 'Closes tonight', deadline_at: inHours(6) });
    await c.post(`/api/opportunities/${six}/save`);
    await processReminders(env);
    await processReminders(env);
    const n = await notes(uid, 'deadline');
    expect(n.map((x: any) => x.opportunity_id).sort()).toEqual([two, six].sort());
    expect(n.find((x: any) => x.opportunity_id === six).title).toContain('Last day');
  });

  it('queues exactly one email per reminder, and skips people who switched email off', async () => {
    const [c, uid] = await member('mail@example.test');
    const id = await addOpp({ deadline_at: inHours(40) });
    await c.post(`/api/opportunities/${id}/save`);
    await processReminders(env);
    await queueNoticeEmails(env);
    await queueNoticeEmails(env);
    const q = async (u: string) =>
      (
        await env.DB.prepare('SELECT COUNT(*) n FROM notification_deliveries WHERE user_id = ?')
          .bind(u)
          .first<any>()
      ).n;
    expect(await q(uid)).toBe(1);
    const [d, off] = await member('nomail@example.test');
    await env.DB.prepare('UPDATE notification_prefs SET email_enabled = 0 WHERE user_id = ?').bind(off).run();
    await d.post(`/api/opportunities/${id}/save`);
    await processReminders(env);
    await queueNoticeEmails(env);
    expect(await notes(off, 'deadline')).toHaveLength(1);
    expect(await q(off)).toBe(0);
  });

  it('sends one reminder, not two, for something both saved and tracked', async () => {
    const [c, uid] = await member('both@example.test');
    const deadline = inHours(30);
    const id = await addOpp({ deadline_at: deadline });
    await c.post(`/api/opportunities/${id}/save`);
    await c.post('/api/applications', {
      kind: 'application',
      title: 'T',
      status: 'preparing',
      opportunity_id: id,
      deadline_at: deadline,
    });
    await processReminders(env);
    expect(await notes(uid, 'deadline')).toHaveLength(1);
  });

  it('does not email about something that closed while the email waited', async () => {
    const [c, uid] = await member('closed@example.test');
    const id = await addOpp({ deadline_at: inHours(5) });
    await c.post(`/api/opportunities/${id}/save`);
    await processReminders(env);
    await queueNoticeEmails(env);
    await sendDeliveries(env, new Date(Date.now() + 6 * 3600_000));
    const d = await env.DB.prepare('SELECT status, error FROM notification_deliveries WHERE user_id = ?')
      .bind(uid)
      .first<any>();
    expect(d).toMatchObject({ status: 'skipped', error: 'opportunity closed before sending' });
  });
});

describe('changes after publication', () => {
  const source: any = { id: 'src_remotive_t', slug: 'remotive-t' };
  const listing = (loc: string) =>
    mapRemotive(
      {
        id: 77,
        url: 'https://remotive.com/77',
        title: 'Data Analyst',
        company_name: 'Acme',
        description: 'SQL and Python',
        candidate_required_location: loc,
      },
      [],
    )!;
  const one = async () => env.DB.prepare('SELECT * FROM opportunities').first<any>();

  it('notices a worldwide role becoming US-only although its text is the same', async () => {
    source.id = (await env.DB.prepare("SELECT id FROM sources WHERE connector = 'remotive'").first<any>()).id;
    const [c] = await member('amended@example.test');
    await upsertItems(env, source, [listing('Worldwide')], null);
    const before = (await c.get('/api/opportunities?view=career')).json.items[0];
    expect(before.match.eligibility).toBe('potential');
    const r = await upsertItems(env, source, [listing('USA Only')], null);
    expect(r.updated).toBe(1);
    const after = (await c.get('/api/opportunities?view=career')).json.items[0];
    expect(after.location).toContain('USA Only');
    expect(after.match.eligibility).toBe('not_eligible');
    // Nothing changed: nothing to do.
    expect((await upsertItems(env, source, [listing('USA Only')], null)).updated).toBe(0);
  });

  it('tells savers and trackers about an extension, moves the tracked date, and keeps a personal one', async () => {
    const [c, uid] = await member('extended@example.test');
    const [d, uid2] = await member('personal@example.test');
    const from = inHours(24 * 5);
    const to = inHours(24 * 20);
    const own = inHours(24 * 2);
    const item = {
      ...listing('Worldwide'),
      external_id: '78',
      source_url: 'https://remotive.com/78',
      application_url: 'https://remotive.com/78',
    };
    await upsertItems(env, source, [{ ...item, deadline_at: from }], null);
    const id = (await one()).id;
    await c.post('/api/applications', {
      kind: 'application',
      title: 'T',
      status: 'preparing',
      opportunity_id: id,
      deadline_at: from,
    });
    await d.post('/api/applications', {
      kind: 'application',
      title: 'T',
      status: 'preparing',
      opportunity_id: id,
      deadline_at: own,
    });
    await upsertItems(env, source, [{ ...item, deadline_at: to }], null);
    const date = async (u: string) =>
      (await env.DB.prepare('SELECT deadline_at FROM applications WHERE user_id = ?').bind(u).first<any>())
        .deadline_at;
    expect(await date(uid)).toBe(to);
    expect(await date(uid2)).toBe(own);
    expect((await notes(uid, 'status_change'))[0].title).toContain('Deadline extended');
  });

  it('reads stored notices again when the reader improves', async () => {
    const id = await addOpp({
      description: 'Open only to US citizens.',
      requirements: '{"applicant_type":"individual"}',
      requirements_source: 'heuristic',
    });
    await env.DB.prepare("DELETE FROM system_config WHERE key = 'ingestion.reread'").run();
    expect(await rereadStored(env)).toMatchObject({ read: 1, changed: 1 });
    const req = JSON.parse((await one()).requirements);
    expect([req.eligible_countries, req.applicant_type]).toEqual([['United States'], 'individual']);
    expect((await one()).id).toBe(id);
    expect(await rereadStored(env)).toEqual({ skipped: true });
  });
});

describe('digests', () => {
  it('lists the best open matches at 7am in the person’s own time zone, once', async () => {
    const [, uid] = await member('digest@example.test');
    await env.DB.prepare(
      "INSERT INTO subscriptions (id, user_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES ('sub_digest', ?, 'plan_pro', 'active', ?, ?, ?, ?)",
    )
      .bind(uid, inHours(-24), inHours(24 * 29), inHours(-24), inHours(-24))
      .run();
    await env.DB.prepare("UPDATE notification_prefs SET frequency = 'daily' WHERE user_id = ?")
      .bind(uid)
      .run();
    await env.DB.prepare("UPDATE users SET timezone = 'America/New_York' WHERE id = ?").bind(uid).run();
    await cursorNow();
    const open = await addOpp({ title: 'Data Analyst A' });
    const shut = await addOpp({ title: 'Data Analyst B' });
    await processMatchAlerts(env);
    await env.DB.prepare("UPDATE opportunities SET status = 'closed' WHERE id = ?").bind(shut).run();
    const day = new Date();
    const at = (h: number) =>
      new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1, h));
    await processDigests(env, at(10)); // 5am or 6am in New York
    expect(await notes(uid, 'digest')).toHaveLength(0);
    await processDigests(env, at(14));
    await processDigests(env, at(15));
    const d = await notes(uid, 'digest');
    expect(d).toHaveLength(1);
    expect(d[0].body).toContain(open);
    expect(d[0].body).not.toContain(shut);
  });
});

describe('when a paid plan ends', () => {
  it('sends weekly digests to someone who had chosen instant alerts, instead of nothing', async () => {
    const [c, uid] = await member('lapsed@example.test');
    await endTrial(env, c, 'small');
    await env.DB.prepare("UPDATE notification_prefs SET frequency = 'instant' WHERE user_id = ?")
      .bind(uid)
      .run();
    await env.DB.prepare("UPDATE users SET timezone = 'UTC' WHERE id = ?").bind(uid).run();
    await cursorNow();
    await addOpp();
    await processMatchAlerts(env);
    const d = new Date();
    const monday = new Date(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7), 9),
    );
    await env.DB.prepare('UPDATE notifications SET created_at = ? WHERE user_id = ?')
      .bind(new Date(monday.getTime() - 3600_000).toISOString(), uid)
      .run();
    await processDigests(env, new Date(monday.getTime() - 86400_000)); // Sunday
    expect(await notes(uid, 'digest')).toHaveLength(0);
    await processDigests(env, monday);
    expect(await notes(uid, 'digest')).toHaveLength(1);
  });
});

describe('account edge cases', () => {
  it('answers two simultaneous sign-ups with the same email properly', async () => {
    const go = () =>
      new Client(env).post('/api/auth/signup', {
        name: 'Twin',
        email: 'twin@example.test',
        password: 'Password1234',
        accept_terms: true,
      });
    expect((await Promise.all([go(), go()])).map((r) => r.status).sort()).toEqual([201, 409]);
  });
  it('says plainly in production that reset emails are not available, for any address', async () => {
    const prod = { ...env, ENVIRONMENT: 'production' } as TestEnv;
    for (const email of ['twin@example.test', 'nobody@example.test']) {
      const r = await new Client(prod).post('/api/auth/forgot', { email });
      expect([r.status, r.json.error.code]).toEqual([503, 'email_unavailable']);
    }
  });
});

describe('closing times', () => {
  it('uses the time zone of the country in the notice, with daylight saving', () => {
    expect(localToUtc('2027-01-15', '17:00', 'South Africa')!.iso).toBe('2027-01-15T15:00:00.000Z');
    expect(localToUtc('2027-01-15', '17:00', 'Uganda')!.iso).toBe('2027-01-15T14:00:00.000Z');
    expect(localToUtc('2027-07-15', '17:00', 'Germany')!.iso).toBe('2027-07-15T15:00:00.000Z');
    expect(localToUtc('2027-01-15', '17:00', 'Germany')!.iso).toBe('2027-01-15T16:00:00.000Z');
  });
  it('says so when the time zone is not known', () => {
    const r = localToUtc('2027-01-15', '17:00', 'Brazil')!;
    expect(r.tz).toBeNull();
    expect(r.note).toContain('time zone is not stated');
  });
});
