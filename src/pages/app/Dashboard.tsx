import {
  ArrowRight,
  Bell,
  Bookmark,
  CalendarClock,
  FileText,
  ListChecks,
  Lock,
  Plus,
  Radar,
  SearchCheck,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { APPLICATION_STATUS_LABELS, PROFILE_TYPES } from '../../../shared/constants';
import { HeroSlideshow, type HeroSlide } from '../../components/marketing';
import { OpportunityCard, type OppSummary } from '../../components/opportunity';
import { EmptyState, ErrorAlert, Progress, Spinner, cx, useLoad } from '../../components/ui';
import { DevicePopupsOffer } from '../../components/Popups';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { SEGMENT_LABELS } from '../../../shared/entitlements';
import { deadlineLabel, fmtDate, relTime } from '../../lib/format';
import { PROFILE_META } from './profileConfigs';
import { PROFILE_ICONS } from './Profiles';

type Dash = {
  profiles: Array<{
    id: string;
    type: 'career' | 'academic' | 'business';
    completeness: number;
    missing: string[];
  }>;
  top_matches: OppSummary[];
  deadlines: OppSummary[];
  saved_count: number;
  applications: any[];
  alerts: any[];
  discovery: {
    last_run: { status: string; started_at: string; finished_at: string | null; items_new: number } | null;
    open_opportunities: number;
  };
};

const SLIDES: Record<(typeof PROFILE_TYPES)[number], HeroSlide> = {
  career: { src: '/photos/hero-career.webp', caption: 'Build a CV that gets read' },
  academic: { src: '/photos/hero-academic.webp', caption: 'Find funded study places' },
  business: { src: '/photos/hero-business.webp', caption: 'Bid for the right contracts' },
};

/** A profile as a photo card: what it is on the photo, how complete it is below. */
function ProfileCard({
  type,
  to,
  icon: Icon,
  title,
  value,
  muted,
  children,
}: {
  type: (typeof PROFILE_TYPES)[number];
  to: string;
  icon: LucideIcon;
  title: string;
  value?: string;
  muted?: boolean;
  children?: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="card group flex flex-col overflow-hidden !shadow-card transition-transform duration-300 hover:-translate-y-1"
    >
      <div
        className={cx(
          'relative min-h-[112px] overflow-hidden bg-night sm:min-h-[132px]',
          children ? 'flex-none' : 'flex-1',
        )}
      >
        <img
          src={`/photos/card-${type}-bg.webp`}
          alt=""
          decoding="async"
          className={cx(
            'absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]',
            muted && 'opacity-60 grayscale',
          )}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/5" />
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-3 p-5 text-white">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-white text-ink shadow-soft">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <h2 className="text-[18px] font-semibold">{title}</h2>
          {value && <span className="ml-auto text-[18px] font-semibold">{value}</span>}
        </div>
      </div>
      {children && <div className="p-5">{children}</div>}
    </Link>
  );
}

function PanelHeading({
  icon: Icon,
  tone,
  children,
}: {
  icon: LucideIcon;
  tone?: string;
  children: ReactNode;
}) {
  return (
    <h2 className="flex items-center gap-3 text-[17px] font-semibold">
      <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-line bg-white shadow-soft">
        <Icon className={cx('h-[18px] w-[18px]', tone ?? 'text-ink-700')} aria-hidden />
      </span>
      {children}
    </h2>
  );
}

export default function Dashboard() {
  const { me } = useAuth();
  const { data, error, loading } = useLoad(() => api.get<Dash>('/dashboard'), []);
  if (me.user && !me.user.onboarded_at && !me.profiles?.length)
    return <Navigate to="/app/onboarding" replace />;
  if (loading) return <Spinner className="min-h-[60vh]" />;
  if (error || !data)
    return (
      <div className="container-page min-h-[60vh] py-8">
        <ErrorAlert error={error} />
      </div>
    );
  const have = new Set(data.profiles.map((p) => p.type));
  // Photos follow the profiles this person has, or show all three before the first one.
  const mine = PROFILE_TYPES.filter((t) => have.has(t));
  const slides = PROFILE_TYPES.filter((t) => !have.size || have.has(t)).map((t) => SLIDES[t]);
  return (
    <>
      <section className="relative isolate overflow-hidden bg-night text-white">
        <HeroSlideshow slides={slides} light />
        <div className="container-page relative pb-32 pt-20 sm:pb-40 sm:pt-28">
          <h1 className="text-balance break-words text-[40px] font-semibold leading-[1.05] tracking-display sm:text-[54px]">
            Hello, {me.user?.name.split(' ')[0]}
          </h1>
          <p className="mt-4 text-[16px] text-white/90 sm:text-[17.5px]">
            <span className="font-medium text-white">
              {data.discovery.open_opportunities.toLocaleString()} open opportunities
            </span>
            {data.discovery.last_run && (
              <> · last discovery run {relTime(data.discovery.last_run.started_at)}</>
            )}
          </p>
          {!!mine.length && (
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              {mine.map((t, i) => (
                <Link
                  key={t}
                  to={`/app/opportunities?view=${t}`}
                  className={cx(
                    'btn btn-lg',
                    i === 0
                      ? 'bg-white text-ink hover:bg-ink-100'
                      : 'border border-white/35 bg-black/25 text-white backdrop-blur-sm hover:border-white/60 hover:bg-black/40',
                  )}
                >
                  {PROFILE_META[t].title.replace(' profile', '')} matches
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="container-page relative -mt-20 space-y-14 pb-20 sm:-mt-24 sm:space-y-16 sm:pb-24">
        {/* Profiles */}
        <section className="grid gap-4 md:grid-cols-3 md:gap-5">
          {PROFILE_TYPES.map((t) => {
            const p = data.profiles.find((x) => x.type === t);
            if (p)
              return (
                <ProfileCard
                  key={t}
                  type={t}
                  to={`/app/profiles/${t}`}
                  icon={PROFILE_ICONS[t]}
                  title={PROFILE_META[t].title}
                  value={`${p.completeness}%`}
                >
                  <Progress value={p.completeness} label={`${PROFILE_META[t].title} completeness`} />
                  <p className="mt-3 text-[13.5px] text-ink-500">
                    {p.missing.length ? `Add: ${p.missing.slice(0, 3).join(', ')}` : 'Complete'}
                  </p>
                </ProfileCard>
              );
            return (me.plan?.entitlements.profile_types ?? ['career']).includes(t) ? (
              <ProfileCard
                key={t}
                type={t}
                to={`/app/profiles/${t}`}
                icon={Plus}
                title={`Add ${PROFILE_META[t].title.toLowerCase()}`}
              />
            ) : (
              <ProfileCard key={t} type={t} to="/pricing" icon={Lock} title={SEGMENT_LABELS[t]} muted>
                <p className="text-[13.5px] text-ink-500">Not in your plan · see plans</p>
              </ProfileCard>
            );
          })}
        </section>

        <DevicePopupsOffer />

        <div className="grid gap-8 lg:grid-cols-[1.6fr_1fr]">
          <section>
            <div className="mb-5 flex items-center justify-between gap-4">
              <h2 className="text-[26px] font-medium leading-tight sm:text-[32px]">Top matches for you</h2>
              <Link to="/app/opportunities" className="btn btn-md btn-outline flex-none">
                View all
              </Link>
            </div>
            {data.top_matches.length ? (
              <div className="space-y-3">
                {data.top_matches.map((o) => (
                  <OpportunityCard key={o.id} o={o} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Radar className="h-10 w-10" />}
                title={have.size ? 'No strong matches right now' : 'Create a profile to get matches'}
                action={
                  <Link
                    to={have.size ? '/app/opportunities' : '/app/profiles'}
                    className="btn btn-md btn-primary"
                  >
                    {have.size ? 'Browse your matches' : 'Create a profile'}
                  </Link>
                }
              >
                {have.size
                  ? 'Opportunities you can apply for that fit you reasonably well (40 or more out of 100) appear here. Adding more details to your profile improves your matches.'
                  : 'Matches are calculated from your profile facts.'}
              </EmptyState>
            )}
          </section>
          <aside className="space-y-6">
            <div className="card p-5">
              <PanelHeading icon={CalendarClock} tone="text-warn-500">
                Deadlines approaching
              </PanelHeading>
              {data.deadlines.length ? (
                <ul className="mt-3 divide-y divide-ink-100">
                  {data.deadlines.map((o) => (
                    <li key={o.id} className="py-2.5">
                      <Link
                        to={`/app/opportunities/${o.id}`}
                        className="line-clamp-1 text-sm font-semibold hover:text-brand-600"
                      >
                        {o.title}
                      </Link>
                      <p className="text-xs text-warn-700">
                        {deadlineLabel(o.deadline_at, undefined, o.deadline_tz).text}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-ink-500">
                  Saved opportunities closing in the next 14 days appear here.
                </p>
              )}
              <Link
                to="/app/saved"
                className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-600"
              >
                <Bookmark className="h-4 w-4" /> {data.saved_count} saved <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="card p-5">
              <PanelHeading icon={ListChecks}>Applications &amp; follow-ups</PanelHeading>
              {data.applications.length ? (
                <ul className="mt-3 divide-y divide-ink-100">
                  {data.applications.map((a) => (
                    <li key={a.id} className="py-2.5">
                      <p className="line-clamp-1 text-sm font-semibold">{a.title}</p>
                      <p className="text-xs text-ink-500">
                        {APPLICATION_STATUS_LABELS[a.status as keyof typeof APPLICATION_STATUS_LABELS] ??
                          a.status}
                        {a.follow_up_at && <> · follow up {fmtDate(a.follow_up_at)}</>}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-ink-500">Track what you applied for and when to follow up.</p>
              )}
              <Link
                to="/app/tracker"
                className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-600"
              >
                Open tracker <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="card p-5">
              <PanelHeading icon={Bell}>Recent alerts</PanelHeading>
              {data.alerts.length ? (
                <ul className="mt-3 space-y-2">
                  {data.alerts.map((n) => (
                    <li key={n.id}>
                      <Link
                        to={n.link ?? '/app/notifications'}
                        className={`line-clamp-2 text-sm ${n.read_at ? 'text-ink-500' : 'font-semibold'}`}
                      >
                        {n.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-ink-500">No alerts yet.</p>
              )}
            </div>
            <Link
              to="/app/check"
              className="group flex items-center gap-4 rounded-2xl bg-night p-5 text-white shadow-card transition-transform duration-300 hover:-translate-y-0.5"
            >
              <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-white text-ink">
                <SearchCheck className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="font-semibold">Check a notice</p>
                <p className="text-sm text-white/70">Found something elsewhere? See if you can apply</p>
              </div>
              <ArrowRight className="ml-auto h-5 w-5 flex-none text-white/60" />
            </Link>
            <Link
              to="/app/cvs"
              className="card flex items-center gap-4 p-5 transition-transform duration-300 hover:-translate-y-0.5"
            >
              <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-ink text-white">
                <FileText className="h-5 w-5" aria-hidden />
              </span>
              <div>
                <p className="font-semibold">CV Builder</p>
                <p className="text-sm text-ink-500">Create, tailor and download your CVs</p>
              </div>
              <ArrowRight className="ml-auto h-5 w-5 text-ink-500" />
            </Link>
          </aside>
        </div>
      </div>
    </>
  );
}
