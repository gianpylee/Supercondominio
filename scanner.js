// Lettura della foto: riduzione, QR code / DataMatrix (pagoPA, bollettini) e, se serve, testo (OCR).

import { controllaPartitaIVA } from './util.js';

// Carica la foto, la orienta e prepara: una tela grande per la lettura e una foto piccola da salvare.
export async function preparaFoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const tela = (lato) => {
    const k = Math.min(1, lato / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  };
  const grande = tela(1800);
  const piccola = tela(900);
  const dataUrl = piccola.toDataURL('image/jpeg', 0.6);
  return { grande, dataUrl, kb: Math.round((dataUrl.length * 3) / 4 / 1024) };
}

// ---------- Codici a barre ----------
let jsQRPronto = null;
function caricaJsQR() {
  if (window.jsQR) return Promise.resolve();
  jsQRPronto ||= new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = './jsqr.js'; s.onload = ok; s.onerror = () => ko(new Error('Lettore QR non disponibile'));
    document.head.appendChild(s);
  });
  return jsQRPronto;
}

export async function leggiCodici(canvas) {
  const testi = [];
  if ('BarcodeDetector' in window) {
    try {
      const formati = await BarcodeDetector.getSupportedFormats();
      const voluti = ['qr_code', 'data_matrix'].filter((f) => formati.includes(f));
      if (voluti.length) {
        const trovati = await new BarcodeDetector({ formats: voluti }).detect(canvas);
        trovati.forEach((b) => testi.push(b.rawValue));
      }
    } catch (e) { console.warn('BarcodeDetector', e); }
  }
  if (!testi.length) {
    await caricaJsQR();
    // Prova a più dimensioni: a volte un QR piccolo si legge meglio ingrandito, uno grande ridotto.
    for (const lato of [canvas.width, 1200, 800]) {
      const k = Math.min(1, lato / canvas.width);
      const c = document.createElement('canvas');
      c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(canvas, 0, 0, c.width, c.height);
      const r = window.jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
      if (r?.data) { testi.push(r.data); break; }
    }
  }
  return testi;
}

// Interpreta il contenuto di un QR pagoPA o di un DataMatrix di bollettino PA.
export function interpretaCodice(testo) {
  if (!testo) return null;
  // QR pagoPA: PAGOPA|002|<codice avviso 18 cifre>|<CF ente 11 cifre>|<importo in centesimi>
  let m = testo.match(/PAGOPA\|\d{3}\|(\d{18})\|(\d{11})\|(\d+)/i);
  if (m) return { tipo: 'pagoPA', codiceAvviso: m[1], cfEnte: m[2], importo: parseInt(m[3], 10) };
  // DataMatrix bollettino postale PA: codfase=NBPA;18<avviso>12<conto>10<importo>3896<CF ente>...
  m = testo.match(/NBPA;18(\d{18})12(\d{12})10(\d{10})3896(\d{11})/);
  if (m) return { tipo: 'bollettino', codiceAvviso: m[1], conto: m[2], importo: parseInt(m[3], 10), cfEnte: m[4] };
  return null;
}

// ---------- Testo (OCR) ----------
let tesseractPronto = null;
function caricaTesseract() {
  if (window.Tesseract) return Promise.resolve();
  tesseractPronto ||= new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
    s.onload = ok; s.onerror = () => { tesseractPronto = null; ko(new Error('Serve una connessione internet per leggere il testo')); };
    document.head.appendChild(s);
  });
  return tesseractPronto;
}

export async function leggiTesto(canvas, avanzamento) {
  await caricaTesseract();
  const worker = await window.Tesseract.createWorker('ita', 1, {
    logger: (m) => { if (m.status === 'recognizing text' && avanzamento) avanzamento(Math.round(m.progress * 100)); },
  });
  try {
    const { data } = await worker.recognize(canvas);
    return data.text || '';
  } finally { await worker.terminate(); }
}

// Estrae dal testo letto: importi (in centesimi), date, codice avviso e partite IVA valide.
export function estraiDaTesto(testo) {
  const righe = testo.split(/\n+/);
  const importi = [];
  const reImp = /(?:€|eur(?:o)?)?\s*(\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+,\d{2})\b/gi;
  righe.forEach((riga) => {
    const chiave = /(importo|totale|da pagare|pagat|euro|eur|€)/i.test(riga);
    for (const m of riga.matchAll(reImp)) {
      const cent = parseInt(m[1].replace(/[.\s]/g, '').replace(',', ''), 10);
      if (cent > 0 && cent < 100000000) importi.push({ cent, chiave });
    }
  });
  // Prima gli importi su righe con parole chiave, poi il più alto.
  importi.sort((a, b) => (b.chiave - a.chiave) || (b.cent - a.cent));
  const unici = [...new Set(importi.map((i) => i.cent))];

  const date = [...testo.matchAll(/\b(\d{2})[/.-](\d{2})[/.-](\d{4})\b/g)]
    .map((m) => `${m[3]}-${m[2]}-${m[1]}`).filter((d) => !Number.isNaN(Date.parse(d)));
  const compatto = testo.replace(/(\d)[ .](?=\d)/g, '$1');
  const avviso = compatto.match(/(?<!\d)[0-3]\d{17}(?!\d)/)?.[0] || null;
  const piva = [...new Set((testo.match(/\b\d{11}\b/g) || []).filter(controllaPartitaIVA))];
  return { importi: unici, date: [...new Set(date)], codiceAvviso: avviso, partiteIva: piva };
}
