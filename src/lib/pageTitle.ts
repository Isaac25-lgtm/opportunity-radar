const HOME = 'Opportunity Radar — CV builder, jobs, scholarships, grants and tenders';

/** First match wins, so put longer paths before shorter ones. */
const TITLES: [prefix: string, title: string][] = [
  ['/cv-builder', 'CV builder'],
  ['/templates', 'CV templates'],
  ['/how-it-works', 'How it works'],
  ['/pricing', 'Pricing'],
  ['/help', 'Help centre'],
  ['/contact', 'Contact us'],
  ['/privacy', 'Privacy policy'],
  ['/terms', 'Terms of use'],
  ['/accessibility', 'Accessibility'],
  ['/sources', 'Our sources'],
  ['/opportunities', 'Browse opportunities'],
  ['/signin', 'Sign in'],
  ['/signup', 'Create your account'],
  ['/forgot-password', 'Reset your password'],
  ['/reset-password', 'Choose a new password'],
  ['/app/onboarding', 'Get started'],
  ['/app/profiles', 'Your profiles'],
  ['/app/opportunities', 'Opportunities for you'],
  ['/app/saved', 'Saved opportunities'],
  ['/app/tracker', 'Application tracker'],
  ['/app/check', 'Check a notice'],
  ['/app/cvs', 'Your CVs'],
  ['/app/cover-letters', 'Cover letter'],
  ['/app/documents', 'Documents'],
  ['/app/notifications', 'Notifications'],
  ['/app/settings', 'Settings'],
  ['/app/billing', 'Plan and billing'],
  ['/app', 'Dashboard'],
  ['/admin', 'Admin'],
];

/** The browser tab says which page you are on, so tabs, history and screen readers can tell them apart. */
export function pageTitle(path: string): string {
  const hit = TITLES.find(([p]) => path === p || path.startsWith(`${p}/`));
  return hit ? `${hit[1]} — Opportunity Radar` : HOME;
}
