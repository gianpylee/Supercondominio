// Cifratura dei file di backup (AES-GCM con chiave derivata dalla password, PBKDF2-SHA256) e PIN di apertura.

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const daB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const ITERAZIONI = 250000;

async function chiave(password, sale) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sale, iterations: ITERAZIONI, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// Restituisce un oggetto con i dati cifrati: { app, cifrato: true, ..., dati: base64 }.
export async function cifra(obj, password) {
  const sale = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await chiave(password, sale);
  const dati = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(obj)));
  return { app: obj.app, cifrato: true, algoritmo: 'AES-GCM-256/PBKDF2-SHA256', iterazioni: ITERAZIONI, esportatoIl: obj.esportatoIl, dispositivo: obj.dispositivo,
    sale: b64(sale), iv: b64(iv), dati: b64(dati) };
}

export async function decifra(file, password) {
  try {
    const k = await chiave(password, daB64(file.sale));
    const chiaro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: daB64(file.iv) }, k, daB64(file.dati));
    return JSON.parse(dec.decode(chiaro));
  } catch { throw new Error('Password errata o file danneggiato'); }
}

// PIN: si salva solo un'impronta (SHA-256 con sale), mai il PIN.
export async function impronta(pin, sale) {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(`${sale}:${pin}`));
  return b64(h);
}
export const nuovoSale = () => b64(crypto.getRandomValues(new Uint8Array(16)));
