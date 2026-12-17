// Service worker.
// 1. Stores the linked website wallets (public data only) received from the Parano1d World site.
// 2. Wallet connector: websites call window.parano1d (inpage.js → bridge.js → here). This checks every request
//    (allowed method, top-level https page, the origin Chrome reports, size), keeps the list of sites you
//    connected and which public addresses each may see, and opens the approval window for anything that shares
//    data or needs a signature. It never touches keys: the vault lives only in the extension's own pages.
import { allowedSite, cleanAccounts, siteOrigin, cleanRpc, RPC_ERR, CHAIN_ID, ADDR } from './common.js';
import { SITE_TRADES } from './config.js';
import { siteStatus } from './lib/core/site-check.js';
import { tradeBlockedHere, TRADE_OFF_TEXT } from './lib/core/regions.js';
import { SITE } from './config.js';
import { approvalOk, reviewDigest } from './lib/core/payment-approval.js';
import { getSealed, setSealed } from './lib/sealed-local.js';
const DEV = (chrome.runtime.getManifest().host_permissions || []).some(h => h.startsWith('http://127.0.0.1'));

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
chrome.runtime.onInstalled.addListener(() => { chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {}); });

const err = k => ({ error: { code: RPC_ERR[k][0], message: RPC_ERR[k][1] } });
const sites = async () => (await chrome.storage.local.get('sites')).sites || {};
const tabsOf = new Map(); // origin -> Set(tabId), for accountsChanged events
const pending = new Map(); // req -> { origin, method, params, tabId, resolve, windowId }
// Trades this extension sent and the chain hasn't confirmed yet: reported as "pending" in balanceState (what was paid
// plus the fee), so a site never offers the same coins twice. Cleared once the node sees the transaction, or after 30 min.
// What this wallet approved (14 Dec, compact history like iOS 99): swaps and stakes are shown by what was asked for,
// next to our node's NOID amounts. Only the request's own fields are kept: never a key, PIN or anything signed.
const J_MAX = 300, HEX64 = /^[0-9a-f]{64}$/, DIG20 = /^\d{1,20}$/;
async function journalAdd(owner, txid, q, origin, prior = null) {
  if (typeof owner !== 'string' || !HEX64.test(txid) || !q || typeof q !== 'object') return;
  let e = null;
  if (q.action === 'trade' && HEX64.test(q.asset_id || '') && DIG20.test(String(q.gross_input)) && DIG20.test(String(q.minimum_output)))
    e = q.buy ? { kind: 'swap', paidAsset: null, paid: String(q.gross_input), gotAsset: q.asset_id, minimum: String(q.minimum_output),
        ...(prior && DIG20.test(prior.units) && Number.isSafeInteger(prior.height) ? { priorUnits: prior.units, priorHeight: prior.height } : {}) }
      : { kind: 'swap', paidAsset: q.asset_id, paid: String(q.gross_input), gotAsset: null, minimum: String(q.minimum_output) };
  else if (q.action === 'lock_token' && HEX64.test(q.asset_id || '') && DIG20.test(String(q.units)) && Number.isSafeInteger(q.unlock_height))
    e = { kind: 'stake', asset: q.asset_id, units: String(q.units), unlockHeight: q.unlock_height };
  else if (typeof q.action === 'string' && /^[a-z_]{1,24}$/.test(q.action)) e = { kind: 'token', action: q.action };
  if (!e) return;
  let host = ''; try { host = new URL(origin).host; } catch {}
  const { journal = [] } = await chrome.storage.local.get('journal');
  journal.unshift({ ...e, txid, owner, at: Date.now(), by: host.slice(0, 80) });
  await chrome.storage.local.set({ journal: journal.filter((x, i, a) => a.findIndex(y => y.txid === x.txid) === i).slice(0, J_MAX) });
}
// A buy keeps the token's total held right before signing (staked outputs included), so history can later show the
// exact amount received from the verified balance (16 Dec, design notes). Only a complete read counts.
async function priorHeld(owner, rq) {
  if (!rq || rq.action !== 'trade' || !rq.buy || !HEX64.test(rq.asset_id || '')) return null;
  try { const hd = await api('/api/explorer/holdings?id=' + owner);
    if (!Array.isArray(hd.assets) || hd.more || hd.unreadable || !Number.isSafeInteger(hd.height)) return null;
    const t = hd.assets.find(x => x?.assetId === rq.asset_id);
    return (t ? DIG20.test(String(t.units)) : hd.assets.length < 40) ? { units: t ? String(t.units) : '0', height: hd.height } : null; } catch { return null; }
}
async function addPending(owner, txid, spent) {
  const { sitePending = [] } = await chrome.storage.local.get('sitePending');
  sitePending.push({ owner, txid, spent, at: Date.now() }); await chrome.storage.local.set({ sitePending: sitePending.slice(-40) });
}
async function openPending(owner) {
  const { sitePending = [] } = await chrome.storage.local.get('sitePending'); const keep = [];
  for (const x of sitePending) {
    if (Date.now() - x.at > 30 * 60_000) continue;
    if (x.owner === owner && keep.filter(k => k.owner === owner).length < 8) { try { const t = await api('/api/explorer/tx?id=' + x.txid); if (Number.isSafeInteger(t?.height ?? t?.tx?.height)) continue; } catch {} }
    keep.push(x);
  }
  await chrome.storage.local.set({ sitePending: keep }); return keep.filter(x => x.owner === owner);
}

async function notify(origin, event, data) { for (const t of tabsOf.get(origin) || []) chrome.tabs.sendMessage(t, { type: 'p1w-event', event, data }).catch(() => {}); }

const uncheckedReq = new Set(); // origins whose current request came from a person-approved unchecked site
async function approval(origin, method, params, tabId, extra = {}) {
  if (!extra.unchecked && uncheckedReq.has(origin)) extra = { ...extra, unchecked: true };
  for (const p of pending.values()) if (p.origin === origin) return err('pending');
  const req = crypto.randomUUID();
  return new Promise(resolve => {
    pending.set(req, { origin, method, params, tabId, resolve, windowId: null, ...extra });
    chrome.windows.create({ url: chrome.runtime.getURL(`approve.html?req=${req}`), type: 'popup', width: 400, height: 660, focused: true })
      .then(w => { const p = pending.get(req); if (p) p.windowId = w.id; })
      .catch(() => { pending.delete(req); resolve(err('rejected')); });
  });
}
chrome.windows.onRemoved.addListener(id => { for (const [req, p] of pending) if (p.windowId === id) { pending.delete(req); p.resolve(err('rejected')); } });

async function api(path) {
  const r = await fetch(SITE + path, { redirect: 'error', credentials: 'omit', cache: 'no-store', headers: { accept: 'application/json' } });
  const j = await r.json().catch(() => null); if (!r.ok || !j?.ok) throw new Error('Wallet data unavailable'); return j;
}

// ---- Market order alerts (owner decision 1 Dec 2026): a badge with how many orders need you, and a notification for
// new orders, replies, shipping and delivery. Read-only key from the market account page; checked every 5 minutes.
const ALERTS = 'p1w-alerts';
async function alertsBase() { const { site } = await chrome.storage.local.get('site'); return site && allowedSite(site, DEV ? ['dev'] : []) ? site : SITE; }
export async function checkAlerts(fetchImpl = fetch) {
  const alerts = await getSealed('alerts'); if (!alerts?.token) { chrome.action.setBadgeText({ text: '' }).catch(() => {}); return null; }
  let r, j; try { r = await fetchImpl((await alertsBase()) + '/api/stores/alerts/feed?since=' + (alerts.since || 0), { credentials: 'omit', cache: 'no-store', headers: { accept: 'application/json', authorization: 'Bearer ' + alerts.token } }); j = await r.json().catch(() => null); } catch { return null; }
  if (r.status === 401 || j?.revoked) { await chrome.storage.local.remove('alerts'); chrome.action.setBadgeText({ text: '' }).catch(() => {}); return null; }
  if (!j?.ok) return null;
  const n = (j.needs?.buyer || 0) + (j.needs?.seller || 0);
  chrome.action.setBadgeBackgroundColor?.({ color: '#1f9d5c' }).catch?.(() => {}); chrome.action.setBadgeText({ text: n ? String(Math.min(n, 99)) : '' }).catch(() => {});
  const seen = new Set(alerts.seen || []), fresh = (j.events || []).filter(e => !seen.has(String(e.id))).slice(0, 5);
  if (alerts.since) for (const e of fresh) chrome.notifications?.create('p1wo:' + String(e.orderId).replace(/[^A-Za-z0-9]/g, '') + ':' + e.id, { type: 'basic', iconUrl: 'icons/icon128.png', title: String(e.label || 'Order update').slice(0, 60), message: String(e.title || '').slice(0, 120), priority: 1 });
  await setSealed('alerts', { ...alerts, since: j.at || Date.now(), needs: n, items: (j.items || []).slice(0, 10), seen: [...(j.events || []).map(e => String(e.id)), ...seen].slice(0, 200), checkedAt: Date.now() });
  return j;
}
chrome.alarms?.onAlarm.addListener(a => { if (a.name === ALERTS) checkAlerts(); });
chrome.notifications?.onClicked.addListener(async id => { const m = /^p1wo:([A-Za-z0-9]{6,24}):/.exec(id); if (!m) return; chrome.tabs.create({ url: (await alertsBase()) + '/#Stores/o/' + m[1] }); chrome.notifications.clear(id); });
chrome.runtime.onStartup?.addListener(() => getSealed('alerts').then(alerts => { if (alerts?.token) chrome.alarms?.create(ALERTS, { periodInMinutes: 5 }); checkAlerts(); }));

async function rpc(msg, sender) {
  const origin = siteOrigin(sender, DEV); if (!origin) return err('origin');
  const c = cleanRpc(msg); if (c.error) return err(c.error);
  // Checked sites only (6 Dec 2026): parano1dworld.com and noidium.com; look-alikes, http and IP addresses
  // never; other sites stay refused until the person turns them on through the red-warning flow.
  if (c.method !== 'p1w_chainId') { const st = siteStatus(origin, { dev: DEV });
    if (st.kind === 'never') return { error: { code: 4100, message: `This wallet never connects to ${st.host}: ${st.reason}.` } };
    if (st.kind === 'unchecked') {
      const { uncheckedOk = {} } = await chrome.storage.local.get('uncheckedOk'), e = uncheckedOk[origin], live = e && Date.now() - e.last <= 24 * 60 * 60e3;
      if (c.method === 'p1w_disconnect' || (e && !live)) { delete uncheckedOk[origin]; await chrome.storage.local.set({ uncheckedOk }); }
      if (live && c.method !== 'p1w_disconnect') { uncheckedOk[origin] = { ...e, last: Date.now() }; await chrome.storage.local.set({ uncheckedOk }); }
      else if (c.method === 'p1w_requestAccounts') { const all = await sites(); if (all[origin]) { delete all[origin]; await chrome.storage.local.set({ sites: all }); } return approval(origin, c.method, c.params, sender.tab?.id, { unchecked: true, gate: { host: st.host, base: st.base } }); }
      else if (c.method !== 'p1w_disconnect') return { error: { code: 4100, message: `${st.host} isn't on this wallet's checked list (Parano1d World and Noidium). Connect it first.` } };
      uncheckedReq.add(origin);
    } }
  // Banned regions (this computer's region setting; never an IP lookup): no trade signing.
  if (['p1w_nativeRequest', 'p1w_signTransaction', 'p1w_sendTransaction'].includes(c.method) && tradeBlockedHere()) return { error: { code: 4900, message: TRADE_OFF_TEXT } };
  if (sender.tab?.id !== undefined) { if (!tabsOf.has(origin)) tabsOf.set(origin, new Set()); tabsOf.get(origin).add(sender.tab.id); }
  const all = await sites(), site = all[origin], allowed = site?.accounts || [];
  switch (c.method) {
    case 'p1w_chainId': return { result: CHAIN_ID };
    case 'p1w_accounts': return { result: allowed };
    case 'p1w_requestAccounts': return allowed.length ? { result: allowed } : approval(origin, c.method, c.params, sender.tab?.id);
    case 'p1w_disconnect': { delete all[origin]; await chrome.storage.local.set({ sites: all }); notify(origin, 'accountsChanged', []); return { result: true }; }
    case 'p1w_getBalance': case 'p1w_getAssets': {
      if (!allowed.includes(c.params[0])) return err('unauthorized');
      try {
        if (c.method === 'p1w_getBalance') { const r = await api('/api/explorer/address?id=' + c.params[0]); return { result: { address: c.params[0], balanceMicro: r.balanceMicro, provenance: r.balanceProvenance } }; }
        const r = await api('/api/explorer/holdings?id=' + c.params[0]); return { result: { address: c.params[0], height: r.height ?? null, assets: r.assets || [] } };
      } catch (e) { return { error: { code: 4900, message: e.message } }; }
    }
    case 'p1w_balanceState': { // the shared standard's balance call (Noidium): public data for a connected address
      if (!allowed.includes(c.params[0])) return err('unauthorized');
      try { const r = await api('/api/explorer/address?id=' + c.params[0]); const b = /^\d{1,30}$/.test(String(r.balanceMicro)) ? String(r.balanceMicro) : null; if (b === null) throw new Error('Balance unavailable');
        const lk = /^\d{1,30}$/.test(String(r.lockedMicro ?? '')) ? BigInt(r.lockedMicro) : null, sp = lk === null ? b : String(BigInt(b) > lk ? BigInt(b) - lk : 0n);
        // stale: not checked by our node, or the locked amount is unknown, so "spendable" may be too high. The wallet's own review decides.
        const pend = await openPending(c.params[0]), pAmt = pend.reduce((t, x) => t + BigInt(x.spent), 0n), spendable = BigInt(sp) > pAmt ? String(BigInt(sp) - pAmt) : '0';
        return { result: { address: c.params[0], total: b, spendable, pending: String(pAmt), pendingTxs: pend.length, readyAtBlock: null, stale: r.balanceProvenance !== 'node-verified' || lk === null } }; }
      catch (e) { return { error: { code: 4900, message: e.message } }; }
    }
    case 'p1w_nativeRequest': { // a trade or NFT action from a connected site: prepared, decoded and signed only in the approval window
      if (!allowed.length) return err('unauthorized');
      const { siteSigning = {} } = await chrome.storage.local.get('siteSigning');
      // Checked sites (parano1dworld.com, noidium.com) may ask for trades without a separate switch; others need it.
      if (SITE_TRADES !== true || (siteSigning[origin] !== true && siteStatus(origin, { dev: DEV }).kind !== 'checked')) return err('off');
      const prior = await priorHeld(allowed[0], c.params[0].request);
      return approval(origin, c.method, [{ request: c.params[0].request, owner: allowed[0] }], sender.tab?.id, prior ? { prior } : {});
    }
    default: // signing: only for a connected address, and always through the approval window
      if (!allowed.length) return err('unauthorized');
      if (c.method === 'p1w_signMessage' && !allowed.includes(c.params[0].address)) return err('unauthorized');
      return approval(origin, c.method, c.params, sender.tab?.id);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Website wallet link (public addresses) from the Parano1d World site's content script.
  if (msg?.type === 'link' && sender.tab && sender.id === chrome.runtime.id) {
    const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
    if (!allowedSite(origin, DEV ? ['dev'] : [])) { reply({ ok: false, error: 'This site is not Parano1d World' }); return; }
    const accounts = cleanAccounts(msg.accounts);
    if (!accounts.length) { reply({ ok: false, error: 'No wallets received' }); return; }
    const ap = msg.appearance && ['system', 'dark', 'light', 'terminal', 'cyber', 'world'].includes(msg.appearance.theme) ? { theme: msg.appearance.theme, paranoid: msg.appearance.paranoid === true } : null;
    chrome.storage.local.set({ site: origin, accounts, active: accounts[0].address, linkedAt: Date.now(), ...(ap ? { appearance: ap } : {}) }).then(() => reply({ ok: true, count: accounts.length }));
    return true;
  }
  // Market order alerts key from the market account page (read-only; the owner pressed the button there).
  if (msg?.type === 'alerts-link' && sender.tab && sender.id === chrome.runtime.id) {
    const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
    if (!allowedSite(origin, DEV ? ['dev'] : []) || typeof msg.token !== 'string' || !/^p1wa_[A-Za-z0-9_-]{40,64}$/.test(msg.token)) { reply({ ok: false }); return; }
    setSealed('alerts', { token: msg.token, since: 0, seen: [], linkedAt: Date.now() }).then(() => { chrome.alarms?.create(ALERTS, { periodInMinutes: 5, delayInMinutes: 0.1 }); checkAlerts(); reply({ ok: true }); });
    return true;
  }
  if (msg?.type === 'p1w-alerts-off' && sender.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL(''))) { chrome.storage.local.remove('alerts').then(() => { chrome.alarms?.clear(ALERTS); chrome.action.setBadgeText({ text: '' }).catch(() => {}); reply(true); }); return true; }
  // Connector requests from websites (via bridge.js).
  if (msg?.type === 'p1w-rpc' && sender.id === chrome.runtime.id && sender.tab) { rpc(msg, sender).then(reply, () => reply(err('rejected'))); return true; }
  // The approval window (an extension page) reads its request and sends the decision.
  const fromExt = sender.id === chrome.runtime.id && (sender.url || '').startsWith(chrome.runtime.getURL('')); // the extension's own pages only (the approval window is a tab)
  // A NOID payment started in this wallet's own popup (owner, 14 Dec): it opens the same approval window as site
  // requests. The window plans it with our node's data, checks it with the engine and signs only after the PIN.
  if (msg?.type === 'p1w-own-pay' && fromExt) {
    const amt = String(msg.amount || ''), ok = ADDR.test(String(msg.owner || '')) && ADDR.test(String(msg.to || '')) && msg.to !== msg.owner && /^\d{1,12}(\.\d{1,6})?$/.test(amt) && /[1-9]/.test(amt);
    if (!ok) { reply({ ok: false, error: 'This payment is not complete.' }); return; }
    const own = chrome.runtime.getURL('').replace(/\/$/, '');
    if ([...pending.values()].some(p => p.origin === own)) { reply({ ok: false, error: 'A payment is already waiting in the signing window.' }); return; }
    approval(own, 'p1w_ownPayment', [{ owner: msg.owner, to: msg.to, amount: amt }], null);
    reply({ ok: true }); return;
  }
  if (msg?.type === 'p1w-approval-get' && fromExt) { const p = pending.get(msg.req); reply(p ? { origin: p.origin, method: p.method, params: p.params, unchecked: p.unchecked === true, gate: p.gate || null } : null); return; }
  if (msg?.type === 'p1w-approval-decide' && fromExt) {
    const p = pending.get(msg.req); if (!p) { reply(false); return; }
    pending.delete(msg.req);
    (async () => {
      if (!msg.approve) p.resolve(err(msg.locked ? 'locked' : 'rejected'));
      else if (p.method === 'p1w_requestAccounts') {
        const accounts = (Array.isArray(msg.accounts) ? msg.accounts : []).filter(a => ADDR.test(a)).slice(0, 12);
        if (!accounts.length) p.resolve(err('rejected'));
        else { if (p.gate) { if (msg.typed !== p.gate.base) { p.resolve(err('rejected')); return; } const { uncheckedOk = {} } = await chrome.storage.local.get('uncheckedOk'); uncheckedOk[p.origin] = { at: Date.now(), last: Date.now() }; await chrome.storage.local.set({ uncheckedOk }); }
          const all = await sites(); all[p.origin] = { accounts, at: Date.now() }; await chrome.storage.local.set({ sites: all }); p.resolve({ result: accounts }); notify(p.origin, 'accountsChanged', accounts); }
      } else if (p.method === 'p1w_ownPayment') {
        // Signed and submitted in the window; it reports the transaction id and what left the wallet (amount + fee).
        if (typeof msg.txid === 'string' && /^[0-9a-f]{64}$/.test(msg.txid)) { const spent = /^\d{1,20}$/.test(String(msg.spentMicro || '')) ? String(msg.spentMicro) : '0';
          await addPending(p.params[0].owner, msg.txid, spent); p.resolve({ result: { txid: msg.txid } }); }
        else p.resolve(err('rejected'));
      } else if (p.method === 'p1w_nativeRequest') {
        // The approval window prepared, decoded, PIN-authorized and submitted it; it reports only the transaction id.
        if (typeof msg.txid === 'string' && /^[0-9a-f]{64}$/.test(msg.txid)) {
          const owner = p.params?.[0]?.owner, spent = /^\d{1,20}$/.test(String(msg.spentMicro || '')) ? String(msg.spentMicro) : '0';
          if (typeof owner === 'string') await addPending(owner, msg.txid, spent);
          await journalAdd(owner, msg.txid, p.params?.[0]?.request, p.origin, p.prior || null);
          p.resolve({ result: { txid: msg.txid } }); notify(p.origin, 'balanceChanged', null); }
        else p.resolve(err('rejected'));
      } else {
        // Fail closed (audit 176): an approval from the extension window must carry the exact recipient, amount and
        // review digest it showed, plus its source; anything missing or different is refused and nothing is signed.
        const q = p.params?.[0] || {}, pay = p.method === 'p1w_sendTransaction' || p.method === 'p1w_signTransaction';
        const expected = pay ? { to: q.to, amount: q.amount, digest: await reviewDigest({ to: q.to, amount: q.amount }) } : null;
        if (!expected || !approvalOk(msg.review, expected)) p.resolve(err('rejected'));
        else p.resolve(err('locked')); // signing is locked until the release checks pass
      }
      if (p.windowId) chrome.windows.remove(p.windowId).catch(() => {});
      reply(true);
    })();
    return true;
  }
  // Settings: disconnect a site from inside the extension.
  // Settings: switch which wallet(s) a connected site sees (public addresses only; the site is told).
  if (msg?.type === 'p1w-set-site-accounts' && fromExt && typeof msg.origin === 'string' && Array.isArray(msg.accounts) && msg.accounts.length && msg.accounts.length <= 12 && msg.accounts.every(a => typeof a === 'string' && /^o1[a-z0-9]{20,120}$/.test(a))) {
    sites().then(async all => { if (!all[msg.origin]) return reply(false); all[msg.origin] = { ...all[msg.origin], accounts: msg.accounts, at: all[msg.origin].at }; await chrome.storage.local.set({ sites: all }); notify(msg.origin, 'accountsChanged', msg.accounts); reply(true); }); return true;
  }
  // Settings: allow or stop trade approvals for one connected site (off unless the owner turns it on).
  if (msg?.type === 'p1w-site-signing' && fromExt && SITE_TRADES === true && typeof msg.origin === 'string') {
    // Only for a site that is already connected (its origin came from the browser when it connected).
    Promise.all([sites(), chrome.storage.local.get('siteSigning')]).then(async ([all, { siteSigning = {} }]) => { if (!all[msg.origin]) return reply(false); if (msg.on === true) siteSigning[msg.origin] = true; else delete siteSigning[msg.origin]; await chrome.storage.local.set({ siteSigning }); reply(true); }); return true;
  }
  if (msg?.type === 'p1w-disconnect' && fromExt && typeof msg.origin === 'string') { sites().then(async all => { delete all[msg.origin]; const { siteSigning = {} } = await chrome.storage.local.get('siteSigning'); delete siteSigning[msg.origin]; await chrome.storage.local.set({ sites: all, siteSigning }); notify(msg.origin, 'accountsChanged', []); reply(true); }); return true; }
});
