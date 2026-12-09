// Banned regions (owner, 6 Dec 2026; plans/decision-dex-only-our-site-1206.md). The same lists as deploy/regions.json
// (a test checks they are equal). A = sanctioned: nothing works. B = crypto trading banned locally: no trading or trade
// signing. Nothing about anyone's country is stored, logged or looked up: the website uses the country Cloudflare
// attaches to the request; the Desktop Wallet and extension use only the computer's own region setting.
export const REGIONS = Object.freeze({
  A: { countries: ['CU', 'IR', 'KP', 'SY'], regions: ['UA-43', 'UA-40', 'UA-14', 'UA-09'] },
  B: { countries: ['CN', 'DZ', 'BD', 'EG', 'MA', 'IQ', 'NP', 'QA', 'TN', 'AF'], regions: [] },
  // C: US states with their own crypto licence (NY BitLicense, CA DFAL, LA, IL): trading off until the lawyer clears each.
  C: { countries: [], regions: ['US-NY', 'US-CA', 'US-LA', 'US-IL'] },
});
/** 'A', 'B', 'C' or null for a country code (and, optionally, its ISO 3166-2 subdivision code like 43 or UA-43). */
export function regionList(country, region) {
  const c = String(country || '').toUpperCase(), r = region ? String(region).toUpperCase() : '', full = r.includes('-') ? r : c + '-' + r;
  for (const k of ['A', 'B', 'C']) if (REGIONS[k].countries.includes(c) || (r && REGIONS[k].regions.includes(full))) return k;
  return null;
}
/** The computer's own region setting (the browser's locale), never an IP lookup. '' when the locale has no region. */
export function settingRegion() {
  try { const loc = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale); const r = loc.maximize().region; return r && /^[A-Z]{2}$/.test(r) ? r : ''; } catch { return ''; }
}
/** True when trading and trade signing must be off on this computer (its region setting is in list A or B). */
export const tradeBlockedHere = () => regionList(settingRegion()) !== null;
export const TRADE_OFF_TEXT = "Trading isn't available in your region.";
export const TRADE_OFF_STATE_TEXT = "Trading isn't available in your state yet.";
