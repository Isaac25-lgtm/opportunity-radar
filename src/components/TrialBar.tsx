import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';

/** One line under the menu while the free trial runs out, and after it ended. Nothing while there is no end date. */
export function TrialBar() {
  const { me } = useAuth();
  const here = useLocation().pathname;
  const p = me.plan;
  if (!p || (!p.read_only && !(p.on_trial && p.trial_ends && p.code === 'trial'))) return null;
  return (
    <div role="status" className="border-b border-line bg-white">
      <p className="container-page py-2.5 text-sm text-ink-700">
        {p.read_only
          ? 'Your free trial or plan has ended. You can still see, download and delete everything you made.'
          : `Your free trial runs until ${fmtDate(p.trial_ends!)}. Everything is included.`}{' '}
        {here !== '/app/billing' && (
          <Link to="/app/billing" className="link font-semibold">
            Choose a plan
          </Link>
        )}
      </p>
    </div>
  );
}
