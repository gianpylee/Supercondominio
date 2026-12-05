// Funzioni di servizio: formattazione, validazioni, importi in centesimi.

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

export const oraISO = () => new Date().toISOString();

// ---------- Date ----------
// Le date si salvano come 'aaaa-mm-gg' e si mostrano come gg/mm/aaaa.
export function dataIT(iso) {
  if (!iso) return '';
  const [a, m, g] = iso.slice(0, 10).split('-');
  return `${g}/${m}/${a}`;
}
export function dataOraIT(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function giorniTra(isoDa, isoA) {
  const a = new Date(isoDa.slice(0, 10) + 'T00:00:00');
  const b = new Date(isoA.slice(0, 10) + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}
export const oggi = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ---------- Importi ----------
// Tutti gli importi si salvano in centesimi interi (es. 1234,56 € -> 123456).
export function euroDaCent(cent) {
  const neg = cent < 0;
  const v = Math.abs(cent);
  const intero = Math.floor(v / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const dec = String(v % 100).padStart(2, '0');
  return `${neg ? '−' : ''}${intero},${dec} €`;
}
// Converte un testo "1.234,56" o "1234.56" in centesimi interi senza passare per i decimali in virgola mobile.
export function centDaTesto(txt) {
  if (txt == null) return null;
  let s = String(txt).trim().replace(/\s|€/g, '');
  if (s === '') return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return NaN;
  const [i, d = ''] = s.split('.');
  const c = parseInt(i, 10) * 100 + parseInt((d + '00').slice(0, 2), 10);
  return neg ? -c : c;
}

// Percentuali con 2 decimali salvate come interi in centesimi di punto (50,00% -> 5000).
export function percDaTesto(txt) {
  const c = centDaTesto(txt);
  return c;
}
export function percIT(v) {
  if (v == null) return '';
  return (v / 100).toFixed(2).replace('.', ',') + ' %';
}

// ---------- Validazioni ----------
const DISPARI = (() => {
  const m = {};
  const val = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
  '0123456789'.split('').forEach((c, i) => (m[c] = val[i]));
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((c, i) => (m[c] = val[i]));
  return m;
})();
const pari = (c) => (/\d/.test(c) ? Number(c) : c.charCodeAt(0) - 65);

export function controllaPartitaIVA(s) {
  if (!/^\d{11}$/.test(s)) return false;
  let t = 0;
  for (let i = 0; i < 10; i++) {
    let n = Number(s[i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    t += n;
  }
  return (10 - (t % 10)) % 10 === Number(s[10]);
}

// Codice fiscale: 16 caratteri (persone) oppure 11 cifre (condomini, società).
export function controllaCodiceFiscale(s) {
  if (!s) return false;
  s = s.toUpperCase();
  if (/^\d{11}$/.test(s)) return controllaPartitaIVA(s);
  if (!/^[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(s)) return false;
  let t = 0;
  for (let i = 0; i < 15; i++) t += i % 2 === 0 ? DISPARI[s[i]] : pari(s[i]);
  return String.fromCharCode(65 + (t % 26)) === s[15];
}

export function controllaIBAN(s) {
  if (!s) return false;
  s = s.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith('IT') && s.length !== 27) return false;
  const r = s.slice(4) + s.slice(0, 4);
  let resto = 0;
  for (const c of r) {
    const n = /\d/.test(c) ? c : String(c.charCodeAt(0) - 55);
    for (const d of n) resto = (resto * 10 + Number(d)) % 97;
  }
  return resto === 1;
}
export const formattaIBAN = (s) => (s || '').replace(/\s/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim();

export const controllaEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
