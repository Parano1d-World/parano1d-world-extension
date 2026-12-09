// Languages (iOS 250 parity, owner 4 Dec: public, every line translated): English, Spanish, Simplified and Traditional Chinese.
// The pages are written in English. When another language is chosen, its dictionary (/i18n/<lang>.json, English text →
// translation) is loaded once and every text node and label on screen is translated as it appears. Text the person or
// other people wrote (chat, store listings, names, addresses) sits inside translate="no" and is never touched.
// Anything not in the dictionary stays in English. Nothing is sent anywhere: the dictionaries are static files.
export const LANGS = [['auto', 'Automatic'], ['en', 'English'], ['es', 'Español'], ['zh-Hans', '简体中文'], ['zh-Hant', '繁體中文']];
const KEY = 'p1w_lang_v1';
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const SKIP = 'script,style,textarea,code,pre,svg,[translate="no"],[contenteditable="true"]';

export function langChoice() { try { const v = localStorage.getItem(KEY); return LANGS.some(([k]) => k === v) ? v : 'auto'; } catch { return 'auto'; } }
export function deviceLang() {
  for (const l of (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'])) {
    const s = String(l || '').toLowerCase();
    if (s.startsWith('es')) return 'es';
    if (/^zh-(hant|tw|hk|mo)/.test(s)) return 'zh-Hant';
    if (s.startsWith('zh')) return 'zh-Hans';
    if (s.startsWith('en')) return 'en';
  }
  return 'en';
}
export const currentLang = () => { const c = langChoice(); return c === 'auto' ? deviceLang() : c; };
/** Saves the choice and reloads the page so every screen is drawn in the new language from the start. */
export function setLang(v) { try { if (v === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch {} location.reload(); }

let exact = null, byStart = new Map(), loose = [], active = false;
const done = new WeakMap();
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function compile(dict) {
  exact = new Map(); byStart = new Map(); loose = [];
  for (const [k, v] of Object.entries(dict)) {
    if (typeof v !== 'string' || !v) continue;
    if (!/\{\d+\}/.test(k)) { exact.set(k, v); continue; }
    const parts = k.split(/(\{\d+\})/);
    const order = []; const re = new RegExp('^' + parts.map((p, i) => { const m = p.match(/^\{(\d+)\}$/); if (m) { order.push(Number(m[1]));
      // a placeholder glued to a word ("block{1}") is a plural ending, never a whole value
      return /[A-Za-z]$/.test(parts[i - 1] || '') ? '([a-z]{0,2})' : '(.+?)'; } return esc(p); }).join('') + '$', 's');
    const lit = parts.filter(p => !/^\{\d+\}$/.test(p));
    const pat = { re, order, v, need: lit.reduce((a, b) => (b.length > a.length ? b : a), ''), litLen: lit.join('').replace(/[^A-Za-z]/g, '').length };
    const head = parts[0];
    if (head.length >= 2) { const s = head.slice(0, 2); if (!byStart.has(s)) byStart.set(s, []); byStart.get(s).push(pat); } else loose.push(pat);
  }
  // longer (more specific) patterns first
  for (const list of [...byStart.values(), loose]) list.sort((a, b) => b.need.length - a.need.length);
}
function fill(pat, m) { const got = []; pat.order.forEach((n, i) => { got[n] = m[i + 1]; }); return pat.v.replace(/\{(\d+)\}/g, (_, n) => (got[n] !== undefined ? tr(got[n]) ?? got[n] : '')); }
/** The translation of one piece of English text, or null when there is none. */
export function tr(text) {
  if (!active || !text) return null;
  const t = text.replace(/\s+/g, ' ').trim(); if (!t || !/[A-Za-z]{2}/.test(t)) return null;
  const hit = exact.get(t); if (hit !== undefined) return hit;
  for (const pat of [...(byStart.get(t.slice(0, 2)) || []), ...loose]) { if (pat.need && !t.includes(pat.need)) continue; const m = t.match(pat.re);
    // A short pattern ("Block {0}") must not swallow a whole English sentence: values are numbers, names and short labels.
    if (m && !(pat.litLen < 20 && m.slice(1).some(c => (c.match(/[A-Za-z]{2,}/g) || []).length >= 4))) return fill(pat, m); }
  return null;
}
/** Translates a string for code that builds text itself (confirm boxes, document title). English when not found. */
export const t = s => tr(s) ?? s;
function textNode(n) {
  if (done.get(n) === n.data) return;
  const p = n.parentElement; if (!p || p.closest(SKIP)) return;
  const raw = n.data; const got = tr(raw);
  if (got !== null) { const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0]; n.data = lead + got + trail; }
  done.set(n, n.data);
}
function attrs(elm) {
  if (elm.closest(SKIP)) return;
  for (const a of ATTRS) { const v = elm.getAttribute(a); if (!v) continue; const key = `${a}`; const mem = done.get(elm) || {}; if (mem[key] === v) continue;
    const got = tr(v); if (got !== null) elm.setAttribute(a, got); mem[key] = elm.getAttribute(a); done.set(elm, mem); }
  if (elm.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(elm.type) && elm.value) { const got = tr(elm.value); if (got !== null) elm.value = got; }
}
function sweep(root) {
  if (!root) return;
  if (root.nodeType === 3) { textNode(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) { if (root.matches(SKIP)) return; attrs(root); }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: x => (x.nodeType === 1 && x.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let x = w.nextNode(); x; x = w.nextNode()) { if (x.nodeType === 3) textNode(x); else attrs(x); }
}
/** Starts translation for the chosen language. Resolves when the first pass is done (English resolves at once). */
export async function startI18n() {
  const lang = currentLang();
  document.documentElement.lang = lang === 'zh-Hans' ? 'zh-CN' : lang === 'zh-Hant' ? 'zh-TW' : lang;
  if (lang === 'en') return lang;
  try {
    const r = await fetch(`/i18n/${lang}.json`, { redirect: 'error', cache: 'force-cache' }); if (!r.ok) return 'en';
    compile(await r.json()); active = true;
  } catch { return 'en'; }
  sweep(document.body);
  const tt = tr(document.title); if (tt) document.title = tt;
  new MutationObserver(list => { for (const m of list) {
    if (m.type === 'characterData') textNode(m.target);
    else if (m.type === 'attributes') { if (m.target.nodeType === 1) attrs(m.target); }
    else m.addedNodes.forEach(sweep);
  } }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  // Native confirm/alert boxes some pages use.
  const c0 = window.confirm.bind(window), a0 = window.alert.bind(window);
  window.confirm = m => c0(t(String(m ?? ''))); window.alert = m => a0(t(String(m ?? '')));
  return lang;
}
