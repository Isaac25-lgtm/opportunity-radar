import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { aboutIn, formatAmount, type Rates } from '../../shared/currency';
import { api } from './api';
import { useAuth } from './auth';

type Place = {
  currency: string;
  /** What we show without a choice: dollars, or for members the currency of the country in their profile. */
  automatic: string;
  source: 'chosen' | 'profile' | 'default';
  country: string | null;
  rates: Rates;
  as_of: string | null;
  signed_in?: boolean;
};
const DOLLARS: Place = {
  currency: 'USD',
  automatic: 'USD',
  country: null,
  source: 'default',
  rates: { USD: 1 },
  as_of: null,
};

/** A visitor's choice, on this device only. Signed-in people keep theirs with the account. */
const KEY = 'or-currency';
const stored = {
  get: () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (v: string | null) => {
    try {
      if (v) localStorage.setItem(KEY, v);
      else localStorage.removeItem(KEY);
    } catch {
      /* Private window: the choice lasts until the page is closed. */
    }
  },
};

type Money = Place & {
  /** "UGX 185,000,000 (about $49,900)": the stated amount first, then dollars or the currency the person picked. */
  stated: (amount: number, currency: string) => string;
  /** "about UGX 55,500", or null when the amount is already in that currency. */
  about: (amount: number, currency: string) => string | null;
  choose: (currency: string | null) => Promise<void>;
  reload: () => Promise<void>;
};
const MoneyContext = createContext<Money>({
  ...DOLLARS,
  stated: formatAmount,
  about: () => null,
  choose: async () => {},
  reload: async () => {},
});

export function MoneyProvider({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const userId = me.user?.id;
  const [place, setPlace] = useState<Place>(DOLLARS);
  const call = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++call.current;
    try {
      const p = await api.get<Place>('/public/money');
      if (mine !== call.current) return;
      // An account follows its own setting, never what somebody chose here while signed out.
      const own = p.signed_in ? null : stored.get();
      setPlace(p.source !== 'chosen' && own && p.rates[own] ? { ...p, currency: own, source: 'chosen' } : p);
    } catch {
      /* Dollars stay: that is what the prices are in. */
    }
  }, []);
  // At once, next to the sign-in check: the server knows who is asking. After that, on every sign-in or sign-out.
  const settled = useRef(false);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (loading) return;
    if (settled.current) {
      // Never leave the last person's currency on screen, even if the answer does not arrive.
      setPlace(DOLLARS);
      void reload();
    }
    settled.current = true;
  }, [loading, userId, reload]);

  const choose = useCallback(
    async (currency: string | null) => {
      if (userId) {
        await api.patch('/auth/me', { currency });
      } else stored.set(currency);
      call.current++;
      setPlace((p) => ({
        ...p,
        currency: currency ?? p.automatic,
        source: currency ? 'chosen' : 'default',
      }));
      if (!currency) await reload();
    },
    [userId, reload],
  );

  const value = useMemo<Money>(() => {
    const about = (amount: number, from: string) => aboutIn(amount, from, place.currency, place.rates);
    return {
      ...place,
      about,
      stated: (amount, from) => {
        const own = about(amount, from);
        return `${formatAmount(amount, from)}${own ? ` (${own})` : ''}`;
      },
      choose,
      reload,
    };
  }, [place, choose, reload]);
  return <MoneyContext.Provider value={value}>{children}</MoneyContext.Provider>;
}

export const useMoney = () => useContext(MoneyContext);
