import { api } from './api';

/** Pop-ups on this device. "unsupported" also covers iPhones until the site is on the Home Screen. */
export type PushState = 'unsupported' | 'blocked' | 'on' | 'off';

const supported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

async function current(): Promise<PushSubscription | null> {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}

function keyBytes(s: string) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Must start from a click: browsers only ask for permission then. */
export async function turnOnPush(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const reg = await navigator.serviceWorker.ready;
  const { public_key } = await api.get<{ public_key: string }>('/notifications/push');
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(public_key) };
  const sub = await reg.pushManager.subscribe(options).catch(async () => {
    // Left over from an older key: drop it and ask again.
    await (await reg.pushManager.getSubscription())?.unsubscribe();
    return reg.pushManager.subscribe(options).catch(() => {
      throw new Error(
        'Your browser could not switch pop-ups on. Check that notifications are allowed, then try again.',
      );
    });
  });
  const { endpoint, keys } = sub.toJSON();
  try {
    await api.post('/notifications/push', { endpoint, keys });
  } catch (e) {
    await sub.unsubscribe();
    throw e;
  }
  return 'on';
}

/** Also used when signing out, so the next person on a shared computer never sees this person's alerts. */
export async function turnOffPush(): Promise<PushState> {
  const sub = await current();
  if (sub) {
    await api.post('/notifications/push/remove', { endpoint: sub.endpoint }).catch(() => undefined);
    await sub.unsubscribe();
  }
  return pushState();
}
