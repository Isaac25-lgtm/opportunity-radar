import { EDUCATION_LABELS, educationRank, type EducationLevel } from '../../../shared/constants';
import type { CareerProfile } from '../../../shared/schemas';
import { guessEducationLevel } from '../../../shared/cv';
import { placesFromField } from '../../../shared/countries';
import {
  Evidence,
  canonicalCountry,
  checkExcluded,
  checkWorkLocation,
  containsTerm,
  countryEligibility,
  deadlinePassed,
  finalize,
  sameRegion,
  norm,
  OFF_TOPIC_CAP,
  joinAnd,
  OTHER_ROLE_CAP,
  titleSimilarity,
  yearsFromExperience,
  type MatchOpportunity,
  type MatchResult,
  type Weights,
  placeCovers,
} from './common';

export function highestEducation(p: CareerProfile): EducationLevel | null {
  let best: EducationLevel | null = p.highest_education ?? null;
  for (const e of p.education) {
    const lvl = e.level ?? guessEducationLevel(e.qualification);
    if (lvl && educationRank(lvl) > educationRank(best)) best = lvl;
  }
  return best;
}

export function matchCareer(
  p: CareerProfile,
  o: MatchOpportunity,
  w: Weights,
  now = new Date(),
): MatchResult {
  const ev = new Evidence();
  const r = o.requirements;
  const text = norm(`${o.title} ${o.description}`);

  // ---- Hard constraints ----
  if (o.status !== 'open' && o.status !== 'status_uncertain')
    ev.disqualify(`The opportunity is ${o.status}.`);
  if (deadlinePassed(o, now)) ev.disqualify('The application deadline has passed.');
  if (r.applicant_type === 'business') {
    ev.req('Applicants: registered businesses');
    ev.disqualify('This notice is for registered firms, not individual applicants. Use a business profile.');
  }

  const nationality = p.nationality || '';
  if (r.eligible_countries.length) {
    ev.req(`Eligible nationalities/residency: ${r.eligible_countries.join(', ')}`);
    if (!nationality) ev.miss('Add your nationality to confirm the stated country eligibility.');
    else {
      ev.fact(`Nationality: ${nationality}`);
      const check = countryEligibility(r.eligible_countries, nationality);
      if (check === 'no')
        ev.disqualify(
          `Open to ${r.eligible_countries.join(', ')} only; your profile nationality is ${nationality}.`,
        );
      else if (check === 'unknown')
        ev.miss(`Confirm that ${nationality} applicants are covered by: ${r.eligible_countries.join(', ')}.`);
    }
  }

  checkExcluded(ev, r.excluded_countries, nationality, 'nationality');

  // Older listings carry the source's location rule only in their details.
  const workPlaces = r.work_countries.length
    ? r.work_countries
    : placesFromField(o.meta?.candidate_required_location);
  checkWorkLocation(
    ev,
    { ...r, work_countries: workPlaces },
    [p.country, ...p.work_authorisation],
    nationality,
  );

  const edu = highestEducation(p);
  if (r.education_level) {
    ev.req(`Minimum education: ${EDUCATION_LABELS[r.education_level]}`);
    if (edu === null) {
      ev.miss(`Add your education to confirm the ${EDUCATION_LABELS[r.education_level]} requirement.`);
      ev.component('education', w.education, null);
    } else {
      ev.fact(`Highest education: ${EDUCATION_LABELS[edu]}`);
      if (educationRank(edu) < educationRank(r.education_level)) {
        ev.disqualify(
          `Requires ${EDUCATION_LABELS[r.education_level]}; your profile shows ${EDUCATION_LABELS[edu]}.`,
        );
        ev.component('education', w.education, 0);
      } else {
        ev.reason(
          'Education',
          `Your ${EDUCATION_LABELS[edu]} meets the ${EDUCATION_LABELS[r.education_level]} requirement.`,
        );
        ev.component('education', w.education, 1);
      }
    }
  } else if (edu) {
    ev.component('education', w.education, null);
  }

  const years = p.years_experience ?? yearsFromExperience(p.experience, now);
  if (r.min_experience_years) {
    ev.req(`Minimum experience: ${r.min_experience_years} years`);
    if (years === null) {
      ev.miss(`Add your work history to confirm the ${r.min_experience_years}-year experience requirement.`);
      ev.component('experience', w.experience, null);
    } else {
      ev.fact(`Experience: about ${years} years`);
      const gap = r.min_experience_years - years;
      if (gap >= 2) {
        ev.disqualify(
          `Requires ${r.min_experience_years} years of experience; your profile shows about ${years}.`,
        );
        ev.component('experience', w.experience, Math.max(0, years / r.min_experience_years));
      } else if (gap > 0) {
        ev.miss(
          `Requires ${r.min_experience_years} years; your profile shows about ${years}. Confirm any experience not yet listed.`,
        );
        ev.component('experience', w.experience, years / r.min_experience_years);
      } else {
        ev.reason(
          'Experience',
          `About ${years} years of experience meets the ${r.min_experience_years}-year minimum.`,
        );
        ev.component('experience', w.experience, 1);
      }
    }
  } else {
    ev.component('experience', w.experience, years === null ? null : 0.7);
  }

  for (const lang of r.languages) {
    ev.req(`Language: ${lang}`);
    const has = p.languages.some((l) => norm(l.name) === norm(lang));
    if (has) ev.reason('Language', `You list ${lang}.`);
    else ev.miss(`Confirm ${lang} proficiency (not in your profile).`);
  }

  // ---- Relevance ----
  // Skills
  let sharedSkills = 0;
  if (p.skills.length) {
    let matched: string[] = [];
    if (r.skills.length) {
      ev.req(`Skills sought: ${r.skills.slice(0, 8).join(', ')}`);
      matched = r.skills.filter(
        (s) => p.skills.some((ps) => norm(ps) === norm(s)) || containsTerm(norm(p.skills.join(' | ')), s),
      );
      // A short (automatically extracted) skill list is weak evidence on its own: blend it with how many
      // of the profile's skills the notice mentions, so one matching keyword cannot max out relevance.
      const reqOverlap = matched.length / r.skills.length;
      const inText = p.skills.filter((s) => containsTerm(text, s)).length / Math.min(5, p.skills.length);
      const share = r.skills.length >= 4 ? 0.75 : r.skills.length >= 2 ? 0.6 : 0.5;
      ev.component('skills', w.skills, share * reqOverlap + (1 - share) * Math.min(1, inText));
      const missingSkills = r.skills.filter((s) => !matched.includes(s));
      if (missingSkills.length && missingSkills.length <= 5)
        ev.reason('Skills gap', `Not in your profile: ${missingSkills.join(', ')}.`);
    } else {
      matched = p.skills.filter((s) => containsTerm(text, s));
      ev.component('skills', w.skills, Math.min(1, matched.length / Math.min(5, p.skills.length)));
    }
    const inNotice = p.skills.filter(
      (s) => containsTerm(text, s) || matched.some((m) => norm(m) === norm(s)),
    );
    sharedSkills = Math.max(inNotice.length, matched.length);
    if (matched.length) {
      ev.fact(`Skills: ${matched.slice(0, 8).join(', ')}`);
      // In the person's own spelling: "SQL", not the "sql" we matched on.
      const own = matched.map((m) => p.skills.find((s) => norm(s) === norm(m)) ?? m);
      ev.reason('Skills', `You have ${joinAnd(own.slice(0, 6))}, mentioned in this notice.`);
    }
  } else {
    ev.component('skills', w.skills, null);
    ev.miss('Add your skills so relevance can be scored.');
  }

  // Role/title
  const titles = [...p.target_titles, p.headline, ...p.experience.map((e) => e.title)].filter(Boolean);
  if (titles.length) {
    const sim = titleSimilarity(titles, o.title);
    ev.component('role', w.role, sim.value);
    // Another kind of work that shares one skill and a word such as "Analyst" is not a good fit.
    if (sim.value < 0.5 && p.skills.length >= 3 && sharedSkills < 2) ev.capScore(OTHER_ROLE_CAP);
    if (sim.value >= 0.5) {
      ev.fact(`Role: ${sim.best}`);
      ev.reason('Role', `“${o.title}” is close to “${sim.best}” in your profile.`);
    }
  } else ev.component('role', w.role, null);

  // Location / work mode
  const oppCountry = canonicalCountry(o.country);
  const isExcluded = (place: string) => p.excluded_locations.some((x) => placeCovers(x, place));
  const excluded =
    (!!oppCountry && isExcluded(oppCountry)) ||
    // A remote job tied only to places the person ruled out is in those places too.
    (workPlaces.length > 0 && workPlaces.every(isExcluded)) ||
    p.excluded_locations.some((x) => o.location && containsTerm(norm(o.location), x));
  if (excluded) {
    ev.conflict(`${workPlaces.join(', ') || o.location || o.country} is in your excluded locations.`);
    ev.component('location', w.location, 0);
  } else if (o.remote === 'remote') {
    const wantsRemote = !p.work_modes.length || p.work_modes.includes('remote');
    ev.component('location', w.location, wantsRemote ? 1 : 0.4);
    if (wantsRemote) ev.reason('Location', 'Remote role, which fits your work-mode preference.');
  } else if (oppCountry) {
    // Preferences can be "Worldwide", regions ("West Africa", "Europe") or countries.
    const wanted = p.preferred_countries.some((pref) => placeCovers(pref, oppCountry));
    // No home country means no assumption: the person simply has not said where they are.
    const home = p.country ? canonicalCountry(p.country) : '';
    let v = 0.25;
    if (wanted || (home && home === oppCountry)) v = 1;
    else if (home && sameRegion(oppCountry, home)) v = 0.6;
    if (v === 1) ev.reason('Location', `Based in ${o.country}, which matches your location preferences.`);
    // The right country does not make up for the wrong way of working.
    const mode = o.remote === 'onsite' || o.remote === 'hybrid' ? o.remote : null;
    if (mode && p.work_modes.length && !p.work_modes.includes(mode)) {
      const remoteOnly = p.work_modes.every((m) => m === 'remote');
      v *= remoteOnly ? 0 : 0.6;
      ev.reason(
        'Work mode',
        `${mode === 'onsite' ? 'On-site' : 'Hybrid'} role; you asked for ${p.work_modes
          .map((m) => (m === 'onsite' ? 'on-site' : m))
          .join(' or ')} work.`,
      );
      // Someone who only wants remote work should not see an office job among the best fits.
      if (remoteOnly) ev.capScore(OFF_TOPIC_CAP);
    }
    ev.component('location', w.location, v);
    // Working in another country usually needs permission, which the notice rarely spells out.
    const mayWork = [p.country, nationality, ...p.work_authorisation].filter(Boolean);
    if (!workPlaces.length && mayWork.length && !mayWork.some((c) => placeCovers(c, oppCountry)))
      ev.miss(
        `Confirm you may work in ${o.country}${r.visa_sponsorship ? ' (visa sponsorship is mentioned)' : ''}.`,
      );
  } else ev.component('location', w.location, null);

  const employer = norm(o.organization);
  const blocked = p.excluded_employers.find((x) => norm(x) && containsTerm(employer, x));
  if (blocked) ev.conflict(`${o.organization} is an employer you asked us to leave out.`);

  // Employment type
  const wantType = p.employment_types;
  if (wantType.length) {
    const map: Record<string, string> = {
      internship: 'internship',
      consultancy: 'consultancy',
      graduate_programme: 'full_time',
    };
    const oppType =
      map[o.category] ?? (r.employment_type ? norm(r.employment_type).replace(/[\s-]/g, '_') : 'full_time');
    ev.component('employment_type', w.employment_type, wantType.includes(oppType as any) ? 1 : 0.3);
  } else ev.component('employment_type', w.employment_type, null);

  const result = finalize('career', o, ev);
  return result;
}
