// Esportazioni: Excel (.xlsx) con la libreria SheetJS caricata solo quando serve, e PDF tramite la stampa del browser.

let pronto = null;
function caricaXLSX() {
  if (window.XLSX) return Promise.resolve();
  pronto ||= new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = './xlsx.mini.min.js';
    s.onload = ok;
    s.onerror = () => { pronto = null; ko(new Error('Libreria Excel non disponibile')); };
    document.head.appendChild(s);
  });
  return pronto;
}

// Nome di file sicuro: solo lettere, numeri, spazi, punto, trattino e trattino basso.
export const nomeFile = (t) => t.normalize('NFKD').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim();

// fogli: [{ nome, righe: [[...]], formati: { indiceColonna: 'euro' | 'perc' }, larghezze: [n...] }]
export async function scaricaExcel(file, fogli) {
  await caricaXLSX();
  const X = window.XLSX;
  const wb = X.utils.book_new();
  const usati = new Set();
  for (const f of fogli) {
    const ws = X.utils.aoa_to_sheet(f.righe);
    const rng = X.utils.decode_range(ws['!ref'] || 'A1');
    for (let r = rng.s.r; r <= rng.e.r; r++) {
      for (const [col, tipo] of Object.entries(f.formati || {})) {
        const cell = ws[X.utils.encode_cell({ r, c: +col })];
        if (cell && cell.t === 'n') cell.z = tipo === 'perc' ? '0.0%' : '#,##0.00 "€"';
      }
    }
    ws['!cols'] = (f.larghezze || []).map((w) => ({ wch: w }));
    let nome = nomeFile(f.nome).slice(0, 31) || 'Foglio';
    while (usati.has(nome)) nome = nome.slice(0, 28) + ' ' + usati.size;
    usati.add(nome);
    X.utils.book_append_sheet(wb, ws, nome);
  }
  X.writeFile(wb, nomeFile(file) + '.xlsx');
}

// PDF: stampa tutta la pagina oppure solo le sezioni indicate (il browser offre "Salva come PDF").
export function stampa(sezioni = null) {
  const tutte = [...document.querySelectorAll('details.sez')];
  const aperte = tutte.map((d) => d.open);
  tutte.forEach((d) => (d.open = true));
  if (sezioni) {
    document.body.classList.add('stampa-sezione');
    sezioni.forEach((el) => el.classList.add('da-stampare'));
  }
  const pulisci = () => {
    document.body.classList.remove('stampa-sezione');
    document.querySelectorAll('.da-stampare').forEach((el) => el.classList.remove('da-stampare'));
    tutte.forEach((d, i) => (d.open = aperte[i]));
    window.removeEventListener('afterprint', pulisci);
  };
  window.addEventListener('afterprint', pulisci);
  setTimeout(() => window.print(), 150);
}
