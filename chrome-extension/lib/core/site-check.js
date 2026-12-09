// Which websites may use a wallet's connect / approve requests (owner, 6 Dec 2026, 19:09;
// plans/decision-dex-only-our-site-1206.md). Built into each release, never downloaded.
//  - checked: https://parano1dworld.com, https://noidium.com and their subdomains, matched exactly;
//  - never: http, bare IP addresses, look-alikes of the two checked sites;
//  - any other https site: refused by default ("unchecked"); a person may turn one on only through the red-warning
//    flow (typed domain + code), which shows the "Unchecked site" band on every review.
// Same file in the extension (lib/core/site-check.js), checked equal by a test.
import { readsAs } from './token-safety.js';
export const CHECKED_SITES = Object.freeze(['parano1dworld.com', 'noidium.com']);
const dist = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/, IPV6 = /^\[[0-9a-f:.]+\]$/i;
/** { kind: 'checked' | 'unchecked' | 'never', host, base, reason? } for a site's origin. `dev` lets a local preview
 *  (127.0.0.1 / localhost) through as checked, only when the wallet page itself runs locally. */
export function siteStatus(origin, { dev = false } = {}) {
  let u; try { u = new URL(origin); } catch { return { kind: 'never', host: '', base: '', reason: 'not a website address' }; }
  const host = u.hostname.toLowerCase();
  if (dev && u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(host)) return { kind: 'checked', host, base: host };
  if (u.protocol !== 'https:') return { kind: 'never', host, base: host, reason: 'it is not a secure (https) site' };
  if (IPV4.test(host) || IPV6.test(host) || host.includes(':')) return { kind: 'never', host, base: host, reason: 'it is a bare IP address, not a named site' };
  if (/(^|\.)xn--/.test(host)) return { kind: 'never', host, base: host, reason: 'it uses look-alike characters' };
  for (const c of CHECKED_SITES) if (host === c || host.endsWith('.' + c)) return { kind: 'checked', host, base: c };
  const parts = host.split('.'), base = parts.slice(-2).join('.');
  // Look-alikes: any label (or the whole name without dots and hyphens) that reads like one of the checked names.
  const names = CHECKED_SITES.map(c => readsAs(c.split('.')[0]));
  const labels = [...parts.slice(0, -1), parts.join('')].map(l => readsAs(l));
  if (labels.some(l => names.some(n => l === n || (l.length >= 5 && dist(l, n) <= 2) || (l.length >= 6 && (l.includes(n) || n.includes(l)) && Math.abs(l.length - n.length) <= 3))))
    return { kind: 'never', host, base, reason: 'its name imitates Parano1d World or Noidium' };
  return { kind: 'unchecked', host, base };
}
export const CHECKED_LINE = 'Checked by Parano1d World: works with this wallet';
