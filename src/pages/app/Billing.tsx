import { trialText } from '../../../shared/entitlements';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatLimit } from '../../../shared/entitlements';
import {
  LoadError,
  Alert,
  Button,
  ErrorAlert,
  PageHeader,
  Progress,
  Spinner,
  cx,
  useLoad,
} from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { formatMoney, toMajor } from '../../../shared/money';
import { useMoney } from '../../lib/money';
import { PROFILE_TYPES } from '../../../shared/constants';
import { SEGMENT_LABELS, allowsProfileType } from '../../../shared/entitlements';

export default function Billing() {
  const { about, currency } = useMoney();
  /** What is charged, then roughly how much that is in the currency the person picked, if any. */
  const price = (minor: number, cur: string) => {
    const own = about(toMajor(minor, cur), cur);
    return `${formatMoney(minor, cur)}${own ? ` (${own})` : ''}`;
  };
  const billing = useLoad(() => api.get('/billing'), []);
  const plans = useLoad(() => api.get('/billing/plans'), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  if (billing.loading || plans.loading) return <Spinner />;
  if (!billing.data || !plans.data)
    return (
      <LoadError
        error={billing.error ?? plans.error}
        retry={() => {
          billing.reload();
          plans.reload();
        }}
      />
    );
  const { plan, later, payments, usage } = billing.data;
  const e = plan.entitlements;
  const meter = (label: string, used: number, limit: number) => (
    <div key={label}>
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="font-semibold">
          {used} / {formatLimit(limit)}
        </span>
      </div>
      <Progress
        value={limit < 0 ? 10 : (used / Math.max(1, limit)) * 100}
        className="mt-1"
        label={label}
        tone={limit >= 0 && used >= limit ? 'bg-bad-500' : 'bg-ink'}
      />
    </div>
  );
  const checkout = async (code: string) => {
    setBusy(code);
    setErr(null);
    try {
      const r = await api.post('/billing/checkout', { plan_code: code });
      window.location.assign(r.redirect_url);
    } catch (x) {
      setErr(x);
      setBusy(null);
    }
  };
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Billing & plan"
        subtitle={
          <>
            Compare all features on the{' '}
            <Link to="/pricing" className="link">
              pricing page
            </Link>
            .
          </>
        }
      />
      <ErrorAlert error={err} className="mb-4" />
      {!plans.data.payments.available && (
        <Alert tone="warn" className="mb-4">
          {plans.data.payments.note}
        </Alert>
      )}
      {plans.data.payments.available && plans.data.payments.provider !== 'pesapal' && (
        <Alert tone="info" className="mb-4">
          {plans.data.payments.note}
        </Alert>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="card p-6">
          <p className="text-sm text-ink-500">Current plan</p>
          <p className="text-2xl font-semibold">{plan.name}</p>
          {plan.period_end && <p className="text-sm text-ink-500">Active until {fmtDate(plan.period_end)}</p>}
          {plan.on_trial && (
            <p className="mt-1 text-sm text-ink-500">
              {plan.trial_ends
                ? `Your free trial includes everything until ${fmtDate(plan.trial_ends)}.`
                : trialText(false)}
            </p>
          )}
          {plan.read_only && (
            <p className="mt-1 text-sm text-ink-500">
              You can still see, download and delete everything you made. Choose a plan to go on.
            </p>
          )}
          {later.map((l: any) => (
            <p key={l.name} className="mt-1 text-sm text-ink-500">
              Then {l.name}, already paid, from {fmtDate(l.starts)} to {fmtDate(l.ends)}
            </p>
          ))}
          {!plan.read_only && (
            <div className="mt-5 space-y-3">
              {meter('Profiles', usage.profiles, e.max_profiles)}
              {meter('CVs', usage.cvs, e.max_cvs)}
              {meter('CV exports this month', usage.cv_exports, e.cv_exports_per_month)}
              {meter('Documents', usage.documents, e.max_documents)}
              {meter('Tracked applications', usage.tracked, e.max_tracked)}
            </div>
          )}
        </section>
        <section className="space-y-3">
          {plans.data.plans
            .filter((p: any) => p.price_minor > 0)
            .map((p: any) => (
              <div
                key={p.code}
                className={cx(
                  'card flex items-center justify-between gap-3 p-5',
                  p.code === plan.code && 'ring-2 ring-ink',
                )}
              >
                <div>
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-sm text-ink-500">{price(p.price_minor, p.currency)} / month</p>
                  <p className="mt-1 text-[13px] text-ink-500">
                    {PROFILE_TYPES.filter((t) => allowsProfileType(p.entitlements, t))
                      .map((t) => SEGMENT_LABELS[t])
                      .join(' · ')}
                  </p>
                </div>
                {(plan.rank ?? 0) > p.sort ? (
                  <span className="text-right text-[13px] text-ink-500">Included in your plan</span>
                ) : (
                  <Button
                    size="sm"
                    loading={busy === p.code}
                    disabled={!plans.data.payments.available}
                    onClick={() => checkout(p.code)}
                  >
                    {p.code === plan.code ? 'Extend 1 month' : plan.rank ? 'Upgrade' : 'Choose'}
                  </Button>
                )}
              </div>
            ))}
          <p className="text-xs text-ink-500">
            Your plan activates only after the payment provider confirms payment to our server. Plans do not
            renew automatically. A month starts on the day you pay, also during the free trial. If you move to
            a bigger plan, it starts at once and the days left on your current plan are kept for afterwards.
            You pay in US dollars
            {currency !== 'USD' && `; amounts in ${currency} are approximate`}.
          </p>
        </section>
      </div>
      <section
        className="card mt-6 overflow-x-auto p-6"
        aria-labelledby="payment-history"
        tabIndex={payments.length ? 0 : undefined}
      >
        <h2 id="payment-history" className="text-lg font-semibold">
          Payment history
        </h2>
        {payments.length ? (
          <table className="mt-3 w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-ink-500">
                <th className="py-2">Date</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Reference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {payments.map((p: any) => (
                <tr key={p.merchant_reference}>
                  <td className="py-2">{fmtDate(p.created_at)}</td>
                  <td>{p.plan_name}</td>
                  <td>{formatMoney(p.amount, p.currency)}</td>
                  <td className="capitalize">{p.status}</td>
                  <td className="font-mono text-xs">{p.merchant_reference}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-2 text-sm text-ink-500">No payments yet.</p>
        )}
      </section>
    </div>
  );
}
