/** Invite links: https://…/time-clock/#join/<CODE> keep the code until the user can join. */
const KEY = 'tc-invite-code';
export const WEB_URL = 'https://yairkad.github.io/time-clock/';
export const APK_URL = 'https://github.com/Yairkad/time-clock/releases/latest/download/time-clock.apk';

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
