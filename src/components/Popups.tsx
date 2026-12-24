import { Bell, CalendarClock, Info, ListChecks, Radar, X, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { pushState, turnOffPush, turnOnPush, type PushState } from '../lib/push';
import { Button, ErrorAlert, Toggle, useToast } from './ui';

type Item = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
};
type Reply = { notifications: Item[]; total: number; latest: string | null };

const ICONS: Record<string, LucideIcon> = {
  new_match: Radar,
  deadline: CalendarClock,
  follow_up: ListChecks,
};
const EVERY_MS = 60_000;
const SHOW_MS = 12_000;

/** What this browser has already shown, so a card never comes back after a reload or in a second tab. */
const seen = {
  key: (user: string) => `popups_seen:${user}`,
  get(user: string): string {
    const day = new Date(Date.now() - 86400_000).toISOString();
    try {
      return localStorage.getItem(this.key(user)) ?? day;
    } catch {
      return day;
    }
  },
  set(user: string, at: string) {
    try {
      localStorage.setItem(this.key(user), at);
    } catch {
      /* private mode: cards may repeat after a reload */
    }
  },
};

/** Pop-up cards for new alerts while the app is open. Checks each minute, and when the person comes back. */
export function Popups() {
  const { me, refresh } = useAuth();
  const user = me.user?.id;
  const nav = useNavigate();
  const { pathname } = useLocation();
  const onList = useRef(false);
  onList.current = pathname === '/app/notifications';
  const [cards, setCards] = useState<Item[]>([]);
  const [more, setMore] = useState(0);
  const [held, setHeld] = useState(false);
  const last = useRef('');

  const look = useCallback(async () => {
    if (!user || document.visibilityState !== 'visible') return;
    // The stored time covers other tabs; the one in memory covers browsers that store nothing.
    const stored = seen.get(user);
    const after = last.current > stored ? last.current : stored;
    const r = await api.get<Reply>(`/notifications/new?after=${encodeURIComponent(after)}`).catch(() => null);
    if (!r?.latest) return;
    last.current = r.latest;
    seen.set(user, r.latest);
    void refresh(); // the number on the bell
    if (onList.current) return; // already in front of them
    // Two at most, so they never cover the page on a phone.
    const shown = r.notifications.slice(0, 2);
    setCards(shown);
    setMore(r.total - shown.length);
  }, [user, refresh]);

  useEffect(() => {
    if (!user) return;
    const go = () => void look();
    const first = setTimeout(go, 1500); // let the page appear first
    const timer = setInterval(go, EVERY_MS);
    document.addEventListener('visibilitychange', go);
    navigator.serviceWorker?.addEventListener('message', go);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', go);
      navigator.serviceWorker?.removeEventListener('message', go);
    };
  }, [user, look]);

  useEffect(() => {
    if (!cards.length || held) return;
    const t = setTimeout(() => setCards([]), SHOW_MS);
    return () => clearTimeout(t);
  }, [cards, held]);

  const open = async (n: Item) => {
    setCards((x) => x.filter((c) => c.id !== n.id));
    nav(n.link ?? '/app/notifications');
    await api.post(`/notifications/${n.id}/read`).catch(() => undefined);
    void refresh();
  };

  return (
    <div
      role="status"
      aria-label="New alerts"
      className="no-print pointer-events-none fixed inset-x-4 top-[76px] z-50 flex flex-col gap-3 sm:left-auto sm:right-6 sm:w-[370px]"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {cards.map((n) => {
        const Icon = ICONS[n.kind] ?? Info;
        return (
          <div
            key={n.id}
            className="popup-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-white p-4 shadow-paper"
          >
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-ink text-white">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <button className="group min-w-0 flex-1 text-left" onClick={() => void open(n)}>
              <span className="line-clamp-2 text-[14.5px] font-semibold leading-snug group-hover:underline">
                {n.title}
              </span>
              <span className="mt-1 line-clamp-2 block text-[13px] leading-snug text-ink-500">{n.body}</span>
            </button>
            <button
              className="-mr-1 -mt-1 rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink"
              aria-label={`Close: ${n.title}`}
              onClick={() => setCards((x) => x.filter((c) => c.id !== n.id))}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
      {!!cards.length && more > 0 && (
        <button
          className="popup-in pointer-events-auto self-end rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white shadow-paper hover:bg-black"
          onClick={() => {
            setCards([]);
            nav('/app/notifications');
          }}
        >
          {more} more alert{more === 1 ? '' : 's'}
        </button>
      )}
    </div>
  );
}

function useDevicePush() {
  const toast = useToast();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    pushState()
      .then(setState)
      .catch(() => setState('unsupported'));
  }, []);
  const change = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const next = await (on ? turnOnPush() : turnOffPush());
      setState(next);
      if (on && next === 'on') toast('Pop-ups are on for this device');
      if (!on) toast('Pop-ups are off for this device', 'info');
    } catch (e) {
      setError(e);
      setState(await pushState().catch(() => 'unsupported' as const));
    } finally {
      setBusy(false);
    }
  };
  return { state, busy, error, change };
}

/** Settings: the switch for this device, or why it cannot be switched on. */
export function DevicePopupsToggle() {
  const { state, busy, error, change } = useDevicePush();
  if (!state) return null;
  const help: Record<PushState, string> = {
    on: 'Alerts pop up on this device even when Opportunity Radar is closed.',
    off: 'Alerts pop up on this device even when Opportunity Radar is closed. Your browser will ask for permission.',
    blocked:
      'Your browser is blocking pop-ups from this site. Allow notifications in the site settings, next to the web address, then reload this page.',
    unsupported:
      'This browser cannot show them. On an iPhone or iPad, use Share, then “Add to Home Screen”, and open Opportunity Radar from there.',
  };
  return (
    <div>
      {state === 'on' || state === 'off' ? (
        <Toggle
          label="Pop-ups on this device"
          description={
            busy
              ? state === 'on'
                ? 'Switching off…'
                : 'Switching on… The first time can take half a minute.'
              : help[state]
          }
          checked={busy ? state !== 'on' : state === 'on'}
          onChange={(v) => !busy && void change(v)}
        />
      ) : (
        <div>
          <p className="text-[15px] font-medium">Pop-ups on this device</p>
          <p className="text-sm text-ink-500">{help[state]}</p>
        </div>
      )}
      <ErrorAlert error={error} className="mt-3" />
    </div>
  );
}

/** A one-tap offer, shown only where pop-ups can be switched on and are not yet. */
export function DevicePopupsOffer({ className }: { className?: string }) {
  const { state, busy, error, change } = useDevicePush();
  if (state !== 'off') return null;
  return (
    <div className={className}>
      <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-ink text-white">
          <Bell className="h-5 w-5" aria-hidden />
        </span>
        <div className="flex-1">
          <p className="font-semibold">Never miss a deadline</p>
          <p className="text-sm text-ink-500">
            Get a pop-up on this device for new matches and deadlines, even when this page is closed.
          </p>
        </div>
        <Button loading={busy} className="flex-none" onClick={() => void change(true)}>
          Turn on pop-ups
        </Button>
      </div>
      <ErrorAlert error={error} className="mt-3" />
    </div>
  );
}
