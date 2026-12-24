import { Check, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { PROFILE_TYPES } from '../../shared/constants';
import { SEGMENT_LABELS, allowsProfileType, formatLimit, type Entitlements } from '../../shared/entitlements';
import { convert, currencyName, formatAmount, roughly } from '../../shared/currency';
import { formatMoney, toMajor } from '../../shared/money';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import { useMoney } from '../lib/money';
import { CurrencyPicker } from './CurrencyPicker';
import { ButtonLink, cx, useLoad } from './ui';

export type Plan = {
  code: string;
  name: string;
  description: string;
  price_minor: number;
  currency: string;
  entitlements: Entitlements;
};

export type PlansResponse = { plans: Plan[]; payments: { available: boolean; note: string } };

export const usePlans = () => useLoad(() => api.get<PlansResponse>('/billing/plans'), []);

/** The plan most people choose; highlighted on the cards. */
const FEATURED = 'pro';

/**
 * What people pay: the person's own currency first, so the price is easy to judge, then the exact amount charged.
 */
function Price({ plan: p }: { plan: Plan }) {
  const { currency, rates } = useMoney();
  const own = convert(toMajor(p.price_minor, p.currency), p.currency, currency, rates);
  const local = currency !== p.currency && p.price_minor > 0 && own !== null;
  const charged = formatMoney(p.price_minor, p.currency);
  return (
    <div className="mt-5">
      <p className="whitespace-nowrap font-display text-[30px] font-semibold leading-tight tracking-display">
        {local ? formatAmount(roughly(own), currency) : charged}
      </p>
      <p className="mt-0.5 text-sm text-ink-500">{local ? 'a month, approximately' : 'a month'}</p>
      <p className="text-sm text-ink-500">
        {!p.price_minor
          ? 'Nothing to pay'
          : local
            ? `You pay ${charged} in US dollars`
            : 'Paid in US dollars'}
      </p>
    </div>
  );
}

/** Under the cards: how prices work, and the choice of currency. */
export function PriceNote({ children }: { children?: ReactNode }) {
  const { currency, as_of } = useMoney();
  return (
    <div className="mx-auto mt-8 flex max-w-3xl flex-col items-center gap-5 text-center">
      <p className="text-[14.5px] text-ink-500">
        Plans are paid in US dollars, one month at a time, and do not renew automatically.{' '}
        {currency !== 'USD' && as_of && (
          <>
            Amounts in {currencyName(currency)} are approximate, using the exchange rate of {fmtDate(as_of)}
            .{' '}
          </>
        )}
        {children}
      </p>
      <CurrencyPicker className="w-full max-w-xs text-left" />
    </div>
  );
}

/** One card per plan: price, the segments it matches, the main limits and a call to action. */
export function PlanCards({ plans }: { plans: Plan[] }) {
  const { me } = useAuth();
  return (
    <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
      {plans.map((p) => {
        const featured = p.code === FEATURED;
        const e = p.entitlements;
        return (
          <div
            key={p.code}
            className={cx('card relative flex flex-col p-6', featured && '!shadow-card ring-2 ring-ink')}
          >
            {featured && (
              <span className="absolute -top-3 left-6 rounded-full bg-ink px-3 py-0.5 text-xs font-semibold text-white">
                Most popular
              </span>
            )}
            <h3 className="text-xl font-semibold">{p.name}</h3>
            <p className="mt-1 min-h-[40px] text-sm text-ink-500">{p.description}</p>
            <Price plan={p} />
            <ul className="mt-5 space-y-2 border-b border-line pb-4 text-sm">
              {PROFILE_TYPES.map((t) => {
                const on = allowsProfileType(e, t);
                return (
                  <li key={t} className={cx('flex gap-2', on ? 'font-medium text-ink' : 'text-ink-500')}>
                    {on ? (
                      <Check className="mt-0.5 h-4 w-4 flex-none text-ok-500" aria-label="Included" />
                    ) : (
                      <Minus className="mt-0.5 h-4 w-4 flex-none" aria-label="Not included" />
                    )}
                    {SEGMENT_LABELS[t]}
                  </li>
                );
              })}
            </ul>
            <ul className="mt-4 flex-1 space-y-2 text-sm text-ink-700">
              <li>
                {formatLimit(e.max_profiles)} profile{e.max_profiles === 1 ? '' : 's'}
              </li>
              <li>
                {formatLimit(e.max_cvs)} CV{e.max_cvs === 1 ? '' : 's'} ·{' '}
                {formatLimit(e.cv_exports_per_month)} exports/month
              </li>
              <li>{e.docx_export ? 'PDF + Word export' : 'PDF export'}</li>
              <li className="capitalize">{e.alert_frequencies.join(', ')} alerts</li>
              {e.cover_letters && <li>Cover-letter drafts</li>}
            </ul>
            <ButtonLink
              to={me.user ? (p.price_minor ? '/app/billing' : '/app') : '/signup'}
              variant={featured ? 'primary' : 'secondary'}
              className="mt-6 w-full"
            >
              {p.price_minor ? 'Choose plan' : 'Start free'}
            </ButtonLink>
          </div>
        );
      })}
    </div>
  );
}
