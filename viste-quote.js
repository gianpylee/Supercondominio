// Fase 3: piani rate (in vigore o da preventivo), saldi pregressi, incassi, estratti conto, morosi e solleciti.

import * as db from './db.js';
import { esc, dataIT, oggi, euroDaCent, centDaTesto, percIT, uid, giorniTra, formattaIBAN } from './util.js';
import {
  ripartisci, pesiTabella, dividiInRate, generaScadenze, quoteDaPreventivo, allocaIncassi, situazione,
} from './contabilita.js';
import { caricaContabilita, MEZZI_INCASSO, schedaMovimento, nomiTitolari, avvisoEsercizioChiuso } from './viste-contabili.js';
import {
  stato, $main, toast, conferma, apriModulo, nomeSoggetto, nomeUnita, ridisegna, campoRicerca, collegaRicerca,
} from './ui.js';

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const meseAnno = (iso) => `${MESI[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
const attivaIl = (t, data) => (!t.dal || t.dal <= data) && (!t.al || t.al >= data);
const RUOLI_PROP = ['proprietario', 'nudo proprietario', 'usufruttuario'];
const centInput = (v) => (v == null || v === 0 ? '' : (v / 100).toFixed(2).replace('.', ','));

// ---------- Dati ----------
export async function caricaQuote(c) {
  const d = await caricaContabilita(c);
  const [piani, rate, solleciti, soggetti] = await Promise.all([
    db.tutti('piani', 'condominioId', c.id), db.tutti('rate', 'condominioId', c.id), db.tutti('solleciti', 'condominioId', c.id), db.tutti('soggetti'),
  ]);
  const S = Object.fromEntries(soggetti.map((s) => [s.id, s]));
  const P = Object.fromEntries(piani.map((p) => [p.id, p]));
  const rateValide = rate.filter((r) => r.pianoId === 'pregresso' || r.pianoId === 'conguaglio' || (P[r.pianoId] && !P[r.pianoId].annullato));
  // "Conti" dei condòmini: unità + intestatario (proprietario o inquilino).
  const conti = new Map();
  const conto = (unitaId, intest) => {
    const k = `${unitaId}|${intest}`;
    if (!conti.has(k)) conti.set(k, { k, unita: d.U[unitaId], intestatario: intest, rate: [], incassi: [], solleciti: [] });
    return conti.get(k);
  };
  for (const u of d.unita) conto(u.id, 'proprietario');
  for (const r of rateValide) if (d.U[r.unitaId]) conto(r.unitaId, r.intestatario || 'proprietario').rate.push(r);
  for (const i of d.incassi) if (d.U[i.unitaId]) conto(i.unitaId, i.intestatario || 'proprietario').incassi.push(i);
  for (const s of solleciti) if (d.U[s.unitaId]) conto(s.unitaId, s.intestatario || 'proprietario').solleciti.push(s);
  const oggiIso = oggi();
  for (const x of conti.values()) {
    const ruoli = x.intestatario === 'inquilino' ? ['inquilino'] : RUOLI_PROP;
    x.persone = d.titolarita.filter((t) => t.unitaId === x.unita.id && ruoli.includes(t.ruolo) && attivaIl(t, oggiIso)).map((t) => S[t.soggettoId]).filter(Boolean);
    x.sit = situazione(x.rate, x.incassi, oggiIso);
  }
  const elenco = [...conti.values()].sort((a, b) => (a.unita.scala || '').localeCompare(b.unita.scala || '')
    || (a.unita.interno || '').localeCompare(b.unita.interno || '', 'it', { numeric: true }) || a.intestatario.localeCompare(b.intestatario));
  return { ...d, piani, P, rate: rateValide, solleciti, S, conti, elenco };
}
const nomiConto = (x) => x.persone.map(nomeSoggetto).join(', ') || (x.intestatario === 'inquilino' ? 'Inquilino' : 'Nessun proprietario attivo');
const etichettaConto = (x) => `${nomeUnita(x.unita)}${x.intestatario === 'inquilino' ? ' · inquilino' : ''}`;

// ---------- Messaggi WhatsApp / email ----------
function numeroWhatsApp(tel) {
  let n = (tel || '').replace(/[^\d+]/g, '');
  if (n.startsWith('+')) n = n.slice(1);
  else if (n.startsWith('00')) n = n.slice(2);
  else if (n.length >= 9 && n.length <= 10) n = '39' + n;
  return n.length >= 8 ? n : '';
}
export function bottoniInvio(persone, oggetto, testo, dataAttr = '') {
  const btn = [];
  for (const p of persone) {
    const wa = numeroWhatsApp(p.telefono);
    if (wa) btn.push(`<a class="btn piccolo wa" target="_blank" rel="noopener" ${dataAttr} data-canale="whatsapp" href="https://wa.me/${wa}?text=${encodeURIComponent(testo)}">WhatsApp ${esc(p.nome || p.ragioneSociale || '')}</a>`);
    const mail = p.pec || p.email;
    if (p.email) btn.push(`<a class="btn piccolo" ${dataAttr} data-canale="email" href="mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(oggetto)}&body=${encodeURIComponent(testo)}">Email ${esc(p.nome || '')}</a>`);
    if (p.pec && p.pec !== p.email) btn.push(`<a class="btn piccolo" ${dataAttr} data-canale="pec" href="mailto:${encodeURIComponent(p.pec)}?subject=${encodeURIComponent(oggetto)}&body=${encodeURIComponent(testo)}">PEC ${esc(p.nome || '')}</a>`);
    if (!mail && !wa) btn.push(`<span class="tenue">${esc(nomeSoggetto(p))}: nessun telefono o email in anagrafica</span>`);
  }
  const senzaConsenso = persone.filter((p) => !p.consensoDigitale);
  return `<div class="azioni-riga">${btn.join('')}
    <button class="btn piccolo" data-copia="${esc(testo)}">Copia testo</button></div>
    ${senzaConsenso.length ? `<p class="tenue">Senza consenso alle comunicazioni digitali: ${senzaConsenso.map((p) => esc(nomeSoggetto(p))).join(', ')}</p>` : ''}`;
}
export function collegaCopia(root = $main) {
  root.querySelectorAll('[data-copia]').forEach((b) => (b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copia); toast('Testo copiato'); } catch { toast('Copia non riuscita', 'ko'); }
  }));
}
export async function firma() { return (await db.leggiImpostazione('utente', 'Amministratore')) || 'Amministratore'; }

function descrizioneCoperte(coperte, R) {
  return coperte.map((x) => {
    const r = R[x.rataId];
    const parz = x.importo < r.importo;
    return `${r.descrizioneBreve || r.descrizione}${parz ? ` (parziale ${euroDaCent(x.importo)})` : ''}`;
  }).join(', ');
}

// =============== PIANI RATE ===============

export async function vistaPiani(c) {
  const q = await caricaQuote(c);
  const prova = c.codiceFiscale === '97123456788' && !q.piani.length;
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <p class="tenue">Un piano rate contiene le quote di un esercizio. Puoi registrare il piano già in vigore così com'è, oppure calcolarlo da un preventivo.</p>
    ${prova ? '<button class="btn primario pieno" id="b-prova3">Carica piano rate e incassi di prova</button>' : ''}
    <div class="lista">${q.piani.sort((a, b) => b.dal.localeCompare(a.dal)).map((p) => {
      const rr = q.rate.filter((r) => r.pianoId === p.id);
      const tot = rr.reduce((s, r) => s + r.importo, 0);
      return `<a class="voce ${p.annullato ? 'spenta' : ''}" href="#/piano/${p.id}"><b>${esc(p.nome)}</b><span class="importo">${euroDaCent(tot)}</span>
        <small>${dataIT(p.dal)} – ${dataIT(p.al)} · ${p.nRate} rate · ${p.gestione}</small>
        <small>${{ quota: 'Quota annua per unità', importi: 'Importi per rata', preventivo: 'Da preventivo' }[p.metodo]}${rr.length ? '' : ' · <span class="rosso-t">rate non ancora generate</span>'}${p.annullato ? ' · annullato' : ''}</small></a>`;
    }).join('') || '<p class="tenue">Nessun piano rate.</p>'}</div>
    <button class="fab" id="b-nuovo" aria-label="Nuovo piano">+</button>`;
  document.getElementById('b-nuovo').onclick = () => nuovoPiano(c, q);
  document.getElementById('b-prova3')?.addEventListener('click', async () => {
    const { caricaProvaFase3 } = await import('./seed.js');
    await caricaProvaFase3(c); toast('Piano e incassi di prova caricati'); ridisegna();
  });
}

// Esercizio proposto: quello in corso, oppure il successivo se mancano meno di 3 mesi alla fine.
function periodoPredefinito(c) {
  const mese = Number(c.meseInizioEsercizio) || 1;
  const o = oggi();
  const mOggi = +o.slice(5, 7), aOggi = +o.slice(0, 4);
  let anno = mOggi >= mese ? aOggi : aOggi - 1;
  const mesiPassati = (mOggi - mese + 12) % 12;
  if (mesiPassati >= 9) anno += 1;
  const dal = `${anno}-${String(mese).padStart(2, '0')}-01`;
  const fine = new Date(anno + 1, mese - 1, 0);
  const al = `${fine.getFullYear()}-${String(fine.getMonth() + 1).padStart(2, '0')}-${String(fine.getDate()).padStart(2, '0')}`;
  return { dal, al, anno };
}

function nuovoPiano(c, q) {
  const { dal, al, anno } = periodoPredefinito(c);
  apriModulo({
    titolo: 'Nuovo piano rate',
    schema: [
      { k: 'nome', l: 'Nome', t: 'text', obbl: true, pred: `Ordinario ${dal.slice(0, 4) === al.slice(0, 4) ? anno : dal.slice(0, 4) + '/' + al.slice(2, 4)}` },
      { k: 'gestione', l: 'Gestione', t: 'select', opzioni: [['ordinaria', 'Ordinaria'], ['straordinaria', 'Straordinaria']], pred: 'ordinaria' },
      { k: 'dal', l: 'Esercizio dal', t: 'date', obbl: true, pred: dal },
      { k: 'al', l: 'Esercizio al', t: 'date', obbl: true, pred: al },
      { k: 'nRate', l: 'Numero di rate', t: 'int', obbl: true, pred: 12, aiuto: '12 = mensili, 4 = trimestrali, 2 = semestrali' },
      { k: 'giorno', l: 'Giorno di scadenza nel mese', t: 'int', obbl: true, pred: Number(c.giornoScadenzaRate) || 10 },
      { k: 'fondoId', l: 'Alimenta il fondo speciale', t: 'select', vuota: true, opzioni: (q.fondi || []).map((f) => [f.id, f.nome]), se: (v) => v.gestione === 'straordinaria' && (q.fondi || []).length > 0 },
      { k: 'metodo', l: 'Come inserisci le quote', t: 'select', pred: 'quota', opzioni: [
        ['quota', 'A · Quota annua per unità (piano in vigore)'], ['importi', 'B · Importo di ogni rata per unità (piano in vigore)'], ['preventivo', 'C · Calcolo da preventivo per voce']] },
    ],
    controlli: (x) => {
      const e = {};
      if (x.al < x.dal) e.al = 'Deve essere successiva all\'inizio';
      if (!(x.nRate >= 1 && x.nRate <= 24)) e.nRate = 'Da 1 a 24 rate';
      if (!(x.giorno >= 1 && x.giorno <= 31)) e.giorno = 'Da 1 a 31';
      return e;
    },
    onSalva: async (x) => {
      const p = await db.salva('piani', { ...x, condominioId: c.id, scadenze: generaScadenze(x.dal, x.nRate, x.giorno), quote: {}, importi: {}, preventivo: [] });
      setTimeout(() => { location.hash = `#/piano/${p.id}`; }, 50);
    },
  });
}

// Costruisce le rate di un piano. Restituisce { rate: [...], quoteAnnue: Map, totale, residuo, errori }.
function costruisciRate(p, q, valori) {
  const N = p.scadenze.length;
  const quoteAnnue = new Map(); // `${unitaId}|${intest}` -> importi per rata
  let totalePrev = null, residuo = 0;
  if (p.metodo === 'quota') {
    for (const u of q.unita) { const v = valori.quote[u.id] || 0; if (v) quoteAnnue.set(`${u.id}|proprietario`, dividiInRate(v, N)); }
  } else if (p.metodo === 'importi') {
    for (const u of q.unita) { const arr = valori.importi[u.id] || []; if (arr.some((v) => v)) quoteAnnue.set(`${u.id}|proprietario`, p.scadenze.map((_, i) => arr[i] || 0)); }
  } else {
    const conInq = new Set(q.titolarita.filter((t) => t.ruolo === 'inquilino' && attivaIl(t, p.dal)).map((t) => t.unitaId));
    const info = valori.preventivo.filter((x) => x.importo).map((x) => {
      const v = q.V[x.voceId];
      return { importo: x.importo, tabella: q.T[v?.tabellaId], percInquilino: v?.percInquilino || 0, voce: v };
    });
    const r = quoteDaPreventivo(info, conInq);
    totalePrev = r.totale; residuo = r.residuo;
    for (const [uidU, o] of r.quote) {
      if (o.prop) quoteAnnue.set(`${uidU}|proprietario`, dividiInRate(o.prop, N));
      if (o.inq) quoteAnnue.set(`${uidU}|inquilino`, dividiInRate(o.inq, N));
    }
  }
  const rate = [];
  for (const [k, importi] of quoteAnnue) {
    const [unitaId, intestatario] = k.split('|');
    importi.forEach((importo, i) => {
      if (!importo) return;
      const scad = p.scadenze[i];
      rate.push({
        condominioId: p.condominioId, pianoId: p.id, unitaId, intestatario, n: i + 1, scadenza: scad, importo,
        descrizione: `${p.nome} – rata ${i + 1}/${N} (${meseAnno(scad)})`, descrizioneBreve: N === 12 ? meseAnno(scad) : `rata ${i + 1}/${N} ${p.nome}`,
      });
    });
  }
  const totale = rate.reduce((s, r) => s + r.importo, 0);
  return { rate, quoteAnnue, totale, totalePrev, residuo };
}

export async function vistaPiano(c, id) {
  const q = await caricaQuote(c);
  const p = q.P[id];
  if (!p) { $main.innerHTML = '<a class="indietro" href="#/piani">‹ Piani</a><div class="card">Piano non trovato.</div>'; return; }
  const rateEsistenti = q.rate.filter((r) => r.pianoId === p.id);
  // Valori di lavoro (non ancora salvati) tenuti tra un ridisegno e l'altro.
  stato.bozzaPiano = stato.bozzaPiano?.id === p.id ? stato.bozzaPiano
    : { id: p.id, quote: { ...(p.quote || {}) }, importi: structuredClone(p.importi || {}), preventivo: structuredClone(p.preventivo || []), scadenze: [...p.scadenze] };
  const B = stato.bozzaPiano;
  const pv = { ...p, scadenze: B.scadenze };
  const N = B.scadenze.length;

  // Confronto con l'anno precedente (solo metodo C): preventivo del piano precedente e spese effettive.
  let confronto = {};
  if (p.metodo === 'preventivo') {
    const prec = q.piani.filter((x) => x.id !== p.id && x.gestione === p.gestione && x.dal < p.dal && !x.annullato).sort((a, b) => b.dal.localeCompare(a.dal))[0];
    const daP = `${+p.dal.slice(0, 4) - 1}${p.dal.slice(4)}`, alP = `${+p.al.slice(0, 4) - 1}${p.al.slice(4)}`;
    for (const v of q.voci) {
      const spese = q.spese.filter((s) => !s.annullata && s.voceId === v.id && s.data >= daP && s.data <= alP).reduce((s, x) => s + x.totale, 0);
      const prevPrec = prec?.preventivo?.find((x) => x.voceId === v.id)?.importo || 0;
      confronto[v.id] = { spese, prevPrec };
    }
  }

  const calc = costruisciRate(pv, q, B);
  const nomi = await nomiTitolari(q);
  const chi = (u) => (nomi[u.id] || ['nessun titolare']).join(' · ');
  const righeUnita = q.unita.map((u) => `<tr><td>${esc(nomeUnita(u))}<br><small class="tenue">${esc(chi(u))}</small></td>${['proprietario', 'inquilino'].map((int) => {
    const arr = calc.quoteAnnue.get(`${u.id}|${int}`);
    return int === 'inquilino' && ![...calc.quoteAnnue.keys()].some((k) => k.endsWith('|inquilino')) ? ''
      : `<td class="num">${arr ? euroDaCent(arr.reduce((s, v) => s + v, 0)) : '—'}</td>`;
  }).join('')}<td class="num">${(() => { const a = calc.quoteAnnue.get(`${u.id}|proprietario`); if (!a) return '—'; const min = Math.min(...a), max = Math.max(...a); return min === max ? euroDaCent(min) : `${euroDaCent(a[0])}…${euroDaCent(a[a.length - 1])}`; })()}</td></tr>`).join('');
  const haInq = [...calc.quoteAnnue.keys()].some((k) => k.endsWith('|inquilino'));

  let editor = '';
  if (p.metodo === 'quota') {
    editor = `<div class="card"><h3>Quota annua per unità</h3>
      <p class="tenue">Inserisci la quota annua attuale di ogni unità: viene divisa in ${N} rate uguali, con i centesimi di differenza sull'ultima.</p>
      <details class="aiuto-box"><summary>Oppure distribuisci un totale con una tabella</summary>
        <div class="due"><label>Totale annuo (€)<input id="d-tot" inputmode="decimal"></label>
        <label>Tabella<select id="d-tab">${q.tabelle.map((t) => `<option value="${t.id}">${esc(t.nome)}</option>`).join('')}</select></label></div>
        <button class="btn pieno" id="b-distribuisci">Distribuisci</button></details>
      <div class="griglia-mill">${q.unita.map((u) => `<label class="riga-mill"><span>${esc(nomeUnita(u))}<small>${esc(chi(u))}</small>${u.descrizione ? `<small>${esc(u.descrizione)}</small>` : ''}</span>
        <input class="mill imp-quota" data-u="${u.id}" inputmode="decimal" placeholder="0,00" value="${centInput(B.quote[u.id])}"></label>`).join('')}</div></div>`;
  } else if (p.metodo === 'importi') {
    editor = `<div class="card"><h3>Importo di ogni rata</h3>
      <p class="tenue">Scrivi l'importo della prima rata e usa ⇉ per copiarlo su tutte le rate dell'unità.</p>
      <div class="tabella-scorre"><table class="tab griglia-rate"><thead><tr><th>Unità</th><th></th>${B.scadenze.map((s, i) => `<th>${i + 1}<br><small>${meseAnno(s)}</small></th>`).join('')}</tr></thead><tbody>
      ${q.unita.map((u) => `<tr><td>${esc(nomeUnita(u))}<br><small class="tenue">${esc(chi(u))}</small></td><td><button class="btn piccolo" data-copia-riga="${u.id}" title="Copia la prima rata su tutte">⇉</button></td>
        ${B.scadenze.map((_, i) => `<td><input class="cella" data-u="${u.id}" data-i="${i}" inputmode="decimal" value="${centInput((B.importi[u.id] || [])[i])}"></td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>`;
  } else {
    const vv = q.voci.filter((v) => v.attiva !== false && v.tipo === p.gestione).sort((a, b) => a.nome.localeCompare(b.nome));
    editor = `<div class="card"><h3>Preventivo per voce</h3>
      <div class="tabella-scorre"><table class="tab"><thead><tr><th>Voce</th><th>Preventivo</th><th>Prev. anno prec.</th><th>Spese anno prec.</th></tr></thead><tbody>
      ${vv.map((v) => `<tr><td>${esc(v.nome)}<br><small class="tenue">${esc(q.T[v.tabellaId]?.nome || 'senza tabella')}</small></td>
        <td><input class="cella larga" data-voce="${v.id}" inputmode="decimal" value="${centInput(B.preventivo.find((x) => x.voceId === v.id)?.importo)}"></td>
        <td class="num">${euroDaCent(confronto[v.id]?.prevPrec || 0)}</td><td class="num">${euroDaCent(confronto[v.id]?.spese || 0)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Totale</td><td class="num">${euroDaCent(calc.totalePrev || 0)}</td>
        <td class="num">${euroDaCent(Object.values(confronto).reduce((s, x) => s + x.prevPrec, 0))}</td><td class="num">${euroDaCent(Object.values(confronto).reduce((s, x) => s + x.spese, 0))}</td></tr></tfoot></table></div>
      <button class="btn pieno" id="b-calcola">Ricalcola le quote</button></div>`;
  }

  $main.innerHTML = `<a class="indietro" href="#/piani">‹ Piani rate</a>
    <div class="card"><div class="riga-titolo"><h2>${esc(p.nome)}</h2>${p.annullato ? '<span class="etichetta grigia">annullato</span>' : ''}</div>
      <p class="tenue">${dataIT(p.dal)} – ${dataIT(p.al)} · gestione ${p.gestione} · ${N} rate</p>
      <details><summary>Scadenze delle rate</summary><div class="griglia-scad">${B.scadenze.map((s, i) => `<label>${i + 1}<input type="date" class="scad" data-i="${i}" value="${s}"></label>`).join('')}</div></details>
      <button class="btn piccolo" id="b-mod-piano">Modifica nome e periodo</button>
    </div>
    ${editor}
    <h3 class="titolo-sez">Anteprima quote</h3>
    <div class="card tabella-scorre"><table class="tab"><thead><tr><th>Unità</th><th>Annua ${haInq ? 'propr.' : ''}</th>${haInq ? '<th>Annua inquil.</th>' : ''}<th>Rata</th></tr></thead>
      <tbody>${righeUnita}</tbody><tfoot><tr><td>Totale</td><td class="num" colspan="${haInq ? 2 : 1}">${euroDaCent(calc.totale)}</td><td></td></tr></tfoot></table>
      ${p.metodo === 'preventivo' ? `<p class="quadratura ${calc.residuo === 0 && calc.totale === calc.totalePrev ? 'ok' : 'ko'}">Preventivo ${euroDaCent(calc.totalePrev || 0)} · in rate ${euroDaCent(calc.totale)} · differenza <b>${euroDaCent((calc.totalePrev || 0) - calc.totale)}</b></p>` : ''}
    </div>
    ${rateEsistenti.length ? `<p class="tenue">Rate attuali del piano: ${rateEsistenti.length} per ${euroDaCent(rateEsistenti.reduce((s, r) => s + r.importo, 0))}. Salvando vengono sostituite.</p>` : ''}
    ${!p.annullato ? '<button class="btn primario pieno grande" id="b-genera">Salva e genera le rate</button>' : ''}
    ${!p.annullato && rateEsistenti.length ? '<button class="btn pieno rosso-t" id="b-annulla-piano">Annulla il piano</button>' : ''}`;

  const leggiBozza = () => {
    $main.querySelectorAll('.imp-quota').forEach((i) => { const v = centDaTesto(i.value); B.quote[i.dataset.u] = Number.isNaN(v) ? NaN : v || 0; });
    $main.querySelectorAll('.cella[data-u]').forEach((i) => { const v = centDaTesto(i.value); (B.importi[i.dataset.u] ||= [])[+i.dataset.i] = Number.isNaN(v) ? NaN : v || 0; });
    $main.querySelectorAll('[data-voce]').forEach((i) => {
      const v = centDaTesto(i.value); const x = B.preventivo.find((y) => y.voceId === i.dataset.voce);
      if (x) x.importo = Number.isNaN(v) ? NaN : v || 0; else B.preventivo.push({ voceId: i.dataset.voce, importo: Number.isNaN(v) ? NaN : v || 0 });
    });
    $main.querySelectorAll('.scad').forEach((i) => { if (i.value) B.scadenze[+i.dataset.i] = i.value; });
  };
  const nonValidi = () => [...Object.values(B.quote), ...Object.values(B.importi).flat(), ...B.preventivo.map((x) => x.importo)].some((v) => Number.isNaN(v));
  $main.querySelectorAll('input').forEach((i) => (i.onchange = () => { leggiBozza(); if (nonValidi()) toast('Ci sono importi non validi (es. 125,50)', 'ko'); else ridisegna(); }));
  $main.querySelector('#b-calcola')?.addEventListener('click', () => { leggiBozza(); ridisegna(); });
  $main.querySelectorAll('[data-copia-riga]').forEach((b) => (b.onclick = () => {
    leggiBozza(); const u = b.dataset.copiaRiga; const v = (B.importi[u] || [])[0] || 0; B.importi[u] = B.scadenze.map(() => v); ridisegna();
  }));
  $main.querySelector('#b-distribuisci')?.addEventListener('click', () => {
    const tot = centDaTesto($main.querySelector('#d-tot').value);
    const t = q.T[$main.querySelector('#d-tab').value];
    if (!tot || Number.isNaN(tot) || !t) { toast('Inserisci il totale e scegli la tabella', 'ko'); return; }
    const { quote } = ripartisci(tot, pesiTabella(t));
    B.quote = Object.fromEntries(q.unita.map((u) => [u.id, quote.get(u.id) || 0]));
    ridisegna();
  });
  $main.querySelector('#b-mod-piano').onclick = () => apriModulo({
    titolo: 'Modifica piano', record: p,
    schema: [{ k: 'nome', l: 'Nome', t: 'text', obbl: true }, { k: 'dal', l: 'Dal', t: 'date', obbl: true }, { k: 'al', l: 'Al', t: 'date', obbl: true }],
    onSalva: (x) => db.salva('piani', x),
  });
  $main.querySelector('#b-genera')?.addEventListener('click', async () => {
    leggiBozza();
    if (nonValidi()) { toast('Ci sono importi non validi', 'ko'); return; }
    const pNuovo = { ...p, scadenze: [...B.scadenze], quote: B.quote, importi: B.importi, preventivo: B.preventivo.filter((x) => x.importo), generatoIl: new Date().toISOString() };
    const r = costruisciRate(pNuovo, q, B);
    if (!r.rate.length) { toast('Nessuna quota inserita', 'ko'); return; }
    if (p.metodo === 'preventivo' && r.residuo) { toast('Alcune voci non hanno tabella: correggi prima di generare', 'ko'); return; }
    const ok = await conferma({
      titolo: rateEsistenti.length ? 'Sostituire le rate?' : 'Generare le rate?',
      testo: `${r.rate.length} rate per un totale di ${euroDaCent(r.totale)}.${rateEsistenti.length ? ' Le rate attuali vengono sostituite; gli incassi già registrati vengono riabbinati automaticamente.' : ''}`,
      ok: 'Genera',
    });
    if (!ok) return;
    await db.salvaInsieme([
      ...rateEsistenti.map((x) => ({ archivio: 'rate', elimina: x.id })),
      ...r.rate.map((x) => ({ archivio: 'rate', record: x })),
      { archivio: 'piani', record: pNuovo },
    ], `Rate del piano ${p.nome}`);
    stato.bozzaPiano = null;
    toast('Rate generate'); ridisegna();
  });
  $main.querySelector('#b-annulla-piano')?.addEventListener('click', async () => {
    const ok = await conferma({ titolo: 'Annullare il piano?', testo: 'Le sue rate non saranno più dovute. Gli incassi già registrati restano e diventano credito o coprono altre rate.', ok: 'Annulla piano', pericolo: true });
    if (!ok) return;
    await db.salva('piani', { ...p, annullato: true }, 'Annullamento piano');
    toast('Piano annullato'); ridisegna();
  });
}

// =============== CONDÒMINI ED ESTRATTI CONTO ===============

export async function vistaCondomini(c) {
  const q = await caricaQuote(c);
  const lista = q.elenco.filter((x) => x.rate.length || x.incassi.length || x.intestatario === 'proprietario');
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    ${campoRicerca('condomini', 'Cerca nome o interno…')}
    <div class="lista" id="l-cond">${lista.map((x) => `<a class="voce" href="#/estratto/${x.unita.id}/${x.intestatario}"
      data-testo="${esc((etichettaConto(x) + ' ' + nomiConto(x)).toLowerCase())}">
      <b>${esc(nomiConto(x))}</b>${x.sit.scaduto ? `<span class="importo rosso-t">${euroDaCent(x.sit.scaduto)}</span>` : x.sit.credito ? `<span class="importo verde-t">+${euroDaCent(x.sit.credito)}</span>` : ''}
      <small>${esc(etichettaConto(x))}</small>
      <small>${x.sit.scaduto ? `<span class="rosso-t">scaduto da ${giorniTra(x.sit.primaScaduta, oggi())} giorni</span>` : x.rate.length ? 'in regola' : 'nessuna rata'}${x.sit.credito ? ' · credito ' + euroDaCent(x.sit.credito) : ''}</small></a>`).join('')}</div>`;
  collegaRicerca($main, 'condomini', (s) => $main.querySelectorAll('#l-cond .voce').forEach((v) => (v.hidden = s && !v.dataset.testo.includes(s))));
}

function testoPromemoria(c, x, iban, nomeFirma) {
  const oggiIso = oggi();
  const prossime = x.rate.filter((r) => r.importo > 0 && r.scadenza > oggiIso && (r.importo - (x.sit.pagato.get(r.id) || 0)) > 0).sort((a, b) => a.scadenza.localeCompare(b.scadenza)).slice(0, 3);
  return `${c.denominazione}
Promemoria quote condominiali – ${etichettaConto(x)}

${x.sit.scaduto ? `Importo scaduto da versare: ${euroDaCent(x.sit.scaduto)}\n` : 'Nessun importo scaduto.\n'}${prossime.length ? `Prossime rate:\n${prossime.map((r) => `- ${dataIT(r.scadenza)}: ${euroDaCent(r.importo - (x.sit.pagato.get(r.id) || 0))}`).join('\n')}\n` : ''}${x.sit.credito ? `Credito disponibile: ${euroDaCent(x.sit.credito)}\n` : ''}
${iban ? `IBAN del condominio: ${formattaIBAN(iban)}\n` : ''}
Cordiali saluti
${nomeFirma}`;
}

export async function vistaEstratto(c, unitaId, intest = 'proprietario') {
  const q = await caricaQuote(c);
  const x = q.conti.get(`${unitaId}|${intest}`);
  if (!x) { $main.innerHTML = '<a class="indietro" href="#/condomini">‹ Condòmini</a><div class="card">Conto non trovato.</div>'; return; }
  const R = Object.fromEntries(x.rate.map((r) => [r.id, r]));
  const nomeFirma = await firma();
  const movimenti = [
    ...x.rate.map((r) => ({ data: r.scadenza, tipo: 'rata', r })),
    ...x.incassi.map((i) => ({ data: i.data, tipo: 'incasso', i })),
  ].sort((a, b) => a.data.localeCompare(b.data) || (a.tipo === 'rata' ? -1 : 1));
  let saldo = 0;
  const righe = movimenti.map((m) => {
    if (m.tipo === 'rata') {
      saldo += m.r.importo;
      const pag = x.sit.pagato.get(m.r.id) || 0;
      const statoR = m.r.importo < 0 ? 'credito' : pag >= m.r.importo ? 'pagata' : pag > 0 ? 'parziale' : m.r.scadenza <= oggi() ? 'scaduta' : 'da scadere';
      return `<tr class="${statoR === 'scaduta' ? 'riga-ko' : ''}"><td>${dataIT(m.r.scadenza)}</td><td>${esc(m.r.descrizione)}<br><small class="tenue">${statoR}${statoR === 'parziale' ? ' · versati ' + euroDaCent(pag) : ''}</small></td>
        <td class="num">${m.r.importo > 0 ? euroDaCent(m.r.importo) : ''}</td><td class="num">${m.r.importo < 0 ? euroDaCent(-m.r.importo) : ''}</td><td class="num">${euroDaCent(saldo)}</td></tr>`;
    }
    const i = m.i;
    saldo -= i.importo; // lo storno ha importo negativo: riporta il saldo
    const det = x.sit.perFonte.get(i.id);
    return `<tr class="riga-apribile ${i.stornatoDa || i.stornoDi ? 'spenta' : ''}" data-inc="${i.id}"><td>${dataIT(i.data)}</td><td>Versamento ${i.numeroRicevuta ? 'ric. ' + i.numeroRicevuta : ''} · ${esc(i.mezzo || '')}${i.stornoDi ? ' (storno)' : i.stornatoDa ? ' (stornato)' : ''}
      ${det ? `<br><small class="tenue">copre: ${esc(descrizioneCoperte(det.coperte, R)) || '—'}${det.avanzo ? ' · avanzo ' + euroDaCent(det.avanzo) : ''}</small>` : ''}
      <br><small class="link-azioni">Tocca per ricevuta, cambia modo, storno ›</small></td>
      <td class="num"></td><td class="num">${euroDaCent(i.importo)}</td><td class="num">${euroDaCent(saldo)}</td></tr>`;
  }).join('');
  $main.innerHTML = `<a class="indietro" href="#/condomini">‹ Condòmini</a>
    <div class="card"><h2>${esc(nomiConto(x))}</h2><p class="tenue">${esc(etichettaConto(x))}</p>
      <div class="numeri"><div><b class="${x.sit.scaduto ? 'rosso-t' : ''}">${euroDaCent(x.sit.scaduto)}</b><span>scaduto</span></div>
        <div><b>${euroDaCent(x.sit.daScadere)}</b><span>da scadere</span></div><div><b class="verde-t">${euroDaCent(x.sit.credito)}</b><span>credito</span></div></div>
      <button class="btn primario pieno" id="b-incassa">Registra incasso</button>
      <details><summary>Invia promemoria</summary>${bottoniInvio(x.persone, `${c.denominazione} – promemoria quote`, testoPromemoria(c, x, c.iban, nomeFirma))}</details>
      ${x.sit.scaduto ? `<a class="btn pieno" href="#/morosi">Sollecito…</a>` : ''}
      <button class="btn pieno" id="b-pregresso">Saldo pregresso (debito/credito di partenza)</button></div>
    <h3 class="titolo-sez">Estratto conto</h3>
    <div class="card tabella-scorre"><table class="tab estratto"><thead><tr><th>Data</th><th>Descrizione</th><th>Dare</th><th>Avere</th><th>Saldo</th></tr></thead>
      <tbody>${righe || '<tr><td colspan="5">Nessun movimento.</td></tr>'}</tbody></table>
      <p class="tenue">Saldo positivo = il condòmino deve versare; negativo = ha versato in anticipo.</p></div>
    ${x.solleciti.length ? `<h3 class="titolo-sez">Solleciti inviati</h3><div class="lista">${x.solleciti.sort((a, b) => b.data.localeCompare(a.data)).map((s) => `<div class="voce"><b>${dataIT(s.data)} · ${esc(s.livello)}</b><small>${esc(s.canale)} · ${euroDaCent(s.importo)}</small></div>`).join('')}</div>` : ''}`;
  collegaCopia();
  $main.querySelector('#b-incassa').onclick = () => { stato.modoRegistra = 'incasso'; stato.incassoConto = x.k; location.hash = '#/registra'; };
  $main.querySelector('#b-pregresso').onclick = () => saldoPregresso(c, x);
  $main.querySelectorAll('[data-inc]').forEach((tr) => (tr.onclick = () => schedaMovimento(c, q, { tipo: 'incasso', r: x.incassi.find((y) => y.id === tr.dataset.inc) })));
}

function saldoPregresso(c, x) {
  const esistente = x.rate.find((r) => r.pianoId === 'pregresso');
  apriModulo({
    titolo: 'Saldo pregresso', record: esistente ? { tipo: esistente.importo < 0 ? 'credito' : 'debito', importo: Math.abs(esistente.importo), data: esistente.scadenza, note: esistente.note } : {},
    extraTesta: `<p class="tenue">Il debito o credito del condòmino all'inizio della gestione nell'app (per esempio dal vecchio programma o dal consuntivo precedente). ${esc(etichettaConto(x))}</p>`,
    schema: [
      { k: 'tipo', l: 'Tipo', t: 'select', opzioni: [['debito', 'Debito (deve versare)'], ['credito', 'Credito (ha versato in più)']], pred: 'debito' },
      { k: 'importo', l: 'Importo (€)', t: 'euro', obbl: true, positivo: true },
      { k: 'data', l: 'Alla data', t: 'date', obbl: true, pred: oggi() },
      { k: 'note', l: 'Note', t: 'text' },
    ],
    onSalva: async (v) => {
      await db.salva('rate', {
        ...(esistente || {}), condominioId: c.id, pianoId: 'pregresso', unitaId: x.unita.id, intestatario: x.intestatario, n: 0, scadenza: v.data,
        importo: v.tipo === 'credito' ? -v.importo : v.importo, descrizione: `Saldo pregresso (${v.tipo})`, descrizioneBreve: 'saldo pregresso', note: v.note,
      });
    },
    onElimina: esistente ? async () => {
      if (!(await conferma({ titolo: 'Eliminare il saldo pregresso?', testo: euroDaCent(esistente.importo), ok: 'Elimina', pericolo: true }))) return false;
      await db.elimina('rate', esistente.id); return true;
    } : null,
  });
}

export async function stornaIncasso(i) {
  const ok = await conferma({ titolo: 'Stornare l\'incasso?', testo: `Viene registrato un movimento opposto di ${euroDaCent(i.importo)}; le rate tornano da pagare.`,
    htmlExtra: `<label class="campo"><span>Perché lo storni?</span><select id="tipo-st">
        <option value="errore">Registrato per errore (il versamento non c'è mai stato)</option>
        <option value="dopo">Annullato dopo (es. assegno insoluto, bonifico respinto)</option></select></label>
      <p class="tenue">Per errore: lo storno prende la data dell'incasso (${dataIT(i.data)}) e l'incasso sparisce da cassa, conto e bilancio di quel periodo.
        Annullato dopo: lo storno prende la data di oggi; fino ad oggi il versamento resta valido.</p>
      <label class="campo"><span>Motivo</span><input id="motivo-inc"></label>`,
    ok: 'Storna', pericolo: true });
  if (!ok) return;
  const motivo = conferma.valori?.['motivo-inc'] || '';
  const perErrore = (conferma.valori?.['tipo-st'] || 'errore') === 'errore';
  const dataStorno = perErrore ? i.data : oggi();
  const chiusi = (await db.tutti('bilanci', 'condominioId', i.condominioId)).filter((b) => b.chiuso);
  const inChiuso = (d) => chiusi.find((b) => d >= b.dal && d <= b.al);
  const dataEs = perErrore ? (i.dataBilancio || i.data) : oggi();
  if (inChiuso(dataEs)) { toast(`La data ${dataIT(dataEs)} è nell'esercizio ${inChiuso(dataEs).nome}, già chiuso: riaprilo dal Bilancio prima di stornare.`, 'ko'); return; }
  const idStorno = uid();
  const { id, creatoIl, modificatoIl, numeroRicevuta, dataBilancio, ...resto } = i;
  await db.salvaInsieme([
    { archivio: 'incassi', record: { ...resto, ...(perErrore && dataBilancio ? { dataBilancio } : {}), id: idStorno, importo: -i.importo, data: dataStorno, stornoDi: i.id,
      tipoStorno: perErrore ? 'errore' : 'annullato', note: `Storno (${perErrore ? 'registrato per errore' : 'annullato dopo'})${motivo ? ': ' + motivo : ''}` } },
    { archivio: 'incassi', record: { ...i, stornatoDa: idStorno } },
  ], `Storno incasso ${perErrore ? 'registrato per errore' : 'annullato dopo'}${numeroRicevuta ? ' – ric. ' + numeroRicevuta : ''}`);
  toast('Incasso stornato'); ridisegna();
}

// ---------- Ricevuta ----------
function testoRicevuta(c, x, i, det, R, nomeFirma, sitDopo) {
  const pagatore = i.soggettoId ? nomeSoggetto(x.persone.find((p) => p.id === i.soggettoId) || null) : nomiConto(x);
  return `${c.denominazione}
RICEVUTA n. ${i.numeroRicevuta} del ${dataIT(i.data)}

Ricevuti da ${pagatore} ${euroDaCent(i.importo)} (${i.mezzo || ''}) per quote condominiali – ${etichettaConto(x)}.
${det?.coperte?.length ? `Rate coperte: ${descrizioneCoperte(det.coperte, R)}.` : ''}${det?.avanzo ? `\nImporto a credito: ${euroDaCent(det.avanzo)}.` : ''}
${sitDopo ? (sitDopo.scaduto ? `Restano scaduti: ${euroDaCent(sitDopo.scaduto)}.` : 'Situazione rate scadute: in regola.') : ''}

L'amministratore
${nomeFirma}`;
}

function mostraRicevuta(c, x, i, det, R, nomeFirma, sitDopo) {
  const testo = testoRicevuta(c, x, i, det, R, nomeFirma, sitDopo || x.sit);
  const d = document.createElement('div');
  d.className = 'velo';
  d.innerHTML = `<div class="dialogo"><h3>Ricevuta n. ${esc(i.numeroRicevuta || '')}</h3><pre class="testo-msg">${esc(testo)}</pre>
    ${bottoniInvio(x.persone, `${c.denominazione} – ricevuta n. ${i.numeroRicevuta}`, testo)}
    <div class="azioni"><button class="btn" data-chiudi>Chiudi</button></div></div>`;
  d.querySelector('[data-chiudi]').onclick = () => d.remove();
  collegaCopia(d);
  document.body.appendChild(d);
}

// Apre la ricevuta di un incasso già registrato (usata dalla scheda del movimento).
export async function apriRicevutaIncasso(c, incassoId) {
  const q = await caricaQuote(c);
  const x = [...q.conti.values()].find((y) => y.incassi.some((i) => i.id === incassoId));
  if (!x) { toast('Incasso non trovato', 'ko'); return; }
  const i = x.incassi.find((y) => y.id === incassoId);
  const R = Object.fromEntries(x.rate.map((r) => [r.id, r]));
  mostraRicevuta(c, x, i, x.sit.perFonte.get(i.id), R, await firma());
}

// Numero ricevuta: progressivo per anno con la lettera del dispositivo (es. 5/2026-T dal telefono, 5/2026-P dal PC),
// così telefono e PC non creano mai due ricevute con lo stesso numero.
async function prossimoNumeroRicevuta(c, data) {
  const anno = data.slice(0, 4);
  const lettera = await db.letteraDispositivo();
  const tutti = await db.tutti('incassi', 'condominioId', c.id);
  const max = tutti.map((i) => i.numeroRicevuta || '')
    .filter((n) => n.endsWith('/' + anno) || n.endsWith(`/${anno}-${lettera}`))
    .map((n) => parseInt(n, 10)).reduce((a, b) => Math.max(a, b), 0);
  return `${max + 1}/${anno}-${lettera}`;
}

// =============== INCASSO AL VOLO ===============


export async function vistaIncassa(c, testa = '') {
  const q = await caricaQuote(c);
  const sel = stato.incassoConto ? q.conti.get(stato.incassoConto) : null;
  const lista = q.elenco.filter((x) => x.rate.length || x.intestatario === 'proprietario');
  if (!sel) {
    $main.innerHTML = `${testa}<div class="card"><h2>💶 Incassa una quota</h2><p class="tenue">${esc(c.denominazione)} · cerca il condòmino per nome o interno.</p>
      ${campoRicerca('incasso', 'Nome o interno…')}</div>
      <div class="lista" id="l-inc">${lista.map((x) => `<button class="voce" data-k="${x.k}" data-testo="${esc((etichettaConto(x) + ' ' + nomiConto(x)).toLowerCase())}">
        <b>${esc(nomiConto(x))}</b>${x.sit.scaduto ? `<span class="importo rosso-t">${euroDaCent(x.sit.scaduto)}</span>` : ''}
        <small>${esc(etichettaConto(x))} · ${x.sit.scaduto ? 'scaduto ' + euroDaCent(x.sit.scaduto) : 'in regola'}</small></button>`).join('')}</div>`;
    collegaRicerca($main, 'incasso', (s) => $main.querySelectorAll('#l-inc .voce').forEach((v) => (v.hidden = s && !v.dataset.testo.includes(s))));
    $main.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { stato.incassoConto = b.dataset.k; ridisegna(); }));
    return;
  }
  const x = sel;
  const R = Object.fromEntries(x.rate.map((r) => [r.id, r]));
  const aperte = x.rate.filter((r) => r.importo > 0 && r.importo - (x.sit.pagato.get(r.id) || 0) > 0).sort((a, b) => a.scadenza.localeCompare(b.scadenza));
  const proposto = x.sit.scaduto || (aperte[0] ? aperte[0].importo - (x.sit.pagato.get(aperte[0].id) || 0) : 0);
  const B = (stato.bozzaIncasso?.k === x.k ? stato.bozzaIncasso : (stato.bozzaIncasso = { k: x.k, importo: proposto, data: oggi(), mezzo: '', scelta: '', soggettoId: x.persone[0]?.id || '' }));
  // Anteprima dell'abbinamento con l'incasso nuovo.
  const anteprima = B.importo > 0 ? allocaIncassi(x.rate, [...x.incassi, { id: '__nuovo', data: B.data, importo: B.importo, creatoIl: '9999', rataScelta: B.scelta || undefined }]).perFonte.get('__nuovo') : null;
  $main.innerHTML = `${testa}
    <div class="card"><div class="riga-titolo"><h2>${esc(nomiConto(x))}</h2><button class="btn piccolo" id="b-cambia">Cambia</button></div>
      <p class="tenue">${esc(etichettaConto(x))}</p>
      <div class="numeri"><div><b class="${x.sit.scaduto ? 'rosso-t' : ''}">${euroDaCent(x.sit.scaduto)}</b><span>scaduto</span></div>
        <div><b>${euroDaCent(x.sit.daScadere)}</b><span>da scadere</span></div><div><b class="verde-t">${euroDaCent(x.sit.credito)}</b><span>credito</span></div></div></div>
    <div class="card">
      <label class="campo"><span>Importo ricevuto (€)</span><input id="i-imp" inputmode="decimal" value="${centInput(B.importo)}" class="grande-input"></label>
      <span class="etichetta-campo">Come hai ricevuto i soldi? *</span>
      <div class="chips ${B.mezzoMancante ? 'chips-ko' : ''}">${MEZZI_INCASSO.map(([m]) => `<button class="chip ${B.mezzo === m ? 'scelto' : ''}" data-mezzo="${m}">${m}</button>`).join('')}</div>
      <p class="${B.mezzo ? 'tenue' : B.mezzoMancante ? 'rosso-t' : 'tenue'}">${!B.mezzo ? 'Scegli il modo: contanti vanno in cassa, bonifico, assegno e POS sul conto.' : B.mezzo === 'Contanti' ? 'Entra nella cassa del condominio.' : 'Entra nel conto condominiale.'}</p>
      ${x.persone.length > 1 ? `<label class="campo"><span>Versato da</span><select id="i-sog">${x.persone.map((p) => `<option value="${p.id}" ${B.soggettoId === p.id ? 'selected' : ''}>${esc(nomeSoggetto(p))}</option>`).join('')}</select></label>` : ''}
      <label class="campo"><span>Data</span><input type="date" id="i-data" value="${B.data}"></label>
      <details ${B.dataBilancio ? 'open' : ''}><summary>Data di bilancio (facoltativa)</summary>
        <label class="campo"><span>Solo se il versamento va in un esercizio diverso da quello della data</span><input type="date" id="i-databil" value="${B.dataBilancio || ''}"></label></details>
      <label class="campo"><span>Abbina prima a</span><select id="i-scelta"><option value="">Automatico: dalla rata più vecchia</option>
        ${aperte.map((r) => `<option value="${r.id}" ${B.scelta === r.id ? 'selected' : ''}>${esc(r.descrizione)} – ${euroDaCent(r.importo - (x.sit.pagato.get(r.id) || 0))}</option>`).join('')}</select></label>
      ${anteprima ? `<div class="card avviso verde colonna"><b>Questo versamento copre</b><span>${esc(descrizioneCoperte(anteprima.coperte, R)) || 'nessuna rata'}</span>
        ${anteprima.avanzo ? `<span>Resta a credito: ${euroDaCent(anteprima.avanzo)}</span>` : ''}</div>` : ''}
      <button class="btn primario pieno grande" id="b-registra-inc">Registra incasso</button>
    </div>`;
  const leggi = () => {
    const v = centDaTesto($main.querySelector('#i-imp').value);
    B.importo = Number.isNaN(v) ? NaN : v || 0;
    B.data = $main.querySelector('#i-data').value || oggi();
    B.scelta = $main.querySelector('#i-scelta').value;
    B.dataBilancio = $main.querySelector('#i-databil')?.value || '';
    B.soggettoId = $main.querySelector('#i-sog')?.value || B.soggettoId;
  };
  $main.querySelector('#b-cambia').onclick = () => { stato.incassoConto = null; stato.bozzaIncasso = null; ridisegna(); };
  $main.querySelectorAll('#i-imp, #i-data, #i-scelta, #i-sog, #i-databil').forEach((el) => (el.onchange = () => { leggi(); if (Number.isNaN(B.importo)) toast('Importo non valido', 'ko'); else ridisegna(); }));
  $main.querySelectorAll('[data-mezzo]').forEach((b) => (b.onclick = () => { leggi(); B.mezzo = b.dataset.mezzo; B.mezzoMancante = false; ridisegna(); }));
  $main.querySelector('#b-registra-inc').onclick = async () => {
    leggi();
    if (!(B.importo > 0)) { toast('Inserisci un importo maggiore di zero', 'ko'); return; }
    if (!B.mezzo) { B.mezzoMancante = true; toast('Scegli come hai ricevuto i soldi', 'ko'); ridisegna(); return; }
    if (!(await avvisoEsercizioChiuso(c, B.dataBilancio || B.data, 'ordinaria'))) return;
    const metodo = MEZZI_INCASSO.find(([m]) => m === B.mezzo)[1];
    const numeroRicevuta = await prossimoNumeroRicevuta(c, B.data);
    const inc = await db.salva('incassi', {
      condominioId: c.id, unitaId: x.unita.id, intestatario: x.intestatario, soggettoId: B.soggettoId || null,
      data: B.data, dataBilancio: B.dataBilancio || '', importo: B.importo, metodo, mezzo: B.mezzo, rataScelta: B.scelta || null, numeroRicevuta, note: '',
    });
    const sitDopo = situazione(x.rate, [...x.incassi, inc], oggi());
    stato.bozzaIncasso = null; stato.incassoConto = null;
    toast(`Incasso registrato · ricevuta ${numeroRicevuta}`);
    await ridisegna();
    mostraRicevuta(c, x, inc, sitDopo.perFonte.get(inc.id), R, await firma(), sitDopo);
  };
}

// =============== MOROSI E SOLLECITI ===============

const LIVELLI = ['1° sollecito', '2° sollecito', 'Diffida'];
function testoSollecito(c, x, livello, nomeFirma) {
  const R = Object.fromEntries(x.rate.map((r) => [r.id, r]));
  const scadute = x.rate.filter((r) => r.importo > 0 && r.scadenza <= oggi() && r.importo - (x.sit.pagato.get(r.id) || 0) > 0)
    .sort((a, b) => a.scadenza.localeCompare(b.scadenza))
    .map((r) => `- ${R[r.id].descrizione}: ${euroDaCent(r.importo - (x.sit.pagato.get(r.id) || 0))}`).join('\n');
  const iban = c.iban ? `\nIBAN del condominio: ${formattaIBAN(c.iban)}` : '';
  const intro = `${c.denominazione} – ${etichettaConto(x)}\n\nGentile ${nomiConto(x)},`;
  const elenco = `\n\nDalle registrazioni contabili risultano non versate le seguenti quote condominiali:\n${scadute}\nTotale: ${euroDaCent(x.sit.scaduto)}`;
  const chiusa = `\n\nSe ha già provveduto al pagamento, la preghiamo di non tenere conto di questo messaggio.\n\nCordiali saluti\nL'amministratore\n${nomeFirma}`;
  if (livello === '1° sollecito') return `${intro}${elenco}\n\nLa preghiamo di provvedere al versamento appena possibile.${iban}${chiusa}`;
  if (livello === '2° sollecito') return `${intro}${elenco}\n\nNonostante il precedente sollecito, l'importo risulta ancora non versato. La invitiamo a regolarizzare la posizione entro 15 giorni dal ricevimento di questo messaggio.${iban}${chiusa}`;
  return `${intro}${elenco}\n\nCon la presente la diffidiamo formalmente a versare l'importo indicato entro 15 giorni dal ricevimento. In mancanza, l'amministratore procederà al recupero del credito nelle forme di legge, anche con richiesta di decreto ingiuntivo ai sensi dell'art. 63 disp. att. c.c., con aggravio di spese a suo carico.${iban}${chiusa}`;
}

export async function vistaMorosi(c) {
  const q = await caricaQuote(c);
  const morosi = q.elenco.filter((x) => x.sit.scaduto > 0).sort((a, b) => a.sit.primaScaduta.localeCompare(b.sit.primaScaduta));
  const tot = morosi.reduce((s, x) => s + x.sit.scaduto, 0);
  const nomeFirma = await firma();
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <div class="card avviso ${morosi.length ? 'rosso' : 'verde'} colonna"><b>${morosi.length ? `${morosi.length} posizioni morose` : 'Nessun condòmino moroso'}</b>${morosi.length ? `<span>Totale scaduto ${euroDaCent(tot)}</span>` : ''}</div>
    <div class="lista">${morosi.map((x) => {
      const ultimo = x.solleciti.sort((a, b) => b.data.localeCompare(a.data))[0];
      const prossimo = LIVELLI[Math.min(LIVELLI.indexOf(ultimo?.livello) + 1, LIVELLI.length - 1)];
      return `<div class="voce"><b>${esc(nomiConto(x))}</b><span class="importo rosso-t">${euroDaCent(x.sit.scaduto)}</span>
        <small>${esc(etichettaConto(x))} · ritardo ${giorniTra(x.sit.primaScaduta, oggi())} giorni (dal ${dataIT(x.sit.primaScaduta)})</small>
        <small>${ultimo ? `Ultimo: ${esc(ultimo.livello)} del ${dataIT(ultimo.data)} via ${esc(ultimo.canale)}` : 'Nessun sollecito inviato'}</small>
        <div class="azioni-riga"><button class="btn piccolo primario" data-sollecita="${x.k}" data-livello="${prossimo}">${prossimo}</button>
        <a class="btn piccolo" href="#/estratto/${x.unita.id}/${x.intestatario}">Estratto conto</a></div></div>`;
    }).join('')}</div>`;
  $main.querySelectorAll('[data-sollecita]').forEach((b) => (b.onclick = () => {
    const x = q.conti.get(b.dataset.sollecita);
    let livello = b.dataset.livello;
    const d = document.createElement('div');
    d.className = 'velo';
    const disegnaD = () => {
      const testo = testoSollecito(c, x, livello, nomeFirma);
      d.innerHTML = `<div class="dialogo"><h3>Sollecito – ${esc(nomiConto(x))}</h3>
        <div class="chips">${LIVELLI.map((l) => `<button class="chip ${l === livello ? 'scelto' : ''}" data-l="${l}">${l}</button>`).join('')}</div>
        ${livello === 'Diffida' ? '<p class="tenue">Per una diffida con valore legale è consigliabile la PEC o la raccomandata A/R.</p>' : ''}
        <pre class="testo-msg">${esc(testo)}</pre>
        ${bottoniInvio(x.persone, `${c.denominazione} – ${livello}`, testo, 'data-invia')}
        <p class="tenue">Il sollecito viene registrato nello storico quando tocchi WhatsApp, Email o PEC.</p>
        <div class="azioni"><button class="btn" data-chiudi>Chiudi</button></div></div>`;
      d.querySelectorAll('[data-l]').forEach((y) => (y.onclick = () => { livello = y.dataset.l; disegnaD(); }));
      d.querySelector('[data-chiudi]').onclick = () => { d.remove(); ridisegna(); };
      d.querySelectorAll('[data-invia]').forEach((a) => a.addEventListener('click', () => {
        db.salva('solleciti', { condominioId: c.id, unitaId: x.unita.id, intestatario: x.intestatario, data: oggi(), livello, canale: a.dataset.canale, importo: x.sit.scaduto })
          .then(() => toast('Sollecito registrato nello storico'));
      }));
      collegaCopia(d);
    };
    disegnaD();
    document.body.appendChild(d);
  }));
}

// =============== RIEPILOGO PER LA HOME ===============
export async function riepilogoQuote(c) {
  const q = await caricaQuote(c);
  const morosi = q.elenco.filter((x) => x.sit.scaduto > 0);
  return { nMorosi: morosi.length, morosita: morosi.reduce((s, x) => s + x.sit.scaduto, 0), nPiani: q.piani.filter((p) => !p.annullato).length };
}
