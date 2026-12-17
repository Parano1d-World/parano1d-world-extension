// Compact transaction history (14 Dec 2026, iOS 99), shared by
// the website wallet and the Chrome extension so both read the same way as the phones:
//   filter chips All · Sent · Received · Swaps · Stakes; day groups Today / Yesterday / date (time only on each row);
//   one line per row: icon, title, time (exact amounts only; never a quote or "about"), and the amount on the right (green +X when money comes in, plain −X going out);
//   a status pill only while pending or failed; tapping a row shows a short summary with everything else under Details.
// Pure functions: no DOM, no storage, no network. Amounts are micro-units as decimal strings or BigInt.

export const FINAL = 18;
export const CHIPS = Object.freeze([['all', 'All'], ['sent', 'Sent'], ['received', 'Received'], ['swaps', 'Swaps'], ['stakes', 'Stakes']]);
const DIG = /^-?\d{1,30}$/;
const big = v => { try { return v === null || v === undefined || v === '' ? null : typeof v === 'bigint' ? v : DIG.test(String(v)) ? BigInt(String(v)) : null; } catch { return null; } };

/** One history row from our node's /api/explorer/address answer, plus what this wallet itself knows about the transaction
 *  (`own`: a swap or stake it approved: { kind: 'swap' | 'stake', ... }). The node row decides direction and NOID amounts;
 *  the wallet's own record only adds names and what was asked for. */
export function normalize(row, own = null) {
  const received = big(row.receivedMicro ?? row.received) ?? 0n, spent = big(row.spentMicro ?? row.spent) ?? 0n, fee = big(row.feeMicro ?? row.fee);
  const net = received - spent, coinbase = row.coinbase === true;
  let kind = coinbase ? 'reward' : own?.kind === 'swap' ? 'swap' : (own?.kind === 'stake' || row.kind === 'stake') ? 'stake' : row.kind === 'token' ? 'token' : net >= 0n ? 'in' : 'out';
  const conf = Number.isSafeInteger(row.confirmations) ? row.confirmations : null;
  const ts = Number.isSafeInteger(row.ts) && row.ts > 0 ? row.ts : null;
  // What left the wallet on a send: the amount without the fee, when the node reported the fee.
  const sent = kind === 'out' && fee !== null && fee >= 0n && fee <= -net ? -net - fee : null;
  return { txid: row.txid, height: Number.isSafeInteger(row.height) ? row.height : null, ts, conf, pending: row.pending === true || (conf !== null && conf < 1), failed: row.failed === true,
    kind, net, fee, sent, stake: row.stake || (own?.kind === 'stake' ? own : null), swap: own?.kind === 'swap' ? own : null };
}

/** Which chip a row belongs to. Rewards count as received; other token activity shows only under All. */
export function chipOf(r) { return r.kind === 'in' || r.kind === 'reward' ? 'received' : r.kind === 'out' ? 'sent' : r.kind === 'swap' ? 'swaps' : r.kind === 'stake' ? 'stakes' : 'other'; }
export const matches = (r, chip) => chip === 'all' || chipOf(r) === chip;

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/** "Today", "Yesterday", or the date ("Dec 12" this year, "Dec 12, 2025" before). Rows without a block time: "Earlier". */
export function dayLabel(ts, now = Date.now()) {
  if (!ts) return 'Earlier';
  const d = new Date(ts * 1000), n = new Date(now), y = new Date(now - 86_400_000);
  if (sameDay(d, n)) return 'Today'; if (sameDay(d, y)) return 'Yesterday';
  return d.toLocaleDateString([], d.getFullYear() === n.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}
export const timeOf = ts => (ts ? new Date(ts * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');

/** Rows → [[dayLabel, rows]] newest first, keeping each day's rows in order. */
export function groupByDay(rows, now = Date.now()) {
  const out = []; let cur = null;
  for (const r of rows) { const k = dayLabel(r.ts, now); if (!cur || cur[0] !== k) { cur = [k, []]; out.push(cur); } cur[1].push(r); }
  return out;
}

const trim = s => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);
/** Micro-units → "1,234.5" (6 decimals at most, trailing zeros dropped). */
export function units(v, dp = 6) {
  const x = big(v); if (x === null) return '—'; const neg = x < 0n, a = neg ? -x : x, w = a / 1_000_000n, f = (a % 1_000_000n).toString().padStart(6, '0').slice(0, dp);
  return (neg ? '−' : '') + trim(w.toLocaleString('en-US') + (dp ? '.' + f : ''));
}

/** Title and right-hand amount for one row: { title, amount, tone: 'in' | 'out' | '' }. */
export function rowText(r, names = {}) {
  const nm = id => (id && names[id]) || (id ? 'token' : 'NOID');
  if (r.kind === 'swap' && r.swap) {
    // Exact amounts only (owner, 14 Dec: "I don't want about, I want exact"): what was received shows once it is verified;
    // until then the row says what is happening ("Buying ONE" / "Selling ONE"), never a quote.
    const s = r.swap;
    if (s.gotVerified && s.got) return { title: `${units(s.paid)} ${s.paidName || nm(s.paidAsset)} → ${units(s.got)} ${s.gotName || nm(s.gotAsset)}`, amount: '', tone: '' };
    return { title: s.paidAsset ? `Selling ${s.paidName || nm(s.paidAsset)}` : `Buying ${s.gotName || nm(s.gotAsset)}`, amount: '', tone: '' };
  }
  if (r.kind === 'stake') { const st = r.stake || {}; return { title: `Staked ${st.units ? units(st.units) : ''} ${st.name || 'ONE'}`.replace('  ', ' '), amount: '', tone: '' }; } // owner, 14 Dec: "call it staked"
  if (r.kind === 'reward') return { title: 'Mining reward', amount: '+' + units(r.net) + ' NOID', tone: 'in' };
  if (r.kind === 'in') return { title: 'Received', amount: '+' + units(r.net) + ' NOID', tone: 'in' };
  if (r.kind === 'out') return { title: 'Sent', amount: '−' + units(r.sent ?? -r.net) + ' NOID', tone: 'out' };
  return { title: r.net < 0n ? 'Token activity' : 'Token received', amount: r.net < 0n && r.fee !== null ? '−' + units(r.fee) + ' NOID fee' : '', tone: '' };
}

/** A buy's exact received amount from this wallet's verified balance (16 Dec, iOS 109 "Method 2b";
 *  design notes). `entry`: the wallet's own record of the buy it approved, which kept
 *  the token's total held (staked outputs included) right before signing as `priorUnits` at `priorHeight`. `held`: our
 *  node's holdings answer now. `rows`: this address's normalized history. Received = total now − total at signing; staking
 *  doesn't change the total. Returns the amount as a decimal string, or null whenever it can't be exact: less than 2 hours
 *  after the order, not yet in a block, an incomplete holdings read, any other activity of tokens since the order (this
 *  wallet doesn't know token send quantities, so every send counts), or a result that isn't positive. Never a guess. */
export const EXACT_AFTER_MS = 2 * 3_600_000;
export function exactBuy(entry, row, rows, held, now = Date.now()) {
  if (!entry || entry.kind !== 'swap' || entry.paidAsset || !entry.gotAsset || entry.gotVerified) return null;
  const prior = big(entry.priorUnits), at = Number(entry.at), h = row?.height;
  if (prior === null || prior < 0n || !Number.isSafeInteger(at) || now - at < EXACT_AFTER_MS) return null;
  if (!row || row.failed || row.pending || !Number.isSafeInteger(h) || !Number.isSafeInteger(entry.priorHeight) || entry.priorHeight >= h) return null;
  if (!held || !Array.isArray(held.assets) || held.more || held.unreadable || !Number.isSafeInteger(held.height) || held.height < h) return null;
  const t = held.assets.find(x => x && x.assetId === entry.gotAsset);
  if (!t && held.assets.length >= 40) return null; // the answer lists at most 40 tokens: missing could mean "not listed"
  const now_ = t ? big(t.units) : 0n; if (now_ === null) return null;
  for (const o of rows || []) {
    if (!o || o.txid === row.txid) continue;
    if (o.height !== null && o.height < h) continue; // before the order: already in the total at signing
    if (o.kind === 'token') return null; // a receive or send of tokens we can't size
    if (o.kind === 'swap' && o.swap && (o.swap.gotAsset === entry.gotAsset || o.swap.paidAsset === entry.gotAsset)) return null;
  }
  const got = now_ - prior; return got > 0n ? got.toString() : null;
}

/** The pill, only when something is not settled: "Pending", "Confirming 3 of 18" or "Failed". */
export function pillOf(r) { if (r.failed) return 'Failed'; if (r.pending) return 'Pending'; if (r.conf !== null && r.conf < FINAL) return `Confirming ${r.conf} of ${FINAL}`; return ''; }

/** Progress of a stake lock toward its unlock block (0–100), from the block it was made in and the current tip. */
export function lockProgress(lockHeight, unlockHeight, tip) {
  if (!Number.isSafeInteger(lockHeight) || !Number.isSafeInteger(unlockHeight) || !Number.isSafeInteger(tip) || unlockHeight <= lockHeight) return null;
  return Math.max(0, Math.min(100, ((tip - lockHeight) / (unlockHeight - lockHeight)) * 100));
}
