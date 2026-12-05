// Calcoli contabili. Tutti gli importi sono in centesimi interi, i millesimi in millesimi di millesimo
// (125,500 millesimi -> 125500), le percentuali in centesimi di punto (4,00% -> 400).

// ---------- Millesimi ----------
export const MILLE = 1000000; // 1000,000 millesimi

export function millDaTesto(txt) {
  let s = String(txt ?? '').trim().replace(/\s/g, '');
  if (s === '') return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,3})?$/.test(s)) return NaN;
  const [i, d = ''] = s.split('.');
  return parseInt(i, 10) * 1000 + parseInt((d + '000').slice(0, 3), 10);
}
export function millIT(v) {
  if (v == null) return '';
  const neg = v < 0; v = Math.abs(v);
  return `${neg ? '−' : ''}${Math.floor(v / 1000)},${String(v % 1000).padStart(3, '0')}`;
}

// ---------- Riparto con il metodo dei resti maggiori ----------
// totale: centesimi da ripartire; pesi: [{id, peso}] con peso intero > 0.
// Ogni quota = parte intera di (totale × peso / somma pesi); i centesimi avanzati vanno, uno per uno,
// a chi ha il resto più alto (a parità di resto, nell'ordine dell'elenco). La somma torna sempre al centesimo.
export function ripartisci(totale, pesi) {
  const validi = pesi.filter((p) => p.peso > 0);
  const P = validi.reduce((s, p) => s + BigInt(p.peso), 0n);
  if (P === 0n) return { quote: new Map(), residuo: totale, sommaPesi: 0 };
  const segno = totale < 0 ? -1n : 1n;
  const T = BigInt(Math.abs(totale));
  const righe = validi.map((p, i) => {
    const prod = T * BigInt(p.peso);
    return { id: p.id, base: prod / P, resto: prod % P, i };
  });
  let avanzo = T - righe.reduce((s, r) => s + r.base, 0n);
  const ordine = [...righe].sort((a, b) => (b.resto > a.resto ? 1 : b.resto < a.resto ? -1 : a.i - b.i));
  for (const r of ordine) { if (avanzo <= 0n) break; r.base += 1n; avanzo -= 1n; }
  const quote = new Map(righe.map((r) => [r.id, Number(r.base * segno)]));
  const somma = [...quote.values()].reduce((s, v) => s + v, 0);
  return { quote, residuo: totale - somma, sommaPesi: Number(P) };
}

// Arrotondamento al centesimo "metà per eccesso" di (importo × perc / 10000).
export function percentualeDi(importo, perc) {
  const segno = importo < 0 ? -1n : 1n;
  const v = (BigInt(Math.abs(importo)) * BigInt(perc) + 5000n) / 10000n;
  return Number(v * segno);
}

// ---------- Spese ----------
export const ritenutaDa = (imponibile, aliquota) => (imponibile && aliquota ? percentualeDi(imponibile, aliquota) : 0);
// Quanto va pagato al fornitore: totale documento meno ritenuta (che si versa con F24).
export const nettoDaPagare = (s) => (s.totale || 0) - (s.ritenuta || 0);

export function statoSpesa(spesa, pagamentiSpesa) {
  if (spesa.annullata) return { stato: 'annullata', pagato: 0, residuo: 0, netto: nettoDaPagare(spesa) };
  const pagato = pagamentiSpesa.reduce((s, p) => s + p.importo, 0);
  const netto = nettoDaPagare(spesa);
  const residuo = netto - pagato;
  const stato = pagato === 0 ? 'da pagare' : residuo > 0 ? 'parziale' : 'pagata';
  return { stato, pagato, residuo, netto };
}

export function pesiTabella(tabella) {
  return (tabella?.quote || []).filter((q) => q.mill > 0).map((q) => ({ id: q.unitaId, peso: q.mill }));
}
export function sommaTabella(tabella) {
  return (tabella?.quote || []).reduce((s, q) => s + (q.mill || 0), 0);
}
export const tabellaQuadra = (t) => t.criterio !== 'millesimi' || sommaTabella(t) === MILLE;

const attivaIl = (t, data) => (!t.dal || t.dal <= data) && (!t.al || t.al >= data);

// Riparto di una spesa per unità, con eventuale divisione proprietario/inquilino.
export function ripartoSpesa(spesa, tabella, unita, titolarita, voce) {
  const perc = voce?.percInquilino || 0;
  const { quote, residuo } = ripartisci(spesa.totale || 0, pesiTabella(tabella));
  const righe = unita.filter((u) => quote.has(u.id)).map((u) => {
    const quota = quote.get(u.id);
    const peso = tabella.quote.find((q) => q.unitaId === u.id).mill;
    const inquilino = titolarita.some((t) => t.unitaId === u.id && t.ruolo === 'inquilino' && attivaIl(t, spesa.data));
    const quotaInq = inquilino && perc ? percentualeDi(quota, perc) : 0;
    return { unita: u, peso, quota, quotaInq, quotaProp: quota - quotaInq };
  });
  return { righe, totale: spesa.totale || 0, residuo };
}

// ---------- Conti: cassa, conto, anticipi dell'amministratore ----------
// Movimenti: { da: 'cassa'|'conto'|'esterno'|'amministratore', a: ..., importo } (storni con importo negativo).
export function saldiConti(movimenti, pagamenti) {
  const s = { cassa: 0, conto: 0, anticipi: 0 };
  for (const m of movimenti) {
    if (m.a in s) s[m.a] += m.importo;
    if (m.da in s) s[m.da] -= m.importo;
    if (m.a === 'amministratore') s.anticipi -= m.importo; // rimborso all'amministratore
  }
  for (const p of pagamenti) {
    if (p.metodo === 'cassa') s.cassa -= p.importo;
    else if (p.metodo === 'conto') s.conto -= p.importo;
    else if (p.metodo === 'anticipo') s.anticipi += p.importo; // debito del condominio verso l'amministratore
  }
  return s;
}

// ---------- Voci standard ----------
// tabella: nome della tabella da usare se esiste nel condominio (altrimenti la prima "proprietà").
export const VOCI_STANDARD = [
  ['Pulizia parti comuni', 'ordinaria', 'Proprietà generale'],
  ['Energia elettrica parti comuni', 'ordinaria', 'Proprietà generale'],
  ['Acqua', 'ordinaria', 'Proprietà generale'],
  ['Ascensore – manutenzione', 'ordinaria', 'Ascensore'],
  ['Ascensore – energia e verifiche', 'ordinaria', 'Ascensore'],
  ['Assicurazione fabbricato', 'ordinaria', 'Proprietà generale'],
  ['Compenso amministratore', 'ordinaria', 'Proprietà generale'],
  ['Manutenzione ordinaria', 'ordinaria', 'Proprietà generale'],
  ['Verde e giardino', 'ordinaria', 'Proprietà generale'],
  ['Disinfestazione', 'ordinaria', 'Proprietà generale'],
  ['Verifiche periodiche (antincendio, impianti)', 'ordinaria', 'Proprietà generale'],
  ['Spese bancarie e postali', 'ordinaria', 'Proprietà generale'],
  ['Cancelleria e spese varie', 'ordinaria', 'Proprietà generale'],
  ['Lavori straordinari', 'straordinaria', 'Proprietà generale'],
];

// ---------- Abbinamento di un pagamento letto dalla foto ----------
// letto: { importo?, codiceAvviso?, cfEnte?, date? }; candidati: [{spesa, stato, fornitore}]
export function abbinamenti(letto, candidati) {
  const out = [];
  for (const c of candidati) {
    if (c.stato.stato === 'pagata' || c.stato.stato === 'annullata') continue;
    let punti = 0; const motivi = [];
    if (letto.codiceAvviso && c.spesa.codiceAvviso && letto.codiceAvviso === c.spesa.codiceAvviso) { punti += 100; motivi.push('stesso codice avviso'); }
    const piva = c.fornitore && [c.fornitore.partitaIva, c.fornitore.codiceFiscale].filter(Boolean);
    if (letto.cfEnte && piva?.includes(letto.cfEnte)) { punti += 30; motivi.push('stesso fornitore'); }
    if (letto.importo != null) {
      if (letto.importo === c.stato.residuo) { punti += 40; motivi.push('importo uguale al residuo'); }
      else if (letto.importo === c.stato.netto) { punti += 30; motivi.push('importo uguale'); }
    }
    if (punti > 0) out.push({ ...c, punti, motivi });
  }
  return out.sort((a, b) => b.punti - a.punti || (a.spesa.scadenza || '').localeCompare(b.spesa.scadenza || ''));
}
