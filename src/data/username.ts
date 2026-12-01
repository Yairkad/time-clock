/**
 * Usernames may be in Hebrew (or mixed). Sign-in uses an internal email, which must be ASCII,
 * so a non-ASCII username is stored as punycode ("xn--…", as in internationalized domain names).
 * English usernames stay exactly as before.
 */

const BASE = 36, TMIN = 1, TMAX = 26, SKEW = 38, DAMP = 700, INITIAL_BIAS = 72, INITIAL_N = 128;
const PREFIX = 'xn--';

function adapt(delta: number, numPoints: number, first: boolean): number {
  delta = first ? Math.floor(delta / DAMP) : delta >> 1;
  delta += Math.floor(delta / numPoints);
  let k = 0;
  while (delta > ((BASE - TMIN) * TMAX) >> 1) {
    delta = Math.floor(delta / (BASE - TMIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - TMIN + 1) * delta) / (delta + SKEW));
}
const digit = (d: number) => String.fromCharCode(d < 26 ? 97 + d : 22 + d); // a-z, 0-9
const value = (c: number) => (c >= 48 && c <= 57 ? c - 22 : c >= 97 && c <= 122 ? c - 97 : c >= 65 && c <= 90 ? c - 65 : BASE);

/** RFC 3492 encode (code points → ASCII). */
export function punyEncode(input: string): string {
  const cps = Array.from(input).map((c) => c.codePointAt(0)!);
  let out = cps.filter((c) => c < 128).map((c) => String.fromCharCode(c)).join('');
  const basic = out.length;
  let h = basic;
  if (basic) out += '-';
  let n = INITIAL_N, delta = 0, bias = INITIAL_BIAS;
  while (h < cps.length) {
    const m = Math.min(...cps.filter((c) => c >= n));
    delta += (m - n) * (h + 1);
    n = m;
    for (const c of cps) {
      if (c < n) delta++;
      if (c === n) {
        let q = delta;
        for (let k = BASE; ; k += BASE) {
          const t = k <= bias ? TMIN : k >= bias + TMAX ? TMAX : k - bias;
          if (q < t) break;
          out += digit(t + ((q - t) % (BASE - t)));
          q = Math.floor((q - t) / (BASE - t));
        }
        out += digit(q);
        bias = adapt(delta, h + 1, h === basic);
        delta = 0;
        h++;
      }
    }
    delta++;
    n++;
  }
  return out;
}

/** RFC 3492 decode (ASCII → code points). Throws on invalid input. */
export function punyDecode(input: string): string {
  const cps: number[] = [];
  const b = input.lastIndexOf('-');
  for (let j = 0; j < Math.max(b, 0); j++) cps.push(input.charCodeAt(j));
  let n = INITIAL_N, i = 0, bias = INITIAL_BIAS;
  for (let idx = b > 0 ? b + 1 : 0; idx < input.length; ) {
    const old = i;
    for (let w = 1, k = BASE; ; k += BASE) {
      if (idx >= input.length) throw new Error('bad punycode');
      const d = value(input.charCodeAt(idx++));
      if (d >= BASE) throw new Error('bad punycode');
      i += d * w;
      const t = k <= bias ? TMIN : k >= bias + TMAX ? TMAX : k - bias;
      if (d < t) break;
      w *= BASE - t;
    }
    bias = adapt(i - old, cps.length + 1, old === 0);
    n += Math.floor(i / (cps.length + 1));
    i %= cps.length + 1;
    cps.splice(i++, 0, n);
  }
  return String.fromCodePoint(...cps);
}

const ASCII_RE = /^[a-z0-9][a-z0-9._-]{1,29}$/;
/** Hebrew or English letters, digits, space, . _ - */
const ANY_RE = /^[\p{Script=Hebrew}a-z0-9][\p{Script=Hebrew}a-z0-9 ._-]{1,29}$/u;

/** Trim, lowercase English, single spaces. */
export const normalizeUsername = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');

/** The ASCII local part used for sign-in. */
export function usernameToLocal(input: string): string {
  const v = normalizeUsername(input);
  if (v.startsWith(PREFIX)) throw new Error('שם משתמש לא תקין');
  if (ASCII_RE.test(v)) return v;
  if (!ANY_RE.test(v)) throw new Error('שם משתמש: 2–30 תווים — אותיות בעברית או באנגלית, ספרות, רווח או . _ -');
  // Spaces become "_" (so "דנה כהן" and "דנה_כהן" are the same name).
  const local = PREFIX + punyEncode(v.replace(/ /g, '_'));
  if (local.length > 60) throw new Error('שם המשתמש ארוך מדי');
  return local;
}

/** How a username is shown (decodes "xn--…"). */
export function prettyUsername(local: string | null | undefined): string {
  if (!local) return '';
  const u = local.split('@')[0];
  if (!u.startsWith(PREFIX)) return u;
  try {
    return punyDecode(u.slice(PREFIX.length)).replace(/_/g, ' ');
  } catch {
    return u;
  }
}

/** A username suggestion from a full name ("דנה כהן" → "דנה כהן"). */
export function suggestUsername(name: string): string {
  return normalizeUsername(name).replace(/[^\p{Script=Hebrew}a-z0-9 ._-]/gu, '').slice(0, 30).trim();
}
