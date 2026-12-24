import { TURNOVER_BANDS, type BusinessProfile } from '../../../shared/schemas';
import { aboutIn, convert, formatAmount, parseStated, type Rates } from '../../../shared/currency';
import { knownRates } from '../../lib/rates';
import { placeRelation } from '../../../shared/countries';
import {
  Evidence,
  canonicalCountry,
  checkExcluded,
  containsTerm,
  countryEligibility,
  deadlinePassed,
  finalize,
  norm,
  phraseSimilarity,
  type MatchOpportunity,
  type MatchResult,
  type Weights,
  OFF_TOPIC_CAP,
} from './common';

function holds(list: string[], required: string): boolean {
  const n = norm(required);
  return list.some((x) => {
    const xn = norm(x);
    return xn === n || containsTerm(xn, required) || containsTerm(n, x);
  });
}

/** Below what we alert about (60 by default), above work the firm does not do. */
const OUT_OF_AREA_CAP = 50;
/** A tender that does not say where the work is cannot be among the best fits for a firm with set places. */
const UNKNOWN_PLACE_CAP = 70;

export function matchBusiness(
  p: BusinessProfile,
  o: MatchOpportunity,
  w: Weights,
  now = new Date(),
  rates: Rates | null = knownRates(),
): MatchResult {
  const ev = new Evidence();
  const r = o.requirements;
  const text = norm(`${o.title} ${o.description} ${o.meta?.project_name ?? ''}`);

  if (o.status !== 'open' && o.status !== 'status_uncertain')
    ev.disqualify(`The opportunity is ${o.status}.`);
  if (deadlinePassed(o, now)) ev.disqualify('The submission deadline has passed.');
  if (r.applicant_type === 'individual' || o.category === 'consultancy') {
    ev.req('Applicants: individual consultants');
    ev.disqualify(
      'This assignment is for individual consultants, not firms. Use a career profile to pursue it.',
    );
  }

  // Registration
  if (r.registration_required) {
    ev.req('Bidder must be a registered business');
    if (p.is_registered === true) {
      ev.fact(`Registered in ${p.registration_country || 'stated country'}`);
      ev.reason('Registration', 'Your profile states the business is registered.');
    } else if (p.is_registered === false)
      ev.disqualify('Requires a registered business; your profile says the business is not registered.');
    else ev.miss('Confirm your business registration status.');
  }

  // Bidder country eligibility
  if (r.eligible_countries.length) {
    ev.req(`Eligible bidder countries: ${r.eligible_countries.join(', ')}`);
    if (!p.registration_country) ev.miss('Add your country of registration to check bidder eligibility.');
    else {
      const check = countryEligibility(r.eligible_countries, p.registration_country);
      if (check === 'no')
        ev.disqualify(
          `Open to firms from ${r.eligible_countries.join(', ')}; your firm is registered in ${p.registration_country}.`,
        );
      else if (check === 'unknown')
        ev.miss(
          `Confirm that firms registered in ${p.registration_country} are covered by: ${r.eligible_countries.join(', ')}.`,
        );
    }
  }

  checkExcluded(ev, r.excluded_countries, p.registration_country, 'country of registration');

  // Turnover
  if (r.min_turnover_amount) {
    const cur = r.min_turnover_currency || 'USD';
    const usd = convert(r.min_turnover_amount, cur, 'USD', rates);
    const about = aboutIn(r.min_turnover_amount, cur, 'USD', rates);
    const min = `${formatAmount(r.min_turnover_amount, cur)}${about ? ` (${about})` : ''}`;
    ev.req(`Minimum annual turnover: ${min}`);
    if (!p.turnover_band)
      ev.miss(`Confirm annual turnover of at least ${min} (not disclosed in your profile).`);
    else {
      const band = TURNOVER_BANDS[p.turnover_band];
      ev.fact(`Turnover band: ${band.label}`);
      // Exchange rates move, so a converted minimum rules a firm out only when it is clearly above the band.
      const slack = cur === 'USD' ? 1 : 0.85;
      if (usd === null) ev.miss(`Confirm your annual turnover meets the minimum of ${min}.`);
      else if (band.max <= usd * slack)
        ev.disqualify(`Requires turnover of ${min}; your stated band is ${band.label}.`);
      else if (band.min * slack < usd)
        ev.miss(
          `Your turnover band (${band.label}) is close to the ${min} minimum — confirm with audited accounts.`,
        );
      else ev.reason('Turnover', `Your stated band (${band.label}) is above the minimum.`);
    }
  }

  if (r.min_turnover_text) {
    ev.req(`Minimum annual turnover: ${r.min_turnover_text}`);
    ev.miss(`Confirm your annual turnover meets the minimum (${r.min_turnover_text}).`);
  }

  // Years in operation
  if (r.min_years_in_operation) {
    ev.req(`Minimum years in operation: ${r.min_years_in_operation}`);
    if (!p.year_established) ev.miss('Add the year your business was established.');
    else {
      const yrs = now.getUTCFullYear() - p.year_established;
      ev.fact(`In operation since ${p.year_established}`);
      if (yrs < r.min_years_in_operation)
        ev.disqualify(
          `Requires ${r.min_years_in_operation} years in operation; your business has about ${yrs}.`,
        );
    }
  }

  // Past performance
  if (r.min_past_contracts) {
    ev.req(`Similar past contracts: at least ${r.min_past_contracts}`);
    // Only comparable work counts: catering contracts do not qualify a firm for a software tender.
    const target = `${o.title} ${o.meta?.project_name ?? ''}`;
    const similar = p.past_contracts.filter(
      (c) => phraseSimilarity([c.title, c.description].filter(Boolean), target).value >= 0.34,
    );
    if (similar.length < r.min_past_contracts)
      ev.miss(
        `The notice asks for ${r.min_past_contracts} similar contracts; ${similar.length} of the ${p.past_contracts.length} in your profile look similar. Confirm comparable work, value and dates.`,
      );
    else
      ev.reason(
        'Past performance',
        `${similar.length} similar past contracts: ${similar
          .slice(0, 3)
          .map((c) => c.title)
          .join('; ')}. Have proof of value and dates ready.`,
      );
  }

  // Certifications and licenses — never assume.
  for (const c of [...r.certifications, ...r.licenses]) {
    ev.req(`Required: ${c}`);
    if (holds([...p.certifications, ...p.licenses], c)) {
      ev.fact(`Holds: ${c}`);
      ev.reason('Compliance', `Your profile lists ${c}.`);
    } else ev.miss(`Not in your profile: ${c}. Confirm you hold it before bidding.`);
  }
  if (r.tax_clearance_required) {
    ev.req('Valid tax clearance certificate');
    if (p.tax_compliance === 'expired')
      ev.disqualify('A valid tax clearance is required; your profile marks it as expired.');
    else if (p.tax_compliance !== 'valid') ev.miss('Confirm you have a valid tax clearance certificate.');
  }

  // ---- Relevance ----
  const offer = [...p.service_lines, ...p.products_services];
  let scope: number | null = null;
  if (offer.length || p.procurement_categories.length) {
    const hits = offer.filter((s) => containsTerm(text, s));
    const serviceFit = offer.length
      ? Math.max(Math.min(1, hits.length / Math.min(3, offer.length)), phraseSimilarity(offer, o.title).value)
      : null;
    let v = serviceFit ?? 0;
    // What the firm actually does decides relevance; a shared category ("goods") alone does not.
    if (serviceFit !== null && serviceFit < 0.15) ev.capScore(OFF_TOPIC_CAP);
    if (r.procurement_categories.length && p.procurement_categories.length) {
      const catOk = r.procurement_categories.some((c) => p.procurement_categories.includes(c));
      ev.req(`Procurement category: ${r.procurement_categories.join(', ')}`);
      if (catOk) v = serviceFit === null ? 0.4 : serviceFit > 0 ? Math.max(serviceFit, 0.4) : 0.15;
      else {
        v = v * 0.3;
        // A works contractor cannot bid for a consultancy, and vice versa: keep it low.
        ev.capScore(OFF_TOPIC_CAP);
      }
      if (!catOk)
        ev.reason(
          'Category',
          `This is a ${r.procurement_categories.join('/')} procurement; your categories are ${p.procurement_categories.join(', ')}.`,
        );
    }
    scope = v;
    if (hits.length) {
      ev.fact(`Services: ${hits.slice(0, 6).join(', ')}`);
      ev.reason('Scope', `The notice covers ${hits.slice(0, 5).join(', ')}, which you supply.`);
    }
  } else ev.miss('Add your service lines or products so tenders can be matched.');
  ev.component('scope', w.scope, scope);

  const oc = canonicalCountry(o.country);
  const geos = [...p.operating_locations, ...p.preferred_geographies, p.registration_country].filter(Boolean);
  if (geos.length && oc) {
    // Places can be "Worldwide", regions or countries; towns are matched against the stated location.
    const town = !!o.location && geos.some((g) => containsTerm(norm(o.location), g));
    const where = town ? 'yes' : placeRelation(geos, o.country ?? '');
    ev.component(
      'geography',
      w.geography,
      where === 'yes' ? 1 : where === 'near' ? 0.5 : where === 'no' ? 0 : null,
    );
    if (where === 'yes')
      ev.reason('Geography', `Performance location (${o.location || o.country}) is where you operate.`);
    if (where === 'no') {
      // The right kind of work in the wrong part of the world: still listed, never among the best fits.
      ev.capScore(OUT_OF_AREA_CAP);
      ev.reason('Geography', `${o.country} is outside the places in your profile.`);
    }
  } else {
    ev.component('geography', w.geography, null);
    if (geos.length && !geos.some((g) => /worldwide/i.test(g))) {
      ev.capScore(UNKNOWN_PLACE_CAP);
      ev.miss('The notice does not say where the work is. Check that first.');
    }
  }

  if (p.industries.length) {
    const hits = p.industries.filter((i) => containsTerm(text, i));
    ev.component('sector', w.sector, hits.length ? 1 : 0.3);
    if (hits.length) ev.reason('Sector', `Sector match: ${hits.join(', ')}.`);
  } else ev.component('sector', w.sector, null);

  // Published value, in the currency the firm gave its own range in.
  const value = parseStated(o.meta?.value);
  const own = p.contract_currency || 'USD';
  const budget = value && convert(value.amount, value.currency, own, rates);
  if (value && budget && (p.preferred_contract_min || p.preferred_contract_max)) {
    const min = p.preferred_contract_min ?? 0;
    const max = p.preferred_contract_max ?? Number.MAX_SAFE_INTEGER;
    const fits = budget >= min && budget <= max;
    ev.component('capacity', w.capacity, fits ? 1 : 0.3);
    if (fits) {
      const about = aboutIn(value.amount, value.currency, own, rates);
      ev.reason(
        'Contract size',
        `Published value ${formatAmount(value.amount, value.currency)}${about ? ` (${about})` : ''} is within your preferred range.`,
      );
    }
  } else ev.component('capacity', w.capacity, null);

  if (p.past_contracts.length) {
    const sim = phraseSimilarity(
      p.past_contracts.map((c) => `${c.title} ${c.description}`),
      `${o.title} ${o.meta?.project_name ?? ''}`,
    );
    ev.component('track_record', w.track_record, Math.max(0.3, sim.value));
    if (sim.value >= 0.4) ev.reason('Track record', `Similar to past contract “${sim.best.slice(0, 80)}”.`);
  } else ev.component('track_record', w.track_record, null);

  for (const d of r.required_documents.slice(0, 8)) ev.req(`Document: ${d}`);
  return finalize('business', o, ev, 0.4);
}
