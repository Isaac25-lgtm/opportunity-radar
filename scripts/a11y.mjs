/**
 * Accessibility check of a deployed site (WCAG 2.2 A and AA) with axe-core and the Chrome on this computer.
 *
 *   node scripts/a11y.mjs https://<preview or production address> [part/parts]
 *
 * Checks the public pages, then signs up a throwaway account, checks the member pages and deletes the account.
 * For each page, at computer and phone width: axe rules, sideways scrolling at 320 px (400% zoom), and
 * whether every stop of the Tab key has a visible focus ring. Exits with 1 when anything is found.
 * "1/3", "2/3" and "3/3" together check everything, and can run side by side.
 */
/* global document, window, getComputedStyle, innerWidth, innerHeight */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from '@playwright/test';

const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!/^https:\/\//.test(base)) throw new Error('Give the https address of the site to check.');
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const PUBLIC =
  '/ /cv-builder /templates /how-it-works /pricing /help /contact /privacy /terms /accessibility /sources /opportunities /signin /signup /forgot-password /no-such-page';
const MEMBER =
  '/app /app/onboarding /app/profiles /app/profiles/career /app/profiles/academic /app/profiles/business /app/opportunities /app/saved /app/tracker /app/check /app/cvs /app/cvs/import /app/documents /app/notifications /app/settings /app/billing';

const [part, parts] = (process.argv[3] ?? '1/1').split('/').map(Number);
if (!(part >= 1 && part <= parts)) throw new Error('Give the part as 1/3, 2/3 or 3/3.');
let turn = 0;
const mine = () => turn++ % parts === part - 1;

let problems = 0;
const seen = new Set();
const report = (page, what, detail) => {
  problems++;
  const key = `${what}|${detail}`;
  if (seen.has(key)) return; // the same part (header, footer) on another page
  seen.add(key);
  console.log(`${page}\n  ${what}\n    ${detail}`);
};

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ bypassCSP: true, viewport: { width: 1280, height: 800 } });
let page = await context.newPage();
let loads = 0;
const api = (path, body, method = body ? 'POST' : 'GET') =>
  page.evaluate(
    async ([p, b, m]) => {
      const r = await fetch(`/api${p}`, {
        method: m,
        headers: { 'content-type': 'application/json', 'x-or-csrf': '1' },
        body: b ? JSON.stringify(b) : undefined,
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [path, body, method],
  );

async function runAxe(name) {
  await page.evaluate(axe);
  const found = await page.evaluate(() =>
    window.axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
    }),
  );
  for (const v of found.violations)
    for (const n of v.nodes)
      report(
        name,
        `${v.id} (${v.impact})`,
        `${n.html.slice(0, 170)}\n    ${(n.any[0] ?? n.all[0] ?? n.none[0])?.message.slice(0, 230) ?? ''}`,
      );
}

/** Tab through the page: every stop needs a visible ring and must not be hidden under something. */
async function tabThrough(name) {
  await page.evaluate(() => {
    document.activeElement?.blur?.();
    window.scrollTo(0, 0);
  });
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const again = el.dataset.tabbed;
      el.dataset.tabbed = '1';
      const ring = (e) => {
        const s = getComputedStyle(e);
        return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || /3px|2px/.test(s.boxShadow);
      };
      const r = el.getBoundingClientRect();
      return {
        again,
        html: el.outerHTML.slice(0, 150),
        ring: ring(el) || !!el.closest('.input, input, textarea'),
        seen: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight,
      };
    });
    if (!at || at.again) break;
    if (!at.ring) report(name, 'focus ring missing', at.html);
    if (!at.seen) report(name, 'focus goes to something out of sight', at.html);
  }
}

/** Load a page. A dropped connection is tried again; a page that never appears is reported, not skipped. */
async function load(path) {
  // A fresh tab now and then keeps the memory use of the browser down.
  if (++loads % 6 === 0) {
    const size = page.viewportSize();
    await page.close();
    page = await context.newPage();
    await page.setViewportSize(size);
  }
  for (let tries = 0; tries < 4; tries++) {
    await page.goto(base + path, { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(700);
    if (await page.locator('h1').count()) return true;
  }
  report(path, 'page did not load', '');
  return false;
}

async function check(path) {
  if (!mine()) return;
  await page.setViewportSize({ width: 1280, height: 800 });
  if (!(await load(path))) return;
  await runAxe(path);
  await tabThrough(path);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(400);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 1) report(path, 'scrolls sideways at 320 px', `${wide} px too wide`);
  await runAxe(`${path} (phone)`);
}

/**
 * Open something on the page (a dialog, a menu) and check it: axe, focus inside, Escape closes it, and the focus
 * returns to the button. `find` is a CSS or text locator; the first visible match is pressed with the keyboard.
 */
async function open(path, find, { width = 1280, dialog = true } = {}) {
  if (!mine()) return;
  const name = `${path} > ${find}`;
  await page.setViewportSize({ width, height: 800 });
  if (!(await load(path))) return;
  await page.waitForTimeout(500);
  const button = page.locator(find).locator('visible=true').first();
  if (!(await button.count())) return report(name, 'button not found', '');
  await button.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  await runAxe(name);
  if (!dialog) return page.keyboard.press('Escape');
  const inside = () =>
    page.evaluate(
      () => !!document.activeElement?.closest('[role=dialog]') && !!document.querySelector('[role=dialog]'),
    );
  if (!(await inside())) report(name, 'focus did not move into the dialog', '');
  for (let i = 0; i < 40; i++) await page.keyboard.press('Tab');
  if (!(await inside())) report(name, 'Tab leaves the dialog', '');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.locator('[role=dialog]').count()) report(name, 'Escape does not close it', '');
  else if (!(await button.evaluate((b) => b === document.activeElement)))
    report(name, 'focus does not return to the button', '');
}

/** A page change inside the site has to be announced, and the focus has to follow. */
async function pageChange() {
  if (!mine()) return;
  await page.setViewportSize({ width: 1280, height: 800 });
  if (!(await load('/'))) return;
  await page.keyboard.press('Tab');
  const skip = await page.evaluate(() => document.activeElement?.textContent);
  if (skip !== 'Skip to content') report('/', 'first Tab stop is not "Skip to content"', String(skip));
  await page.keyboard.press('Enter');
  if ((await page.evaluate(() => document.activeElement?.id)) !== 'main')
    report('/', '"Skip to content" does not move the focus', '');
  await page.locator('header a[href="/pricing"]').first().press('Enter');
  await page.waitForURL('**/pricing');
  await page.locator('h1:has-text("plans")').waitFor();
  await page.waitForTimeout(400);
  const now = await page.evaluate(() => ({
    focus: document.activeElement?.id,
    said: [...document.querySelectorAll('[role=status]')].map((e) => e.textContent).join('|'),
  }));
  if (now.focus !== 'main') report('/ to /pricing', 'focus did not follow', now.focus ?? '');
  if (!now.said.includes('Pricing')) report('/ to /pricing', 'page change not announced', now.said);
}

const FIXTURE = {
  headline: 'Data Analyst',
  country: 'Uganda',
  nationality: 'Uganda',
  highest_education: 'bachelor',
  skills: ['Python', 'SQL', 'Excel'],
  target_titles: ['Data Analyst'],
  work_modes: ['remote'],
  preferred_countries: ['Worldwide'],
};

let password;
try {
  await pageChange();
  for (const p of PUBLIC.split(' ')) await check(p);
  await load('/opportunities');
  const first = await page.evaluate(
    () => document.querySelector('main a[href^="/opportunities/"]')?.pathname ?? null,
  );
  if (first) await check(first);

  const pw = `Aa1${randomBytes(12).toString('hex')}`;
  const made = await api('/auth/signup', {
    name: 'Access Check',
    email: `smoke-a11y-${Date.now()}@example.com`,
    password: pw,
    accept_terms: true,
    timezone: 'Africa/Kampala',
  });
  if (made.status !== 201) {
    problems++;
    console.log(`Member pages NOT checked: sign-up answered ${made.status}.`);
  } else {
    password = pw;
    await api('/profiles/career', { data: FIXTURE }, 'PUT');
    const cv = await api('/cvs', { title: 'Access check CV', from: 'profile' });
    const feed = (await api('/opportunities?view=career')).body?.items ?? [];
    await api('/applications', {
      kind: 'application',
      title: 'Data Analyst, Example Ltd',
      status: 'interested',
    });
    if (feed[0]) await api(`/opportunities/${feed[0].id}/save`, {});
    const id = cv.body?.cv?.id ?? cv.body?.id;
    for (const p of MEMBER.split(' ')) await check(p);
    if (id) await check(`/app/cvs/${id}/edit`);
    if (feed[0]) await check(`/app/opportunities/${feed[0].id}`);
    await open('/app/cvs', 'button:has-text("New CV"), button:has-text("Create")');
    await open('/app/cvs', 'button[aria-label^="Actions for"]', { dialog: false });
    await open('/app/tracker', '[aria-label="Applications by stage"] button');
    await open('/app/opportunities', 'button[aria-label="Filters"]', { width: 390 });
    await open('/app', 'button:has-text("Account menu")', { dialog: false });
    await open('/app', 'button[aria-label="Menu"]', { width: 390, dialog: false });
    await open('/app', 'button[aria-haspopup="dialog"]', { dialog: false });
    if (id) {
      await open(`/app/cvs/${id}/edit`, 'button:has-text("Select template")');
      await open(`/app/cvs/${id}/edit`, 'button[aria-label="Version history"]');
      await open(`/app/cvs/${id}/edit`, 'button:has-text("Preview")', { width: 390 });
      await check(`/app/cvs/${id}/print`);
    } else console.log(`CV editor NOT checked: ${cv.status} ${JSON.stringify(cv.body).slice(0, 200)}`);
  }
} finally {
  if (password) {
    // In a new tab: the old one may be what failed.
    page = await context.newPage();
    let gone;
    for (let tries = 0; tries < 5 && gone?.status !== 200; tries++)
      if (await load('/privacy')) gone = await api('/auth/delete-account', { password }).catch(() => null);
    console.log(`Throwaway account deleted: ${gone?.status === 200 ? 'yes' : 'NO, delete it by hand'}`);
  }
  await browser.close();
}
console.log(`Part ${part} of ${parts}, out of ${turn} checks`);
console.log(problems ? `${problems} problems (${seen.size} different)` : 'No problems found');
process.exit(problems ? 1 : 0);
