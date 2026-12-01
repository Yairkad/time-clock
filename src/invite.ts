/** Invite links: https://…/time-clock/#join/<CODE> keep the code until the user can join. */
const KEY = 'tc-invite-code';
export const WEB_URL = 'https://yairkad.github.io/time-clock/';
export const APK_URL = 'https://github.com/Yairkad/time-clock/releases/latest/download/time-clock.apk';

/** Finds a join code ("ABC-1234", also without the dash) inside any text, e.g. a whole pasted message. */
export function extractCode(text: string): string | null {
  const m = text.toUpperCase().match(/\b([A-Z0-9]{3})-?(\d{4})\b/);
  return m ? `${m[1]}-${m[2]}` : null;
}

/** Opens the installed Android app on the join screen (Chrome "intent:" link; falls back to the site). */
export const appInviteLink = (code: string) =>
  `intent://join/${encodeURIComponent(code)}#Intent;scheme=timeclock;package=il.timeclock.app;S.browser_fallback_url=${encodeURIComponent(inviteLink(code))};end`;

export const inviteLink = (code: string) => `${WEB_URL}#join/${encodeURIComponent(code)}`;

/** Saves the code from a "#join/<code>" hash; returns true when the hash was an invite. */
export function captureInvite(hash = location.hash): boolean {
  const m = decodeURIComponent(hash.replace(/^#/, '')).match(/^join\/([A-Za-z0-9-]+)/);
  if (!m) return false;
  localStorage.setItem(KEY, m[1].toUpperCase());
  return true;
}

export const peekInviteCode = () => localStorage.getItem(KEY) ?? '';

/** Returns the saved code once. */
export function takeInviteCode(): string {
  const c = peekInviteCode();
  if (c) localStorage.removeItem(KEY);
  return c;
}

/** Saves a code that arrived by a deep link (timeclock://join/<code>). */
export function captureInviteCode(code: string) {
  const c = extractCode(code);
  if (c) localStorage.setItem(KEY, c);
  return c;
}
