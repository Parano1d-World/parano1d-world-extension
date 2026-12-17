// Approval window for website requests (connect, sign). Shows the site's real address (from Chrome, not the
// page), what it will be able to see, and asks you. Keys stay here: sites only ever get public addresses.
import { startI18n } from './i18n.js';
startI18n(); // Spanish / Chinese when the browser uses them (iOS 250 parity)
import { shortAddr, originWarnings, formatMicro, cleanNativeRequest } from './common.js';
import { SITE } from './config.js';
import { checkTrade } from './lib/core/trade-check.js';
import * as V from './lib/core/vault.js';
const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'class') n.className = v; else if (k.startsWith('on')) n[k] = v; else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat(9)) if (c !== null && c !== undefined && c !== false) n.append(c); return n; };
const req = new URLSearchParams(location.search).get('req');
const decide = d => chrome.runtime.sendMessage({ type: 'p1w-approval-decide', req, ...d }).then(() => window.close());
// Appearance follows the extension's choice.
(() => { const r = document.documentElement; let c = 'system', p = false; try { c = localStorage.getItem('p1w-theme') || 'system'; p = localStorage.getItem('p1w-paranoid') === 'on'; } catch {}
  const mode = (c === 'cyber' || c === 'world') ? c : (c === 'dark' || (c === 'system' && !matchMedia('(prefers-color-scheme: light)').matches)) ? 'dark' : 'light';
  r.dataset.theme = mode; if (mode === 'cyber' || mode === 'world') r.dataset.mono = ''; if (p) r.dataset.paranoid = 'on'; })();

const TITLES = { p1w_requestAccounts: 'wants to connect to your wallet', p1w_signMessage: 'asks you to sign a message', p1w_signTransaction: 'asks you to sign a transaction', p1w_sendTransaction: 'asks you to sign and send a transaction', p1w_nativeRequest: 'asks you to approve a trade' , stake: 'asks you to stake tokens'};
let UNCHECKED = false, TYPED = '';
function siteCard(origin, method) {
  const host = new URL(origin).host, warns = originWarnings(origin);
  const card = h('section', { class: 'card site' }, h('div', { class: 'site-ic', 'aria-hidden': 'true' }, host.replace(/^www\./, '').slice(0, 1).toUpperCase()),
    h('div', { class: 'site-who' }, h('b', { id: 'site-host' }, host), h('span', {}, TITLES[method] || 'sent a request')),
    warns.length ? h('div', { class: 'warn site-warn', role: 'alert' }, warns.map(w => h('p', {}, w))) : null);
  return UNCHECKED ? h('div', {}, h('div', { class: 'band-unchecked', role: 'alert' }, 'UNCHECKED SITE · ' + host), card) : card;
}
// The red warning for a site that isn't on the checked list (owner-approved concept, 6 Dec 2026).
function gateView(r) {
  return new Promise(resolve => {
    const go = h('button', { class: 'ghost', id: 'red-go', type: 'button', disabled: true, onclick: () => resolve(inp.value.trim().toLowerCase()) }, 'Continue');
    const inp = h('input', { class: 'red-in', id: 'red-in', autocomplete: 'off', spellcheck: 'false', placeholder: r.gate.base, 'aria-label': 'Type the site name ' + r.gate.base });
    inp.oninput = () => { go.disabled = inp.value.trim().toLowerCase() !== r.gate.base; };
    const app = $('app'); app.replaceChildren(
      h('section', { class: 'card red', role: 'alert' }, h('div', { class: 'red-ic', 'aria-hidden': 'true' }, '⚠'), h('h2', {}, "This site isn't on the checked list"),
        h('p', {}, 'Scam sites copy real ones. Only continue if you got this address from someone you trust.'),
        h('div', { class: 'red-dom' }, h('small', {}, 'https://' + r.gate.host.slice(0, r.gate.host.length - r.gate.base.length)), h('b', { id: 'red-base' }, r.gate.base)),
        h('ul', {}, h('li', {}, 'Checked sites: parano1dworld.com and noidium.com'), h('li', {}, 'Every request from this site shows a red "Unchecked site" band'), h('li', {}, 'Forgotten after 24 hours without use')), h('p', {}, "Trading laws differ by state and country. You're responsible for whether trading is allowed where you are.")),
      h('section', { class: 'card' }, h('label', { class: 'label', for: 'red-in' }, "Type the site's name to continue"), inp, h('p', { class: 'foot' }, "Tapping alone can't approve a site that isn't checked.")),
      h('div', { class: 'row bar' }, h('button', { class: 'primary', id: 'red-no', type: 'button', onclick: () => resolve(null) }, 'Keep me safe · Cancel'), go));
    inp.focus();
  });
}
const GROUP = { main: 'Main', game: 'Gaming', mining: 'Mining', other: 'Other' };
const isGameSite = origin => { try { return /^play\.parano1dworld\.com$/i.test(new URL(origin).host); } catch { return false; } };
async function connectView(r) {
  let list = []; try { list = (await V.wallets()).map(w => ({ address: w.addresses[0].address, nickname: w.nickname, role: w.role, kind: w.category || GROUP[w.role] || 'Other' })); } catch {}
  const { accounts = [], lastUsed = {} } = await chrome.storage.local.get(['accounts', 'lastUsed']);
  for (const a of accounts) if (!list.some(x => x.address === a.address)) list.push({ address: a.address, nickname: a.nickname, role: a.role, kind: 'Linked' });
  // Default: the Game wallet for the game; otherwise the wallet last used with this site; otherwise Main.
  const pref = (isGameSite(r.origin) && list.find(a => a.role === 'game')) || list.find(a => (lastUsed[r.origin] || []).includes(a.address)) || list.find(a => a.role === 'main') || list[0];
  const go = h('button', { class: 'primary', id: 'ok', type: 'button' }, 'Connect');
  const boxes = list.map(a => h('label', { class: 'pick' }, h('input', { type: 'checkbox', value: a.address, checked: a === pref }), h('span', {}, h('b', {}, a.nickname + (a === pref ? ' · suggested' : '')), h('span', { class: 'mono' }, a.address.slice(0, 6) + '…' + a.address.slice(-4) + ' · ' + a.kind))));
  const sync = () => { go.disabled = !boxes.some(b => b.querySelector('input').checked); };
  boxes.forEach(b => b.querySelector('input').onchange = sync);
  go.onclick = async () => { const chosen = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value); try { const { lastUsed = {} } = await chrome.storage.local.get('lastUsed'); lastUsed[r.origin] = chosen; await chrome.storage.local.set({ lastUsed }); } catch {} decide({ approve: true, accounts: chosen, ...(TYPED ? { typed: TYPED } : {}) }); };
  return [siteCard(r.origin, r.method),
    list.length ? h('section', { class: 'card' }, h('div', { class: 'label' }, 'Choose wallets to share'), ...boxes) : h('section', { class: 'card' }, h('p', { class: 'warn' }, 'There is no wallet in this extension yet. Open the extension to create or restore one, then try again.')),
    h('section', { class: 'card' }, h('div', { class: 'label' }, 'This site will be able to'), h('ul', { class: 'ticks' }, h('li', {}, 'See the public address of the wallets you choose'), h('li', {}, 'See their balances, tokens and NFTs'), h('li', {}, 'Ask you to approve transactions'))),
    h('section', { class: 'card' }, h('div', { class: 'label' }, 'It will never'), h('ul', { class: 'crosses' }, h('li', {}, 'See your master key, password or PIN'), h('li', {}, 'Move funds without your approval each time'))),
    h('div', { class: 'row bar' }, h('button', { class: 'ghost', id: 'no', type: 'button', onclick: () => decide({ approve: false }) }, 'Cancel'), list.length ? go : null),
    h('p', { class: 'foot center' }, 'You can disconnect this site any time in Settings → Connected sites.')];
}
function signView(r) {
  const p = r.params[0] || {};
  const body = r.method === 'p1w_signMessage'
    ? [h('div', { class: 'label' }, 'Message from ' + new URL(r.origin).host), h('pre', { class: 'msg' }, String(p.message)), h('div', { class: 'kv' }, h('span', {}, 'Signing address'), h('b', { class: 'mono' }, shortAddr(p.address)))]
    : [h('div', { class: 'label' }, 'Transaction, as described by the site'), h('p', { class: 'help' }, 'Before signing is switched on, the wallet will decode the transaction itself and show exactly what leaves your wallet and what you receive. A site\'s own description is never trusted.'),
       h('pre', { class: 'msg' }, JSON.stringify(p.summary ?? p, null, 2).slice(0, 4000))];
  return [siteCard(r.origin, r.method), h('section', { class: 'card' }, ...body),
    h('div', { class: 'gate', role: 'note' }, h('b', {}, 'Signing is locked in this test build.'), ' It turns on after the release checks pass. Nothing will be signed or sent.'),
    h('div', { class: 'row bar' }, h('button', { class: 'ghost', id: 'no', type: 'button', onclick: () => decide({ approve: false }) }, 'Reject'), h('button', { class: 'primary', id: 'ok', type: 'button', disabled: true, title: 'Locked until the release checks pass' }, 'Approve')),
    h('button', { class: 'linkbtn', type: 'button', onclick: () => decide({ approve: false, locked: true }) }, 'Close and tell the site signing is not available yet')];
}
// ---- Trades and NFT actions from a connected site (Noidium's shared wallet standard) ----
// The wallet re-checks the request, has the node prepare it, has the wallet engine check that the prepared plan does
// exactly what the request says, shows it in plain words, and signs only after your PIN. The site's own text is never shown.
const short = id => id ? id.slice(0, 8) + '…' + id.slice(-4) : '—';
const units = v => formatMicro(String(v));
function describe(q) {
  switch (q.action) {
    case 'trade': return { title: q.buy ? 'Buy a token' : 'Sell a token', rows: q.buy
      ? [['You pay', units(q.gross_input) + ' NOID'], ['You receive at least', units(q.minimum_output) + ' of token ' + short(q.asset_id)]]
      : [['You pay', units(q.gross_input) + ' of token ' + short(q.asset_id)], ['You receive at least', units(q.minimum_output) + ' NOID']],
      extra: [['Price protection', (q.slippage_bps === undefined ? 1 : q.slippage_bps / 100) + '% · fills at or above the minimum, or not at all'], ['Expires', 'at block ' + Number(q.valid_until).toLocaleString('en-US') + ' (about 15 minutes)']] };
    case 'buy_nft': return { title: 'Buy an NFT', rows: [['NFT', short(q.collection_id) + ' #' + q.serial], ['You pay at most', units(q.maximum_ask_micronoid) + ' NOID']], extra: [] };
    case 'list_nft': return { title: 'List an NFT for sale', rows: [['NFT', short(q.collection_id) + ' #' + q.serial], ['Asking price', units(q.ask_micronoid) + ' NOID']], extra: [['Listing ends at block', q.expiry_height >= 2 ** 53 - 1 ? 'no end' : String(q.expiry_height)]] };
    case 'cancel_listing': return { title: 'Cancel an NFT listing', rows: [['NFT', short(q.collection_id) + ' #' + q.serial]], extra: [] };
    case 'transfer_token': return { title: 'Send tokens', rows: [['Amount', units(q.units) + ' of token ' + short(q.asset_id)], ['To', shortAddr(q.recipient)]], extra: [] };
    case 'lock_token': return { title: 'Stake ONE (lock tokens)', rows: [['Lock', units(q.units) + ' of token ' + short(q.asset_id)], ['Unlocks at block', Number(q.unlock_height).toLocaleString('en-US')]], extra: [['Stays at', 'your own address'], ['Early unlock', 'not possible']] };
    case 'transfer_nft': return { title: 'Send an NFT', rows: [['NFT', short(q.collection_id) + ' #' + q.serial], ['To', shortAddr(q.recipient)]], extra: [] };
  }
  return null;
}
const kv = ([k, v]) => h('div', { class: 'kv' }, h('span', {}, k), h('b', {}, v));
async function post(path, body) {
  const r = await fetch(SITE + path, { method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'content-type': 'application/json', accept: 'application/json', 'x-p1w-client': 'parano1d-world-extension' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null); if (!r.ok || !j?.ok) throw new Error((j && j.error) || 'The node could not prepare this.'); return j;
}
// This wallet's own quote for exactly the site's swap (token, side, amount), from its own node connection.
async function ownQuote(q) {
  const amt = (BigInt(q.gross_input) / 1000000n) + '.' + String(BigInt(q.gross_input) % 1000000n).padStart(6, '0');
  const r = await fetch(SITE + `/api/explorer/quote?id=${q.asset_id}&side=${q.buy ? 'buy' : 'sell'}&amount=${amt}&mode=in&slippageBps=${q.slippage_bps ?? 100}`, { redirect: 'error', credentials: 'omit', cache: 'no-store', headers: { accept: 'application/json' } });
  const j = await r.json().catch(() => null); const d = j?.data || j; if (!r.ok || !d?.quote) throw new Error((j && j.error) || 'This wallet could not price the swap.'); return d.quote;
}
async function nativeView(r) {
  const p = r.params[0] || {}, owner = p.owner; let q = cleanNativeRequest(p.request), priceNote = null;
  // Swaps: checked against this wallet's own quote. A moved price is
  // updated, never refused; a minimum below the chosen protection is refused; what is signed is the checked request.
  if (q && q.action === 'trade') {
    let c; try { c = checkTrade(q, await ownQuote(q)); } catch (x) { c = { ok: false, error: x.message + ' Nothing was signed.' }; }
    if (!c.ok) return [siteCard(r.origin, r.method), h('section', { class: 'card rv-bad' }, h('p', { class: 'warn', id: 'nv-refused' }, c.error)), h('div', { class: 'row bar' }, h('button', { class: 'primary', id: 'no', type: 'button', onclick: () => decide({ approve: false }) }, 'OK'))];
    q = c.request; if (c.updated) priceNote = 'Price updated: the market moved since the site quoted. These are this wallet\'s numbers now.';
    if (c.warn) priceNote = (priceNote ? priceNote + ' ' : '') + c.warn;
  }
  const d = q && describe(q);
  const status = h('p', { class: 'help', id: 'nv-status', role: 'status' }, 'Preparing and checking the exact terms…');
  const ok = h('button', { class: 'primary', id: 'ok', type: 'button', disabled: true }, 'Approve');
  const no = h('button', { class: 'ghost', id: 'no', type: 'button', onclick: () => decide({ approve: false }) }, 'Reject');
  if (!q || !d) return [siteCard(r.origin, r.method), h('section', { class: 'card' }, h('p', { class: 'warn' }, 'This request is not one the wallet can check, so it cannot be approved.')), h('div', { class: 'row bar' }, no)];
  const ws = await V.wallets().catch(() => []), w = ws.find(x => x.addresses?.[0]?.address === owner);
  const pwd = h('input', { type: 'password', id: 'nv-pass', autocomplete: 'current-password', placeholder: 'Wallet password' });
  const pin = h('input', { type: 'password', id: 'nv-pin', inputmode: 'numeric', autocomplete: 'off', maxlength: '6', placeholder: 'PIN' });
  const unlocked = V.state().unlocked;
  const kpk = await V.keyPassphrase().catch(() => ({ on: false, every: false })), kp = h('input', { type: 'password', id: 'nv-kp', autocomplete: 'off', placeholder: 'Key passphrase' }); kp.hidden = !(kpk.on && (kpk.every || !unlocked));
  const card = h('section', { class: 'card' }, h('div', { class: 'label' }, d.title), ...d.rows.map(kv), ...d.extra.map(kv), h('div', { class: 'kv' }, h('span', {}, 'From'), h('b', { class: 'mono' }, (w ? w.nickname + ' · ' : '') + shortAddr(owner))), h('div', { id: 'nv-fee' }), status);
  const out = [siteCard(r.origin, q.action === 'lock_token' ? 'stake' : r.method), priceNote ? h('p', { class: 'warn', id: 'nv-updated', role: 'status' }, priceNote) : null, card].filter(Boolean);
  if (!w) { status.textContent = 'This wallet\'s key is not in this extension, so it cannot sign here.'; return [...out, h('div', { class: 'row bar' }, no)]; }
  // A stake needs a tick first: the tokens can't move until the unlock block (same step as the phones).
  const ackBox = q.action === 'lock_token' ? h('input', { type: 'checkbox', id: 'nv-ack' }) : null;
  if (ackBox) out.push(h('section', { class: 'card' }, h('label', { class: 'pick', for: 'nv-ack' }, ackBox, h('span', {}, "I understand these tokens can't be sent or traded until block " + Number(q.unlock_height).toLocaleString('en-US') + '.'))));
  const ready = () => { ok.disabled = !plan || (ackBox && !ackBox.checked); };
  if (ackBox) ackBox.onchange = ready;
  out.push(h('section', { class: 'card' }, h('div', { class: 'label' }, 'Confirm with'), unlocked ? null : pwd, kp, pin), h('div', { class: 'row bar' }, no, ok),
    h('p', { class: 'foot center' }, 'Checked by this wallet, not by the site. Your key never leaves this device.'));
  let plan = null;
  (async () => {
    try {
      // A stake (lock_token) is planned as the exact transfer to this same wallet, then locked by the engine (plan_lock).
      const isLock = q.action === 'lock_token', ask = isLock ? { action: 'transfer_token', asset_id: q.asset_id, units: String(q.units), recipient: owner } : q;
      const prep = await post('/api/wallet/native', { owner, request: ask });
      const pl = prep.plan, review = pl?.review || {};
      if (!pl || pl.owner !== owner) throw new Error('The prepared transaction is for another wallet.');
      const fee = BigInt(review.fee_micronoid || '0'); if (fee > 1_000_000n) throw new Error('The network fee is unusually high.');
      let operation = { native_plan: pl, expected_request: ask, expected_chain: pl.chain_id, expected_parent_hash: review.parent_hash, maximum_fee_micronoid: String(fee) };
      const { engine } = await import('./lib/engine/engine.js');
      let txid = review.txid, lock = null;
      if (isLock) { const lk = await engine({ op: 'plan_lock', operation, asset_id: q.asset_id, units: String(q.units), unlock_height: Number(q.unlock_height) });
        if (!lk.ok) throw new Error('This wallet could not prepare the lock' + (lk.error ? ' (' + lk.error + ').' : '.')); operation = lk.operation; txid = lk.review.txid; lock = lk.lock; }
      const check = await engine({ op: 'review', operation, ...(lock ? { expected_lock: lock } : {}) });
      if (!check.ok) throw new Error('This wallet could not verify the prepared transaction' + (check.error ? ' (' + check.error + ').' : '.'));
      plan = { operation, txid, lock };
      $('nv-fee').replaceChildren(kv(['Network fee', units(String(fee)) + ' NOID']));
      status.textContent = 'Checked: the prepared transaction does exactly what is shown above.' + (prep.backup ? ' (Prepared by the public Parano1d node while our node is offline.)' : '');
      ready();
    } catch (x) { status.textContent = x.message + ' Nothing was signed.'; status.className = 'warn'; }
  })();
  ok.onclick = async () => {
    if (!plan || (ackBox && !ackBox.checked)) return; ok.disabled = true; no.disabled = true;
    try {
      const kv_ = kp.hidden ? null : kp.value; kp.value = '';
      if (!V.state().unlocked) await V.unlock(pwd.value, kv_);
      await V.confirmPin(pin.value, kv_);
      const spent = BigInt(plan.operation.maximum_fee_micronoid || '0') + (q.action === 'trade' && q.buy ? BigInt(q.gross_input) : q.action === 'buy_nft' ? BigInt(q.maximum_ask_micronoid) : 0n);
      // Large-payment pause (off by default; extension popup): at or above the chosen amount, wait 10 s with Cancel before signing.
      const lp = (await chrome.storage.local.get('largePay')).largePay || {};
      const limit = lp.on === true && /^\d{1,9}$/.test(String(lp.noid ?? '1000')) ? BigInt(String(lp.noid ?? '1000')) * 1_000_000n : 0n;
      if (limit > 0n && spent >= limit) {
        const go = await new Promise(res => { let left = 10; const cancel = h('button', { class: 'ghost', type: 'button', onclick: () => { clearInterval(t); res(false); } }, 'Cancel');
          status.replaceChildren('Large payment: signing in ', h('b', {}, String(left)), ' s. Nothing is signed yet. ', cancel); status.className = '';
          const t = setInterval(() => { left -= 1; if (left <= 0) { clearInterval(t); res(true); } else status.querySelector('b').textContent = String(left); }, 1000); });
        if (!go) { status.textContent = 'Cancelled. Nothing was signed or sent.'; status.className = 'warn'; ok.disabled = false; no.disabled = false; return; }
      }
      status.textContent = 'Signing on this device… this takes about 10–20 seconds.';
      const auth = await V.authorizeOperation(w.id, plan.operation, plan.txid, plan.lock);
      status.textContent = 'Sending…';
      await post('/api/wallet/submit', { intent_hex: auth.intent_hex, txid: auth.txid });
      decide({ approve: true, txid: auth.txid, spentMicro: String(spent) });
    } catch (x) { status.textContent = x.message + ' Nothing was sent.'; status.className = 'warn'; ok.disabled = false; no.disabled = false; }
  };
  return out;
}
// ---- NOID payments started in this wallet's popup (owner, 14 Dec 2026) ----
// Same steps as the website wallet and the phones: our node supplies this wallet's coins, empty slots, anchor and fee
// table; the engine here builds the payment and checks recipient, amount and that change comes back; the PIN approves;
// the key signs on this computer. Signed bytes are kept until the chain shows them, and coins they spend are not
// planned twice. The node can make a payment fail, never change who is paid or how much.
const OWN_KEEP_MS = 6 * 3600_000;
const toMicro = a => { const [i, f = ''] = String(a).split('.'); return (BigInt(i) * 1_000_000n + BigInt(f.padEnd(6, '0'))).toString(); };
async function ownJournal() {
  const { ownPay = [] } = await chrome.storage.local.get('ownPay'), keep = [];
  for (const x of ownPay) {
    if (!x || !/^[0-9a-f]{64}$/.test(x.txid) || Date.now() - x.at > OWN_KEEP_MS) continue;
    try { const r = await fetch(SITE + '/api/explorer/tx?id=' + x.txid, { credentials: 'omit', cache: 'no-store', headers: { accept: 'application/json' } }); const j = await r.json().catch(() => null), t = j?.data || j;
      if (r.ok && Number.isSafeInteger(t?.height ?? t?.tx?.height)) continue; } catch {} // in a block: its coins are settled
    keep.push(x);
  }
  await chrome.storage.local.set({ ownPay: keep }); return keep;
}
async function payView(r) {
  const p = r.params[0] || {}, owner = p.owner, to = p.to, micro = toMicro(p.amount);
  const status = h('p', { class: 'help', id: 'nv-status', role: 'status' }, 'Preparing and checking the exact payment…');
  const ok = h('button', { class: 'primary', id: 'ok', type: 'button', disabled: true }, 'Approve & send');
  const no = h('button', { class: 'ghost', id: 'no', type: 'button', onclick: () => decide({ approve: false }) }, 'Cancel');
  const ws = await V.wallets().catch(() => []), w = ws.find(x => x.addresses?.[0]?.address === owner);
  const fee = h('div', { id: 'nv-fee' }, kv(['Network fee', 'checking…'])), total = h('div', { id: 'nv-total' });
  const card = h('section', { class: 'card' }, h('div', { class: 'label' }, 'Send NOID'),
    h('div', { class: 'kv col' }, h('span', {}, 'To'), h('b', { class: 'mono', id: 'nv-to' }, to)), kv(['Amount', units(micro) + ' NOID']), fee, total,
    h('div', { class: 'kv' }, h('span', {}, 'From'), h('b', { class: 'mono' }, (w ? w.nickname + ' · ' : '') + shortAddr(owner))), status);
  const head = h('section', { class: 'card site' }, h('div', { class: 'site-ic', 'aria-hidden': 'true' }, 'P'), h('div', { class: 'site-who' }, h('b', { id: 'site-host' }, 'This wallet'), h('span', {}, 'payment you started in the extension')));
  if (!w) { status.textContent = 'This wallet\'s key is not in this extension, so it cannot sign here.'; status.className = 'warn'; return [head, card, h('div', { class: 'row bar' }, no)]; }
  const unlocked = V.state().unlocked;
  const pwd = h('input', { type: 'password', id: 'nv-pass', autocomplete: 'current-password', placeholder: 'Wallet password' });
  const pin = h('input', { type: 'password', id: 'nv-pin', inputmode: 'numeric', autocomplete: 'off', maxlength: '6', placeholder: 'PIN' });
  const kpk = await V.keyPassphrase().catch(() => ({ on: false, every: false })), kp = h('input', { type: 'password', id: 'nv-kp', autocomplete: 'off', placeholder: 'Key passphrase' }); kp.hidden = !(kpk.on && (kpk.every || !unlocked));
  const again = h('button', { class: 'ghost', id: 'nv-again', type: 'button', hidden: true }, 'Send again');
  const out = [head, card, h('section', { class: 'card' }, h('div', { class: 'label' }, 'Confirm with'), unlocked ? null : pwd, kp, pin), h('div', { class: 'row bar' }, no, again, ok),
    h('p', { class: 'foot center' }, 'Checked by this wallet. Your key never leaves this computer.')];
  let plan = null, signed = null;
  (async () => {
    try {
      const reserved = (await ownJournal()).filter(x => x.owner === owner).flatMap(x => [...(x.inputs || []), ...(x.outputs || [])]);
      const ctx = await post('/api/wallet/context', { owner });
      const { engine } = await import('./lib/engine/engine.js');
      const pl = await engine({ op: 'plan_payment', owner, to, amount_micronoid: micro, anchor_hex: ctx.anchor_hex, slots: ctx.slots, empty: ctx.empty, fees: ctx.fees, reserved });
      if (!pl.ok) { const m = /have (\d+), need (\d+)/.exec(pl.error || ''); throw new Error(m ? `Not enough NOID: the amount plus the network fee is ${units(m[2])} NOID, and this wallet can spend ${units(m[1])} NOID.` : (pl.error || 'This payment could not be prepared.')); }
      const o = pl.review?.outputs || [];
      if (!o.length || o[0].address !== to || o[0].amount_micronoid !== micro) throw new Error('The prepared payment differs from your request.');
      if (o.slice(1).some(x => x.address !== owner)) throw new Error('Change would not return to this wallet.');
      const f = BigInt(pl.fee_micronoid); if (f > 1_000_000n) throw new Error('The network fee is unusually high.');
      const check = await engine({ op: 'review', operation: pl.operation });
      if (!check.ok || check.review?.txid !== pl.review.txid) throw new Error('This wallet could not verify the prepared payment.');
      plan = { operation: pl.operation, review: pl.review, fee: f, height: ctx.height };
      fee.replaceChildren(kv(['Network fee', units(String(f)) + ' NOID'])); total.replaceChildren(kv(['Total', units(String(BigInt(micro) + f)) + ' NOID']));
      status.textContent = 'Checked: this pays exactly the address and amount above, and any change comes back to this wallet.'; status.className = 'help';
      ok.disabled = false;
    } catch (x) { status.textContent = x.message + ' Nothing was signed.'; status.className = 'warn'; }
  })();
  const send = async () => {
    status.textContent = 'Sending…'; status.className = 'help';
    try { await post('/api/wallet/submit', { intent_hex: signed.intent_hex, txid: signed.txid }); decide({ approve: true, txid: signed.txid, spentMicro: String(BigInt(micro) + plan.fee) }); }
    catch (x) { status.textContent = 'Signed and saved, but not sent yet: ' + x.message + ' Send again resends the same signed payment; it can never pay twice.'; status.className = 'warn'; again.hidden = false; again.disabled = false; no.disabled = false; no.textContent = 'Close'; }
  };
  again.onclick = () => { again.disabled = true; send(); };
  ok.onclick = async () => {
    if (!plan) return; ok.disabled = true; no.disabled = true;
    try {
      const kv_ = kp.hidden ? null : kp.value; kp.value = '';
      if (!V.state().unlocked) await V.unlock(pwd.value, kv_);
      await V.confirmPin(pin.value, kv_); pin.value = ''; pwd.value = '';
      const spent = BigInt(micro) + plan.fee, lp = (await chrome.storage.local.get('largePay')).largePay || {};
      const limit = lp.on === true && /^\d{1,9}$/.test(String(lp.noid ?? '1000')) ? BigInt(String(lp.noid ?? '1000')) * 1_000_000n : 0n;
      if (limit > 0n && spent >= limit) {
        const go = await new Promise(res => { let left = 10; const cancel = h('button', { class: 'ghost', type: 'button', onclick: () => { clearInterval(t); res(false); } }, 'Cancel');
          status.replaceChildren('Large payment: signing in ', h('b', {}, String(left)), ' s. Nothing is signed yet. ', cancel); status.className = '';
          const t = setInterval(() => { left -= 1; if (left <= 0) { clearInterval(t); res(true); } else status.querySelector('b').textContent = String(left); }, 1000); });
        if (!go) { status.textContent = 'Cancelled. Nothing was signed or sent.'; status.className = 'warn'; ok.disabled = false; no.disabled = false; return; }
      }
      status.textContent = 'Signing on this computer… this takes about 10–20 seconds.'; status.className = 'help';
      const auth = await V.authorizeOperation(w.id, plan.operation, plan.review.txid);
      signed = { txid: auth.txid, intent_hex: auth.intent_hex };
      const { ownPay = [] } = await chrome.storage.local.get('ownPay');
      ownPay.push({ txid: auth.txid, owner, to, micro, at: Date.now(), intent_hex: auth.intent_hex, inputs: (plan.review.input_refs || []).map(i => i.slot_index), outputs: (plan.review.outputs || []).map(o => o.slot_index) });
      await chrome.storage.local.set({ ownPay: ownPay.slice(-20) });
      await send();
    } catch (x) { status.textContent = x.message + ' Nothing was sent.'; status.className = 'warn'; ok.disabled = !!signed; no.disabled = false; }
  };
  return out;
}
(async () => {
  const r = await chrome.runtime.sendMessage({ type: 'p1w-approval-get', req });
  const app = $('app'); app.replaceChildren();
  if (!r) { app.append(h('section', { class: 'card' }, h('p', {}, 'This request has expired.'))); return; }
  document.title = r.method === 'p1w_ownPayment' ? 'Parano1d World · Send NOID' : 'Parano1d World · ' + new URL(r.origin).host;
  UNCHECKED = r.unchecked === true;
  if (r.gate) { const typed = await gateView(r); if (!typed) { decide({ approve: false }); return; } TYPED = typed; app.replaceChildren(); }
  app.append(...(r.method === 'p1w_requestAccounts' ? await connectView(r) : r.method === 'p1w_nativeRequest' ? await nativeView(r) : r.method === 'p1w_ownPayment' ? await payView(r) : signView(r)));
  document.querySelector('#ok:not([disabled]),#no')?.focus();
})();
