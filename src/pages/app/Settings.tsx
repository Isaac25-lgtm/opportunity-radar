import { clearDrafts } from '../../lib/drafts';
import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  LoadError,
  Alert,
  Button,
  ChipSelect,
  ErrorAlert,
  Modal,
  SelectInput,
  Spinner,
  TextInput,
  Toggle,
  useToast,
} from '../../components/ui';
import { DevicePopupsToggle } from '../../components/Popups';
import { api, ApiError } from '../../lib/api';
import { CurrencyPicker } from '../../components/CurrencyPicker';
import { useAuth } from '../../lib/auth';

/** Every timezone the browser knows (falls back to a short list on older browsers). */
const TZS: string[] = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
  } catch {
    return ['UTC', 'Europe/London', 'America/New_York', 'Asia/Kolkata', 'Africa/Lagos', 'Australia/Sydney'];
  }
})();
const HOURS = Array.from({ length: 24 }, (_, h) => ({
  value: String(h),
  label: `${String(h).padStart(2, '0')}:00`,
}));

export default function Settings() {
  const { me, refresh } = useAuth();
  const [query] = useSearchParams();
  // Accounts created with Google have no password until they set one.
  const hasPassword = me.user?.has_password !== false;
  const toast = useToast();
  const nav = useNavigate();
  const [name, setName] = useState(me.user?.name ?? '');
  const [tz, setTz] = useState(me.user?.timezone ?? 'UTC');
  const [prefs, setPrefs] = useState<any>(null);
  const [allowed, setAllowed] = useState<string[]>([]);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  const [delPw, setDelPw] = useState('');
  const [prefsErr, setPrefsErr] = useState<unknown>(null);
  const loadPrefs = () => {
    setPrefsErr(null);
    api
      .get('/notifications/prefs')
      .then((r) => {
        setPrefs({ ...r.prefs, email_available: r.email_available });
        setAllowed(r.allowed_frequencies);
      })
      .catch(setPrefsErr);
  };
  useEffect(loadPrefs, []);
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      toast(ok);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  };
  const details = err instanceof ApiError ? (err.details ?? {}) : {};
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-[28px] font-semibold">Settings</h1>
      <ErrorAlert error={err} />
      {query.get('error')?.startsWith('google_') && (
        <Alert tone="bad" title="Google was not connected">
          {query.get('error') === 'google_wrong_account'
            ? `That Google account uses a different email. Choose the Google account for ${me.user?.email ?? 'your account email'} and try again.`
            : 'Something went wrong while connecting Google. Please try again.'}
        </Alert>
      )}
      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-semibold">Account</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextInput
            label="Email"
            value={me.user?.email ?? ''}
            disabled
            hint="Contact us to change your email."
          />
          <SelectInput
            label="Timezone"
            value={tz}
            onChange={(e) => setTz(e.target.value)}
            options={TZS.map((t) => ({ value: t, label: t.replaceAll('_', ' ') }))}
            hint="Used for deadlines and quiet hours."
          />
          <CurrencyPicker hint="Prices are in US dollars. The currency of the country in your profile is shown next to them. Saved as soon as you choose." />
        </div>
        <Button
          loading={busy === 'acct'}
          onClick={() =>
            run(
              'acct',
              async () => {
                await api.patch('/auth/me', { name, timezone: tz });
                await refresh();
              },
              'Account updated',
            )
          }
        >
          Save account
        </Button>
        {me.user?.can_link_google && (
          <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-medium text-ink">Sign in with Google</p>
              <p className="text-sm text-ink-500">
                Connect the Google account that uses {me.user.email}, then use either way to sign in.
              </p>
            </div>
            {/* A full page load: the Google flow is a server redirect, not a client route. */}
            <a className="btn btn-md btn-outline flex-none" href="/api/auth/google/start?next=/app/settings">
              Connect Google
            </a>
          </div>
        )}
      </section>

      <section className="card p-6">
        <h2 className="text-lg font-semibold">Alerts</h2>
        {prefsErr ? (
          <LoadError error={prefsErr} retry={loadPrefs} />
        ) : !prefs ? (
          <Spinner />
        ) : (
          <div className="mt-2 space-y-4">
            <Toggle
              label="Email alerts"
              description={
                prefs.email_available === false
                  ? 'Email is not switched on yet. Your choice is saved, and alerts appear in the app meanwhile.'
                  : 'Sent to your account email.'
              }
              checked={prefs.email_enabled}
              onChange={(v) => setPrefs({ ...prefs, email_enabled: v })}
            />
            <Toggle
              label="In-app notifications"
              description="A list under the bell, and a pop-up card when something new arrives."
              checked={prefs.in_app_enabled}
              onChange={(v) => setPrefs({ ...prefs, in_app_enabled: v })}
            />
            <DevicePopupsToggle />
            <SelectInput
              label="Match alert frequency"
              value={prefs.frequency}
              onChange={(e) => setPrefs({ ...prefs, frequency: e.target.value })}
              options={[
                {
                  value: 'instant',
                  label: `Instant${allowed.includes('instant') ? '' : ' (Jobs & Scholarships and Complete)'}`,
                },
                {
                  value: 'daily',
                  label: `Daily digest${allowed.includes('daily') ? '' : ' (every plan)'}`,
                },
                { value: 'weekly', label: 'Weekly digest' },
                { value: 'off', label: 'Off' },
              ]}
              error={details.frequency}
              hint={
                prefs.frequency !== 'off' && !allowed.includes(prefs.frequency)
                  ? 'Not in your current plan. Match alerts come weekly instead.'
                  : undefined
              }
            />
            <ChipSelect
              label="Alert me about"
              value={prefs.categories}
              onChange={(v) => setPrefs({ ...prefs, categories: v })}
              options={[
                { value: 'new_match', label: 'New matches' },
                { value: 'deadline', label: 'Deadlines' },
                { value: 'follow_up', label: 'Follow-ups' },
                { value: 'status_change', label: 'Status changes' },
              ]}
            />
            <TextInput
              label="Only alert me when the fit is at least (0–100)"
              type="number"
              min={0}
              max={100}
              value={prefs.min_score}
              onChange={(e) =>
                setPrefs({ ...prefs, min_score: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })
              }
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <SelectInput
                label="Quiet hours start"
                value={prefs.quiet_start === null ? '' : String(prefs.quiet_start)}
                placeholder="None"
                onChange={(e) =>
                  setPrefs({ ...prefs, quiet_start: e.target.value === '' ? null : Number(e.target.value) })
                }
                options={HOURS}
              />
              <SelectInput
                label="Quiet hours end"
                value={prefs.quiet_end === null ? '' : String(prefs.quiet_end)}
                placeholder="None"
                onChange={(e) =>
                  setPrefs({ ...prefs, quiet_end: e.target.value === '' ? null : Number(e.target.value) })
                }
                options={HOURS}
              />
            </div>
            <Button
              loading={busy === 'prefs'}
              onClick={() =>
                run(
                  'prefs',
                  () =>
                    api.put('/notifications/prefs', {
                      email_enabled: prefs.email_enabled,
                      in_app_enabled: prefs.in_app_enabled,
                      frequency: prefs.frequency,
                      categories: prefs.categories,
                      min_score: prefs.min_score,
                      quiet_start: prefs.quiet_start,
                      quiet_end: prefs.quiet_end,
                    }),
                  'Alert settings saved',
                )
              }
            >
              Save alert settings
            </Button>
          </div>
        )}
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="text-lg font-semibold">Password</h2>
        {!hasPassword && (
          <p className="text-sm text-ink-600">
            You sign in with Google. You can also set a password, so you can sign in with your email address
            too.
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {hasPassword && (
            <TextInput
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={pw.current}
              onChange={(e) => setPw({ ...pw, current: e.target.value })}
              error={details.current}
            />
          )}
          <TextInput
            label="New password"
            type="password"
            autoComplete="new-password"
            value={pw.next}
            onChange={(e) => setPw({ ...pw, next: e.target.value })}
            error={details.next}
            hint="At least 10 characters with a letter and a number."
          />
        </div>
        <Button
          loading={busy === 'pw'}
          onClick={() =>
            run(
              'pw',
              async () => {
                await api.post('/auth/change-password', pw);
                setPw({ current: '', next: '' });
                await refresh();
              },
              hasPassword ? 'Password changed; other sessions signed out' : 'Password set',
            )
          }
        >
          {hasPassword ? 'Change password' : 'Set a password'}
        </Button>
      </section>

      <section className="card space-y-3 p-6">
        <h2 className="text-lg font-semibold">Your data</h2>
        <p className="text-sm text-ink-600">
          Download everything we hold about you as a JSON file, or permanently delete your account.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href="/api/auth/export" className="btn btn-md btn-secondary">
            <Download className="h-4 w-4" /> Export my data
          </a>
          <Button variant="danger" onClick={() => setDel(true)}>
            Delete my account
          </Button>
        </div>
      </section>

      <Modal
        open={del}
        onClose={() => setDel(false)}
        title="Delete your account permanently?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDel(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={busy === 'del'}
              disabled={hasPassword ? !delPw : delPw.trim().toUpperCase() !== 'DELETE'}
              onClick={() =>
                run(
                  'del',
                  async () => {
                    await api.post(
                      '/auth/delete-account',
                      hasPassword ? { password: delPw } : { confirm: delPw },
                    );
                    clearDrafts();
                    await refresh();
                    nav('/');
                  },
                  'Account deleted',
                )
              }
            >
              Delete everything
            </Button>
          </>
        }
      >
        <Alert tone="bad">
          This removes your profiles, CVs, documents, applications and notifications. It cannot be undone.
        </Alert>
        {hasPassword ? (
          <TextInput
            className="mt-4"
            label="Confirm with your password"
            type="password"
            value={delPw}
            onChange={(e) => setDelPw(e.target.value)}
          />
        ) : (
          <TextInput
            className="mt-4"
            label="Type DELETE to confirm"
            autoComplete="off"
            value={delPw}
            onChange={(e) => setDelPw(e.target.value)}
          />
        )}
      </Modal>
    </div>
  );
}
