/**
 * Text kept in this browser tab only: the chat with the assistant and the notice being checked. It is stored apart for
 * each person and removed at sign-out, so the next person on a shared computer does not see it.
 */
const PREFIX = 'or-draft:';
const key = (what: string, user?: string) => `${PREFIX}${user ?? 'guest'}:${what}`;

export function readDraft(what: string, user?: string): string {
  try {
    return sessionStorage.getItem(key(what, user)) ?? '';
  } catch {
    return ''; // private mode: nothing is kept
  }
}

export function saveDraft(what: string, user: string | undefined, text: string) {
  try {
    if (text) sessionStorage.setItem(key(what, user), text);
    else sessionStorage.removeItem(key(what, user));
  } catch {
    /* private mode, or the tab's storage is full: simply not kept */
  }
}

/** Remove what other people left in this tab. Without a user: everything. */
export function clearDrafts(user?: string) {
  try {
    const mine = user && `${PREFIX}${user}:`;
    for (const k of Object.keys(sessionStorage)) {
      if (k.startsWith(`${PREFIX}guest:`) && user) continue;
      // The last two are how older versions of the site named them.
      if (
        (k.startsWith(PREFIX) && !(mine && k.startsWith(mine))) ||
        k === 'or-check-draft' ||
        k === 'or-assistant-chat'
      )
        sessionStorage.removeItem(k);
    }
  } catch {
    /* nothing kept, nothing to remove */
  }
}
