// Sealed extension records (owner decision 8 Dec 2026): market order alerts (the read-only key, order labels, counts)
// are kept encrypted in chrome.storage.local instead of as plain JSON, like gift cards and receipts on the website.
// - The key is an AES-256-GCM key made by this extension with extractable = false and kept in the extension's own
//   IndexedDB, so its bytes can't be read out, copied off with the profile files or synced. The service worker and the
//   wallet pages share it (same extension origin).
// - Nothing changes for the person: alerts work without unlocking the wallet, as before.
// - An old plain copy is sealed the first time it is read. If this browser can't keep a key, it stays plain, as before.
// - Removing the extension erases both the storage and the key.
const DB = 'p1w-ext-sealed-v1', MARK = 'p1wsealed1.';
let keyP = null, keyProvider = null;
const b64 = u8 => btoa(String.fromCharCode(...u8)), unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const ad = name => new TextEncoder().encode('p1w-ext/' + name);

function idbKey() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('k');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result, done = v => { try { db.close(); } catch {} resolve(v); }, fail = e => { try { db.close(); } catch {} reject(e); };
      const get = db.transaction('k', 'readonly').objectStore('k').get('k1');
      get.onerror = () => fail(get.error);
      get.onsuccess = async () => {
        if (get.result) return done(get.result);
        try {
          const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
          const tx = db.transaction('k', 'readwrite'); tx.objectStore('k').add(k, 'k1');
          tx.oncomplete = () => done(k);
          tx.onerror = () => { try { const g = db.transaction('k', 'readonly').objectStore('k').get('k1'); g.onsuccess = () => g.result ? done(g.result) : fail(tx.error); g.onerror = () => fail(tx.error); } catch (e) { fail(e); } };
        } catch (e) { fail(e); }
      };
    };
  });
}
function key() { if (!keyP) keyP = (keyProvider ? keyProvider() : idbKey()).catch(() => null); return keyP; }

export const isSealed = v => typeof v === 'string' && v.startsWith(MARK);

async function seal(name, value) {
  const k = await key(); if (!k) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ad(name) }, k, new TextEncoder().encode(JSON.stringify(value))));
  return MARK + b64(iv) + '.' + b64(ct);
}
async function unseal(name, raw) {
  const k = await key(); if (!k) return null;
  const [iv, ct] = raw.slice(MARK.length).split('.');
  try { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: ad(name) }, k, unb64(ct)))); } catch { return null; }
}

/** Read a sealed record (null if missing or unreadable). A plain old copy is sealed in place. */
export async function getSealed(name) {
  const raw = (await chrome.storage.local.get(name))[name];
  if (raw == null) return null;
  if (isSealed(raw)) return unseal(name, raw);
  const sealed = await seal(name, raw); if (isSealed(sealed)) await chrome.storage.local.set({ [name]: sealed });
  return raw;
}
/** Write a sealed record (null removes it). */
export async function setSealed(name, value) {
  if (value == null) return chrome.storage.local.remove(name);
  return chrome.storage.local.set({ [name]: await seal(name, value) });
}
/** Tests only: supply the key (and reset the cached one). */
export function setKeyProviderForTests(fn) { keyProvider = fn; keyP = null; }
