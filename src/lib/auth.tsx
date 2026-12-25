import { clearDrafts } from './drafts';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Entitlements } from '../../shared/entitlements';
import { ApiError, api } from './api';
import { turnOffPush } from './push';

export type Me = {
  user: {
    id: string;
    email: string;
    name: string;
    role: 'user' | 'admin';
    /** False for accounts created with Google until a password is set. */
    has_password?: boolean;
    can_link_google?: boolean;
    timezone: string;
    onboarded_at: string | null;
    created_at: string;
  } | null;
  plan?: {
    code: string;
    name: string;
    entitlements: Entitlements;
    period_end: string | null;
    on_trial: boolean;
    trial_ends: string | null;
    read_only: boolean;
  };
  profiles?: Array<{ type: 'career' | 'academic' | 'business'; completeness: number }>;
  unread?: number;
};

type Ctx = { me: Me; loading: boolean; refresh: () => Promise<void>; signOut: () => Promise<void> };
const AuthContext = createContext<Ctx>({
  me: { user: null },
  loading: true,
  refresh: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>({ user: null });
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const next = await api.get<Me>('/auth/me');
      if (next.user) clearDrafts(next.user.id);
      setMe(next);
    } catch {
      setMe({ user: null });
    } finally {
      setLoading(false);
    }
  }, []);
  const signOut = useCallback(async () => {
    // While still signed in: this device must not show this person's alerts afterwards.
    await turnOffPush().catch(() => undefined);
    // Never look signed out while the session is still open on the server: on a shared computer the next person
    // could go on using it. Whoever calls this says that it failed.
    await api.post('/auth/signout').catch((e) => {
      if (!(e instanceof ApiError && e.status === 401)) throw e;
    });
    clearDrafts();
    setMe({ user: null });
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return <AuthContext.Provider value={{ me, loading, refresh, signOut }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
