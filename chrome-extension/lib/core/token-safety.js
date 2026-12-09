// Names of tokens and NFT collections come from whoever created them, so a name can imitate NOID or hide characters.
// Same rules as the phone apps (iOS TokenSafety, Android safeMedia):
//  - a name that reads like NOID or Parano1d gets "· Not NOID" (case, spacing, accents, full-width letters and
//    common look-alike characters are ignored when comparing); NOID itself is the network coin, never a token;
//  - invisible and direction-changing characters are removed and the name gets "· hidden characters removed",
//    except a joiner between two emoji, which is part of the emoji (family, profession emoji).
const HIDDEN = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFE00-\uFE0E\uFEFF\uFFA0\uFFF9-\uFFFB]|[\u{E0000}-\u{E007F}]/gu;
const EMOJI = /\p{Extended_Pictographic}/u;
// Look-alike letters (Cyrillic, Greek, digits and symbols) mapped to the Latin letter they imitate.
const LOOK = { 'а': 'a', 'α': 'a', 'à': 'a', '@': 'a', '4': 'a', 'ԁ': 'd', 'ɗ': 'd', 'ď': 'd', 'ð': 'd', 'е': 'e', 'ε': 'e', '3': 'e', 'і': 'i', 'ı': 'i', 'ι': 'i', 'í': 'i', '1': 'i', 'l': 'i', '|': 'i', '!': 'i', 'ӏ': 'i',
  'п': 'n', 'ո': 'n', 'η': 'n', 'ñ': 'n', 'о': 'o', 'ο': 'o', 'σ': 'o', '0': 'o', 'º': 'o', 'ø': 'o', 'ö': 'o', 'ӧ': 'o', 'р': 'p', 'ρ': 'p', 'г': 'r', 'ʀ': 'r', 'ѕ': 's', '5': 's', '$': 's', 'у': 'y', 'Ν': 'n', 'Ο': 'o', 'Ι': 'i', 'Α': 'a', 'Ρ': 'p', 'Ꭰ': 'd' };
/** Remove hidden characters; a zero-width joiner stays only between two emoji. Returns { text, removed }. */
export function stripHidden(name) {
  const s = [...String(name ?? '')]; let out = '', removed = false;
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (c === '\u200D' && i > 0 && i < s.length - 1) { let j = i - 1; while (j > 0 && (s[j] === '\uFE0F' || /[\u{1F3FB}-\u{1F3FF}]/u.test(s[j]))) j--; if (EMOJI.test(s[j]) && EMOJI.test(s[i + 1])) { out += c; continue; } } // skin tones and the presentation selector can sit between the emoji and the joiner
    if (c === '\uFE0F' && i > 0 && EMOJI.test(s[i - 1])) { out += c; continue; } // emoji presentation selector after an emoji
    if (HIDDEN.test(c) || c === '\u200D') { HIDDEN.lastIndex = 0; removed = true; continue; } HIDDEN.lastIndex = 0; out += c; }
  return { text: out, removed };
}
/** The letters a name reads as, for comparing: hidden characters gone, full-width and accents folded, look-alikes mapped. */
export function readsAs(name) {
  let s = stripHidden(name).text.normalize('NFKC').toLowerCase();
  s = [...s].map(c => LOOK[c] ?? c).join('').normalize('NFKD').replace(/[\u0300-\u036F]/g, '');
  return [...s].map(c => LOOK[c] ?? c).join('').replace(/[^a-z]/g, '');
}
/** True when a token or collection name reads like the NOID coin or Parano1d. */
export const imitatesNoid = name => { const r = readsAs(name); return r.includes('noid') || r.includes('parano'); };
/** The name to show, with its marks. Returns { text, marks: [...] } where marks are 'Not NOID' and/or 'hidden characters removed'. */
export function safeName(name, { max = 64 } = {}) {
  // Idempotent: a name that already carries its marks (from an earlier safeLabel) never gets them twice.
  const h = stripHidden(name), marks = []; let text = h.text.replace(/\s+/g, ' ').trim().replace(/( · (Not NOID|hidden characters removed))+$/, '');
  // The "Not NOID" mark is gone (owner, 7 Dec): official tokens get a checkmark instead (official.js); look-alikes simply have none.
  if (h.removed) marks.push('hidden characters removed');
  if ([...text].length > max) text = [...text].slice(0, max - 1).join('') + '…';
  return { text, marks };
}
/** One line for a label: "Name · Not NOID · hidden characters removed". */
export const safeLabel = (name, opt) => { const r = safeName(name, opt); return [r.text || 'Unnamed', ...r.marks].join(' · '); };
