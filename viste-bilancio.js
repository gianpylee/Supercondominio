// Bilancio consuntivo (rendiconto, art. 1130-bis): riepilogo finanziario, consuntivo per voce, stato di riparto,
// registro di contabilità, nota sintetica, controlli di quadratura, chiusura con conguaglio.

import * as db from './db.js';
import { esc, dataIT, oggi, euroDaCent, uid, centDaTesto } from './util.js';
import { ripartoSpesa, saldiConti, situazione, nettoDaPagare, generaScadenze } from './contabilita.js';
import { nomiTitolari, tabellaRiparto, nomiVersante } from './viste-contabili.js';
import { caricaQuote, bottoniInvio, collegaCopia, firma } from './viste-quote.js';
import { calcolaFondi } from './viste-documenti.js';
import { stato, $main, toast, conferma, apriModulo, nomeUnita, ridisegna } from './ui.js';
import { scaricaExcel, stampa } from './esporta.js';

// Data che decide l'esercizio: la data di bilancio se c'è, altrimenti la data reale.
const eff = (x) => x.dataBilancio || x.data || x.scadenza;
// Incassi e storni contano ciascuno alla propria data: lo storno è un versamento negativo.
const nel = (data, es) => data >= es.dal && data <= es.al;
const pct = (a, b) => (b ? `${((a - b) / b * 100).toFixed(1).replace('.', ',')} %` : '—');
// Scostamento del consuntivo dal preventivo: positivo = speso meno del previsto (risparmio), negativo = speso di più.
const scostPct = (cons, prev) => (prev ? `${((prev - cons) / prev * 100).toFixed(1).replace('.', ',')} %` : '—');

function esercizi(c, q) {
  const mese = Number(c.meseInizioEsercizio) || 1;
  const date = [...q.spese.map(eff), ...q.incassi.map(eff), ...q.pagamenti.map((p) => p.data), ...q.rate.map((r) => r.scadenza)].filter(Boolean).sort();
  const oggiIso = oggi();
  const annoDi = (d) => (+d.slice(5, 7) >= mese ? +d.slice(0, 4) : +d.slice(0, 4) - 1);
  const primo = date.length ? annoDi(date[0]) : annoDi(oggiIso);
  const ultimo = annoDi(oggiIso);
  const out = [];
  for (let a = ultimo; a >= Math.min(primo, ultimo); a--) {
    const dal = `${a}-${String(mese).padStart(2, '0')}-01`;
    const fine = new Date(a + 1, mese - 1, 0);
    const al = `${fine.getFullYear()}-${String(fine.getMonth() + 1).padStart(2, '0')}-${String(fine.getDate()).padStart(2, '0')}`;
    out.push({ anno: a, dal, al, nome: mese === 1 ? String(a) : `${a}/${String(a + 1).slice(2)}` });
  }
  return out;
}

// ---------- Calcolo ----------
function calcola(c, q, es, g) {
  const chiave = `${es.anno}|${g}`;
  const tabellaDi = (s) => q.T[s.tabellaId] || q.T[q.V[s.voceId]?.tabellaId];

  // Consuntivo: spese della gestione con data (o data di bilancio) nell'esercizio.
  const spese = q.spese.filter((s) => !s.annullata && (s.gestione || 'ordinaria') === g && nel(eff(s), es));
  const perVoce = {};
  for (const s of spese) perVoce[s.voceId] = (perVoce[s.voceId] || 0) + s.totale;
  const totSpese = spese.reduce((t, s) => t + s.totale, 0);

  // Preventivo: piani rate della gestione che iniziano nell'esercizio.
  const piani = q.piani.filter((p) => !p.annullato && p.gestione === g && nel(p.dal, es));
  const prevVoce = {};
  for (const p of piani) for (const x of p.preventivo || []) prevVoce[x.voceId] = (prevVoce[x.voceId] || 0) + (x.importo || 0);
  const idPiani = new Set(piani.map((p) => p.id));
  const rateEsercizio = q.rate.filter((r) => idPiani.has(r.pianoId));
  const totRate = rateEsercizio.reduce((t, r) => t + r.importo, 0);

  // Riparto delle spese per conto (unità + proprietario/inquilino).
  const cons = new Map(), rateConto = new Map(), voceConto = new Map(); // voceConto: conto -> { voceId: quota }
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  const senzaTabella = [];
  let ripartito = 0;
  for (const s of spese) {
    const t = tabellaDi(s);
    if (!t) { senzaTabella.push(s); continue; }
    const r = ripartoSpesa(s, t, q.unita, q.titolarita, q.V[s.voceId]);
    const perVoce = (k, v) => { if (!v) return; const o = voceConto.get(k) || {}; o[s.voceId] = (o[s.voceId] || 0) + v; voceConto.set(k, o); };
    for (const x of r.righe) {
      add(cons, `${x.unita.id}|proprietario`, x.quotaProp);
      if (x.quotaInq) add(cons, `${x.unita.id}|inquilino`, x.quotaInq);
      perVoce(`${x.unita.id}|proprietario`, x.quotaProp); perVoce(`${x.unita.id}|inquilino`, x.quotaInq);
      ripartito += x.quota;
    }
  }
  for (const r of rateEsercizio) add(rateConto, `${r.unitaId}|${r.intestatario || 'proprietario'}`, r.importo);

  // Stato di riparto e situazione dei condòmini.
  const righe = [];
  for (const x of q.elenco) {
    const cq = cons.get(x.k) || 0, re = rateConto.get(x.k) || 0;
    const inc = x.incassi;
    const rateNoCong = x.rate.filter((r) => r.rifBilancio !== chiave);
    const iniziale = rateNoCong.filter((r) => eff(r) < es.dal).reduce((t, r) => t + r.importo, 0) - inc.filter((i) => eff(i) < es.dal).reduce((t, i) => t + i.importo, 0);
    const addebiti = rateNoCong.filter((r) => nel(eff(r), es)).reduce((t, r) => t + r.importo, 0);
    const versato = inc.filter((i) => nel(eff(i), es)).reduce((t, i) => t + i.importo, 0);
    const saldoAl = iniziale + addebiti - versato;
    const cong = cq - re;
    if (!cq && !re && !iniziale && !addebiti && !versato) continue;
    // Rate dell'esercizio coperte dai versamenti fatti entro la fine dell'esercizio.
    const sitAl = situazione(x.rate, x.incassi.filter((i) => i.data <= es.al), es.al);
    const ratePagate = x.rate.filter((r) => idPiani.has(r.pianoId) && r.importo > 0).reduce((t, r) => t + (sitAl.pagato.get(r.id) || 0), 0);
    righe.push({ x, cons: cq, rate: re, ratePagate, cong, iniziale, addebiti, versato, saldoAl, dopo: saldoAl + cong, perVoce: voceConto.get(x.k) || {} });
  }

  // Riepilogo finanziario (date reali, tutte le gestioni: cassa e conto sono unici).
  const prima = (d) => d < es.dal;
  const movIni = q.movimenti.filter((m) => prima(m.data) || (m.tipo === 'saldoIniziale' && nel(m.data, es)));
  const iniziale = saldiConti(movIni, q.pagamenti.filter((p) => prima(p.data)), q.incassi.filter((i) => prima(i.data)));
  const finale = saldiConti(q.movimenti.filter((m) => m.data <= es.al), q.pagamenti.filter((p) => p.data <= es.al), q.incassi.filter((i) => i.data <= es.al));
  const vuoto = () => ({ incassi: 0, altreEntrate: 0, pagamenti: 0, f24: 0, giroconti: 0, rimborsi: 0 });
  const voci = { cassa: vuoto(), conto: vuoto() };
  for (const i of q.incassi) if (nel(i.data, es) && voci[i.metodo]) voci[i.metodo].incassi += i.importo;
  for (const p of q.pagamenti) if (nel(p.data, es) && voci[p.metodo]) voci[p.metodo].pagamenti -= p.importo;
  for (const m of q.movimenti) {
    if (!nel(m.data, es) || m.tipo === 'saldoIniziale') continue;
    for (const k of ['cassa', 'conto']) {
      const e = (m.a === k ? m.importo : 0) - (m.da === k ? m.importo : 0);
      if (m.tipo === 'rimborso') voci[k].rimborsi += e;
      else if (m.tipo === 'entrata') voci[k].altreEntrate += e;
      else if (m.tipo === 'f24') voci[k].f24 += e;
      else voci[k].giroconti += e;
    }
  }
  const crediti = q.elenco.reduce((t, x) => t + situazione(x.rate, x.incassi.filter((i) => i.data <= es.al), es.al).scaduto, 0);
  const debitiSpese = q.spese.filter((s) => !s.annullata && (s.gestione || 'ordinaria') === g && eff(s) <= es.al).map((s) => ({
    s, residuo: nettoDaPagare(s) - q.pagamenti.filter((p) => p.spesaId === s.id && p.data <= es.al).reduce((t, p) => t + p.importo, 0),
  })).filter((x) => x.residuo > 0);
  const debiti = debitiSpese.reduce((t, x) => t + x.residuo, 0);
  const ritenute = spese.reduce((t, s) => t + (s.ritenuta || 0), 0);
  const f24Versati = q.movimenti.filter((m) => m.tipo === 'f24' && nel(m.data, es)).reduce((t, m) => t + m.importo, 0);

  // Entrate e uscite per categoria (soldi effettivamente incassati e pagati, date reali, cassa + conto).
  const sp = Object.fromEntries(q.spese.map((s) => [s.id, s]));
  const entrateCat = {}, usciteCat = {};
  const addE = (k, v) => { entrateCat[k] = (entrateCat[k] || 0) + v; };
  const addU = (k, v) => { usciteCat[k] = (usciteCat[k] || 0) + v; };
  const sitEs = new Map([...q.conti.values()].map((x) => [x.k, situazione(x.rate, x.incassi.filter((i) => i.data <= es.al), es.al)]));
  for (const x of q.conti.values()) {
    for (const i of x.incassi) {
      if (!nel(i.data, es) || !['cassa', 'conto'].includes(i.metodo)) continue;
      // Ripartizione per categoria: l'incasso come coperto alla fine dell'esercizio; lo storno, al contrario, come era coperto l'incasso annullato.
      let det = null, segno = 1;
      if (i.stornoDi) {
        const fino = x.incassi.filter((y) => y.data <= i.data && y.id !== i.id);
        det = situazione(x.rate, fino, i.data).perFonte.get(i.stornoDi); segno = -1;
      } else det = sitEs.get(x.k).perFonte.get(i.id);
      let resto = i.importo;
      for (const cp of (det?.coperte || []).map((y) => ({ ...y, importo: segno * y.importo }))) {
        const r = x.rate.find((y) => y.id === cp.rataId);
        const cat = r?.pianoId === 'conguaglio' ? 'Conguagli esercizi precedenti' : r?.pianoId === 'pregresso' ? 'Saldi pregressi'
          : q.P[r?.pianoId]?.gestione === 'straordinaria' ? 'Quote condominiali straordinarie' : 'Quote condominiali ordinarie';
        addE(cat, cp.importo); resto -= cp.importo;
      }
      if (resto) addE('Quote condominiali ordinarie', resto); // versamenti in anticipo
    }
  }
  for (const m of q.movimenti) {
    if (!nel(m.data, es)) continue;
    if (m.tipo === 'entrata' && ['cassa', 'conto'].includes(m.a)) addE(m.categoria || 'Altre entrate', m.importo);
    if (m.tipo === 'f24' && ['cassa', 'conto'].includes(m.da)) addU("Ritenute d'acconto (F24)", m.importo);
    if (m.tipo === 'rimborso' && ['cassa', 'conto'].includes(m.da)) addU("Rimborso anticipi all'amministratore", m.importo);
  }
  const usciteVoce = {};
  for (const p of q.pagamenti) {
    if (!nel(p.data, es) || !['cassa', 'conto'].includes(p.metodo)) continue;
    const v = sp[p.spesaId]?.voceId || '';
    usciteVoce[v] = (usciteVoce[v] || 0) + p.importo;
    addU(q.V[v]?.nome ? q.V[v].nome + (q.V[v].tipo === 'straordinaria' ? ' (straord.)' : '') : 'Spese senza voce', p.importo);
  }
  const totEntrate = Object.values(entrateCat).reduce((a, z) => a + z, 0);
  const totUscite = Object.values(usciteCat).reduce((a, z) => a + z, 0);

  // Prima nota: un movimento per riga con saldo progressivo di cassa + conto (i giroconti tra i due non cambiano il totale).
  const nomeConto = (i) => nomiVersante(q, i) || nomeUnita(q.U[i.unitaId]);
  const righeNota = [
    ...q.incassi.filter((i) => nel(i.data, es) && ['cassa', 'conto'].includes(i.metodo)).map((i) => ({ data: i.data, ts: i.creatoIl || '', doc: i.numeroRicevuta ? 'Ric. ' + i.numeroRicevuta : '',
      descr: `Versamento quote – ${nomeUnita(q.U[i.unitaId])}${i.stornoDi ? ' (storno)' : ''}`, cat: 'Quote condominiali', chi: nomeConto(i), entrata: i.importo })),
    ...q.pagamenti.filter((p) => nel(p.data, es) && ['cassa', 'conto'].includes(p.metodo)).map((p) => {
      const s = sp[p.spesaId];
      return { data: p.data, ts: p.creatoIl || '', doc: s?.numeroDocumento || '', descr: `${s?.descrizione || 'Pagamento'}${p.stornoDi ? ' (storno)' : ''}`, cat: q.V[s?.voceId]?.nome || '', chi: q.F[s?.fornitoreId]?.ragioneSociale || '', uscita: p.importo };
    }),
    ...q.movimenti.filter((m) => nel(m.data, es) && ['entrata', 'f24', 'rimborso'].includes(m.tipo)).map((m) => ({ data: m.data, ts: m.creatoIl || '', doc: m.tipo === 'f24' ? 'F24' : '',
      descr: m.descrizione || ({ entrata: 'Altra entrata', f24: 'Versamento ritenute', rimborso: 'Rimborso anticipi' }[m.tipo]),
      cat: m.tipo === 'entrata' ? (m.categoria || 'Altre entrate') : m.tipo === 'f24' ? "Ritenute d'acconto (F24)" : 'Rimborso anticipi', chi: m.tipo === 'f24' ? 'Agenzia Entrate' : m.tipo === 'rimborso' ? 'Amministratore' : '',
      entrata: m.tipo === 'entrata' ? m.importo : null, uscita: m.tipo !== 'entrata' ? m.importo : null })),
  ].sort((a, z) => a.data.localeCompare(z.data) || a.ts.localeCompare(z.ts));
  let progressivo = iniziale.cassa + iniziale.conto;
  for (const r of righeNota) { progressivo += (r.entrata || 0) - (r.uscita || 0); r.saldo = progressivo; }

  const totCons = righe.reduce((t, r) => t + r.cons, 0), totRateR = righe.reduce((t, r) => t + r.rate, 0), totCong = righe.reduce((t, r) => t + r.cong, 0);
  const quadra = {
    riparto: ripartito === totSpese - senzaTabella.reduce((t, s) => t + s.totale, 0) && !senzaTabella.length,
    cassa: iniziale.cassa + Object.values(voci.cassa).reduce((a, b) => a + b, 0) === finale.cassa,
    conto: iniziale.conto + Object.values(voci.conto).reduce((a, b) => a + b, 0) === finale.conto,
    conguagli: totCong === totCons - totRateR,
  };
  return { entrateCat, usciteCat, totEntrate, totUscite, righeNota, f24Versati, usciteVoce, chiave, spese, perVoce, totSpese, prevVoce, piani, totRate, righe, senzaTabella, ripartito, iniziale, finale, voci, crediti, debiti, debitiSpese, ritenute, quadra, totCons, totRateR, totCong };
}

// Entrate e uscite per categoria con percentuale sul totale (come nel prospetto "Riepilogo" a stampa).
export function htmlEntrateUscite(b, es) {
  const ord = (o) => Object.entries(o).filter(([, v]) => v).sort((a, z) => z[1] - a[1]);
  const perc = (v, t) => (t ? `${(v / t * 100).toFixed(1).replace('.', ',')} %` : '');
  const ini = b.iniziale.cassa + b.iniziale.conto, fin = b.finale.cassa + b.finale.conto;
  const quadra = ini + b.totEntrate - b.totUscite === fin;
  return `<div class="tabella-scorre"><table class="tab fin cat">
    <tr><th>Entrate per categoria</th><th class="num">Importo</th><th class="num">%</th></tr>
    ${ord(b.entrateCat).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${euroDaCent(v)}</td><td class="num tenue">${perc(v, b.totEntrate)}</td></tr>`).join('') || '<tr><td colspan="3">Nessuna entrata</td></tr>'}
    <tr class="tot"><td>Totale entrate</td><td class="num verde-t">${euroDaCent(b.totEntrate)}</td><td></td></tr>
    <tr><th>Uscite per categoria</th><th class="num">Importo</th><th class="num">%</th></tr>
    ${ord(b.usciteCat).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${euroDaCent(v)}</td><td class="num tenue">${perc(v, b.totUscite)}</td></tr>`).join('') || '<tr><td colspan="3">Nessuna uscita</td></tr>'}
    <tr class="tot"><td>Totale uscite</td><td class="num rosso-t">${euroDaCent(b.totUscite)}</td><td></td></tr>
    <tr><th colspan="3">Situazione condominio (cassa + conto)</th></tr>
    <tr><td>Saldo iniziale al ${dataIT(es.dal)}</td><td class="num">${euroDaCent(ini)}</td><td></td></tr>
    <tr><td>+ Totale entrate</td><td class="num">${euroDaCent(b.totEntrate)}</td><td></td></tr>
    <tr><td>− Totale uscite</td><td class="num">${euroDaCent(b.totUscite)}</td><td></td></tr>
    <tr class="tot grande"><td>Saldo finale al ${dataIT(es.al)}</td><td class="num">${euroDaCent(fin)}</td><td></td></tr>
  </table></div>
  <p class="quadratura ${quadra ? 'ok' : 'ko'}">${quadra ? 'Saldo iniziale + entrate − uscite = saldo finale ✓' : `Non quadra: differenza ${euroDaCent(fin - (ini + b.totEntrate - b.totUscite))}`}</p>
  <p class="tenue">Prospetto per cassa: soldi effettivamente incassati e pagati nell'esercizio, tutte le gestioni.</p>`;
}

// Prospetto: righe = condòmini, colonne = spese raggruppate per voce (tocca la voce per aprirla, tocca la spesa per il riparto).
// Dati del prospetto: spese raggruppate per voce e quota di ogni conto per ogni spesa.
function datiProspetto(q, b) {
  const perVoce = {};
  for (const s of b.spese) (perVoce[s.voceId] ||= []).push(s);
  const voci = Object.keys(perVoce).sort((a, z) => (q.V[a]?.nome || '').localeCompare(q.V[z]?.nome || ''));
  for (const v of voci) perVoce[v].sort((a, z) => eff(a).localeCompare(eff(z)));
  const quote = {};
  for (const s of b.spese) {
    const t = q.T[s.tabellaId] || q.T[q.V[s.voceId]?.tabellaId];
    const m = new Map();
    if (t) for (const x of ripartoSpesa(s, t, q.unita, q.titolarita, q.V[s.voceId]).righe) {
      m.set(`${x.unita.id}|proprietario`, x.quotaProp);
      if (x.quotaInq) m.set(`${x.unita.id}|inquilino`, x.quotaInq);
    }
    quote[s.id] = m;
  }
  return { perVoce, voci, quote };
}

function htmlProspetto(q, b, es, nomi) {
  const conRiporto = stato.prospettoRiporto !== false;
  const aperte = (stato.prospettoAperte ||= new Set());
  const { perVoce, voci, quote } = datiProspetto(q, b);
  const cella = (k, s) => quote[s.id].get(k) || 0;
  const totVoce = (k, v) => perVoce[v].reduce((t, s) => t + cella(k, s), 0);
  const cols = [];
  for (const v of voci) {
    const nome = q.V[v]?.nome || 'Senza voce';
    if (aperte.has(v)) {
      for (const s of perVoce[v]) cols.push({ tipo: 'spesa', s, v, intest: `<button class="th-btn spesa" data-spesa="${s.id}" title="Vedi il riparto">${esc(s.descrizione)}<small>${dataIT(eff(s))} · ${euroDaCent(s.totale)}</small></button>` });
      cols.push({ tipo: 'voce', v, intest: `<button class="th-btn voce aperta" data-voce="${v}">▾ ${esc(nome)}<small>totale</small></button>` });
    } else cols.push({ tipo: 'voce', v, intest: `<button class="th-btn voce" data-voce="${v}">▸ ${esc(nome)}<small>${perVoce[v].length} spese</small></button>` });
  }
  const val = (k, col) => (col.tipo === 'spesa' ? cella(k, col.s) : totVoce(k, col.v));
  const righe = b.righe.map((r) => {
    const dav = (conRiporto ? r.iniziale : 0) + r.cons - r.versato;
    return `<tr><td class="fisso">${esc(nomeUnita(r.x.unita))}${r.x.intestatario === 'inquilino' ? ' · inq.' : ''}<br><small class="tenue">${esc((nomi[r.x.unita.id] || []).join(' · '))}</small></td>
      ${cols.map((col) => { const x = val(r.x.k, col); return `<td class="num ${col.tipo === 'voce' && aperte.has(col.v) ? 'subtot' : ''}">${x ? euroDaCent(x) : '–'}</td>`; }).join('')}
      <td class="num forte">${euroDaCent(r.cons)}</td>${conRiporto ? `<td class="num">${euroDaCent(r.iniziale)}</td>` : ''}
      <td class="num">${euroDaCent(r.rate)}</td><td class="num">${euroDaCent(r.versato)}</td><td class="num forte ${dav > 0 ? 'rosso-t' : dav < 0 ? 'verde-t' : ''}">${euroDaCent(dav)}</td></tr>`;
  }).join('');
  const tot = (f) => b.righe.reduce((t, r) => t + f(r), 0);
  const totDav = tot((r) => (conRiporto ? r.iniziale : 0) + r.cons - r.versato);
  return `<div class="segmenti nascondi-stampa"><a href="#" data-riporto="0" class="${!conRiporto ? 'attivo' : ''}">Solo esercizio ${esc(es.nome)}</a>
      <a href="#" data-riporto="1" class="${conRiporto ? 'attivo' : ''}">Con riporto esercizio precedente</a></div>
    <div class="tabella-scorre"><table class="tab matrice"><thead><tr><th class="fisso">Condòmino</th>${cols.map((c) => `<th>${c.intest}</th>`).join('')}
      <th>Totale spese</th>${conRiporto ? '<th>Saldo iniziale</th>' : ''}<th>Quote da pagare</th><th>Quote pagate</th><th>Da versare</th></tr></thead>
      <tbody>${righe || '<tr><td>Nessun dato</td></tr>'}</tbody>
      <tfoot><tr><td class="fisso">Totale</td>${cols.map((col) => `<td class="num">${euroDaCent(col.tipo === 'spesa' ? col.s.totale : perVoce[col.v].reduce((t, s) => t + s.totale, 0))}</td>`).join('')}
        <td class="num">${euroDaCent(b.totCons)}</td>${conRiporto ? `<td class="num">${euroDaCent(tot((r) => r.iniziale))}</td>` : ''}
        <td class="num">${euroDaCent(tot((r) => r.rate))}</td><td class="num">${euroDaCent(tot((r) => r.versato))}</td><td class="num">${euroDaCent(totDav)}</td></tr></tfoot></table></div>
    <p class="tenue">Tocca il nome di una voce per vedere le singole spese; tocca una spesa per la sua ripartizione per tabella millesimale.
      Quote da pagare = rate stabilite per l'esercizio; quote pagate = versamenti fatti nell'esercizio.
      Da versare = ${conRiporto ? 'saldo iniziale + ' : ''}totale spese − quote pagate (positivo = da versare, negativo = a credito).</p>`;
}

function collegaProspetto(q, b) {
  $main.querySelectorAll('[data-riporto]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); stato.prospettoRiporto = a.dataset.riporto === '1'; ridisegna(); }));
  $main.querySelectorAll('[data-voce]').forEach((bt) => (bt.onclick = () => {
    const ap = (stato.prospettoAperte ||= new Set());
    if (ap.has(bt.dataset.voce)) ap.delete(bt.dataset.voce); else ap.add(bt.dataset.voce);
    ridisegna();
  }));
  $main.querySelectorAll('[data-spesa]').forEach((bt) => (bt.onclick = () => {
    const s = b.spese.find((x) => x.id === bt.dataset.spesa);
    const t = q.T[s.tabellaId] || q.T[q.V[s.voceId]?.tabellaId];
    const v = document.createElement('div');
    v.className = 'velo';
    v.innerHTML = `<div class="dialogo"><h3>${esc(s.descrizione)}</h3>
      <p class="tenue">${dataIT(eff(s))} · ${esc(q.F[s.fornitoreId]?.ragioneSociale || '')} · ${esc(q.V[s.voceId]?.nome || '')} · tabella ${esc(t?.nome || '—')}</p>
      ${t ? tabellaRiparto(ripartoSpesa(s, t, q.unita, q.titolarita, q.V[s.voceId]), t, q.V[s.voceId]) : '<div class="card avviso giallo">Spesa senza tabella di riparto.</div>'}
      <div class="azioni"><a class="btn" href="#/spesa/${s.id}">Apri la spesa</a><button class="btn primario" data-chiudi>Chiudi</button></div></div>`;
    v.addEventListener('click', (e) => { if (e.target === v || e.target.closest('[data-chiudi]') || e.target.closest('a')) v.remove(); });
    document.body.appendChild(v);
  }));
}

// Situazione patrimoniale per competenza alla chiusura dell'esercizio (Cass. 25446/2025: riepilogo per competenza).
function patrimoniale(q, b, es, rec, fondi) {
  const att = [], pas = [];
  att.push(['Cassa contanti', b.finale.cassa], ['Conto corrente condominiale', b.finale.conto]);
  // Crediti verso condòmini per anno di origine (quote scadute e non versate al termine dell'esercizio).
  const perAnno = {}; let condCredito = 0;
  for (const x of q.elenco) {
    const sit = situazione(x.rate, x.incassi.filter((i) => i.data <= es.al), es.al);
    condCredito += sit.credito;
    for (const r of x.rate) {
      if (r.importo <= 0 || r.scadenza > es.al) continue;
      const res = r.importo - (sit.pagato.get(r.id) || 0);
      if (res > 0) { const an = (r.dataBilancio || r.scadenza).slice(0, 4); perAnno[an] = (perAnno[an] || 0) + res; }
    }
  }
  for (const an of Object.keys(perAnno).sort()) att.push([`Crediti verso condòmini – quote ${an} non versate`, perAnno[an]]);
  if (!rec?.chiuso) {
    const debCong = b.righe.filter((r) => r.cong > 0).reduce((t, r) => t + r.cong, 0);
    const credCong = b.righe.filter((r) => r.cong < 0).reduce((t, r) => t - r.cong, 0);
    if (debCong) att.push([`Conguagli ${es.nome} da addebitare ai condòmini`, debCong]);
    if (credCong) pas.push([`Conguagli ${es.nome} da accreditare ai condòmini`, credCong]);
  }
  if (b.debiti) pas.push([`Debiti verso fornitori (${b.debitiSpese.length} spese non pagate)`, b.debiti]);
  const rit = b.ritenute - b.f24Versati;
  if (rit > 0) pas.push(["Ritenute d'acconto da versare all'Erario", rit]);
  if (b.finale.anticipi) pas.push(["Debiti verso l'amministratore (anticipi)", b.finale.anticipi]);
  if (condCredito) pas.push(['Versamenti dei condòmini in anticipo (a credito)', condCredito]);
  for (const f of fondi) if (f.saldo) pas.push([`Fondo speciale "${f.f.nome}" (art. 1135)`, f.saldo]);
  const totA = att.reduce((t, [, v]) => t + v, 0), totP = pas.reduce((t, [, v]) => t + v, 0);
  return { attivita: att, passivita: pas, totA, totP };
}

function htmlPatrimoniale(p, es) {
  const riga = ([k, v]) => `<tr><td>${esc(k)}</td><td class="num ${v < 0 ? 'rosso-t' : ''}">${euroDaCent(v)}</td></tr>`;
  const diff = p.totA - p.totP;
  return `<div class="tabella-scorre"><table class="tab fin cat">
    <tr><th>Attività</th><th class="num">Importo</th></tr>${p.attivita.map(riga).join('')}
    <tr class="tot"><td>Totale attività</td><td class="num">${euroDaCent(p.totA)}</td></tr>
    <tr><th>Passività e fondi</th><th class="num">Importo</th></tr>${p.passivita.map(riga).join('') || '<tr><td>Nessuna</td><td></td></tr>'}
    <tr class="tot"><td>Totale passività e fondi</td><td class="num">${euroDaCent(p.totP)}</td></tr>
    <tr class="tot grande"><td>${diff >= 0 ? 'Avanzo' : 'Disavanzo'} patrimoniale</td><td class="num ${diff < 0 ? 'rosso-t' : ''}">${euroDaCent(diff)}</td></tr>
  </table></div>
  <p class="tenue">Prospetto per competenza al ${dataIT(es.al)}: crediti e debiti esistenti a fine esercizio, anche se non ancora incassati o pagati. Un avanzo o disavanzo diverso da zero indica, ad esempio, saldi iniziali mancanti o quote incassate per altri esercizi.</p>`;
}

function bozzaNota(c, es, g, b, extra = {}) {
  const scost = b.totRate ? b.totSpese - b.totRate : null;
  return `Rendiconto della gestione ${g} dell'esercizio ${es.nome} (${dataIT(es.dal)} – ${dataIT(es.al)}) del ${c.denominazione}.

Le spese di competenza dell'esercizio ammontano a ${euroDaCent(b.totSpese)}${b.totRate ? `, a fronte di rate preventivate per ${euroDaCent(b.totRate)} (${scost >= 0 ? 'maggiori spese' : 'minori spese'} per ${euroDaCent(Math.abs(scost))})` : ''}. Le spese sono state ripartite tra le unità secondo le tabelle millesimali indicate per ciascuna voce.

Al ${dataIT(es.al)} la cassa contanti presenta un saldo di ${euroDaCent(b.finale.cassa)} e il conto corrente condominiale un saldo contabile di ${euroDaCent(b.finale.conto)}.
I crediti verso i condòmini per quote scadute e non versate ammontano a ${euroDaCent(b.crediti)}; i debiti verso i fornitori per spese non ancora pagate a ${euroDaCent(b.debiti)}${b.finale.anticipi ? `; le somme anticipate dall'amministratore da rimborsare a ${euroDaCent(b.finale.anticipi)}` : ''}.${b.ritenute ? ` Le ritenute d'acconto operate nell'esercizio sono pari a ${euroDaCent(b.ritenute)}.` : ''}

Il conguaglio di ciascuna unità (quota a consuntivo meno rate emesse) è indicato nello stato di riparto e sarà addebitato o accreditato nell'esercizio successivo.

RAPPORTI IN CORSO
${(extra.contratti || []).map((f) => `- ${f.ragioneSociale}: ${f.contratto}${f.scadenzaContratto ? ` (scadenza ${dataIT(f.scadenzaContratto)})` : ''}`).join('\n') || '- Nessun contratto in corso registrato.'}

FONDI E RISERVE
${(extra.fondi || []).map((x) => `- Fondo speciale "${x.f.nome}": deliberato ${euroDaCent(x.f.importo || 0)}, raccolto ${euroDaCent(x.incassato)}, utilizzato ${euroDaCent(x.speso)}, disponibile ${euroDaCent(x.saldo)}.`).join('\n') || '- Nessun fondo costituito.'}

MOROSITÀ E AZIONI INTRAPRESE
${(extra.morosi || []).map((m) => { const ult = [...m.x.solleciti].sort((p, q) => q.data.localeCompare(p.data))[0]; return `- ${nomeUnita(m.x.unita)}: ${euroDaCent(m.sit.scaduto)} scaduti${ult ? ` – ultimo sollecito: ${ult.livello} del ${dataIT(ult.data)}` : ' – nessun sollecito inviato'}.`; }).join('\n') || '- Nessuna morosità a fine esercizio.'}
Il termine per avviare la riscossione forzosa dei crediti dell'esercizio è di sei mesi dalla sua chiusura (art. 1129 c. 9 c.c.), salvo dispensa dell'assemblea.

QUESTIONI PENDENTI
- (indicare liti in corso, contestazioni, sinistri, pratiche aperte, oppure "Nessuna questione pendente")`;
}

// ---------- Vista ----------
export async function vistaBilancio(c) {
  const q = await caricaQuote(c);
  const elenco = esercizi(c, q);
  const es = elenco.find((e) => e.anno === stato.bilancioAnno) || elenco[0];
  const g = stato.bilancioGestione || 'ordinaria';
  const b = calcola(c, q, es, g);
  const rec = (await db.tutti('bilanci', 'condominioId', c.id)).find((x) => x.chiave === b.chiave) || null;
  const nomi = await nomiTitolari(q);
  const fondi = calcolaFondi(q, es.al);
  const pat = patrimoniale(q, b, es, rec, fondi);
  const extraNota = { fondi, contratti: q.fornitori.filter((f) => f.contratto && (!f.scadenzaContratto || f.scadenzaContratto >= es.al)),
    morosi: q.elenco.map((x) => ({ x, sit: situazione(x.rate, x.incassi.filter((i) => i.data <= es.al), es.al) })).filter((m) => m.sit.scaduto > 0) };
  const conInq = b.righe.some((r) => r.x.intestatario === 'inquilino');
  const vociUsate = [...new Set([...Object.keys(b.perVoce), ...Object.keys(b.prevVoce)])].sort((a, z) => (q.V[a]?.nome || '').localeCompare(q.V[z]?.nome || ''));
  const totPrevVoci = Object.values(b.prevVoce).reduce((t, v) => t + v, 0);
  const congSalvato = rec?.chiuso ? q.rate.filter((r) => r.rifBilancio === b.chiave).reduce((t, r) => t + r.importo, 0) : null;
  const ok = (v) => `<span class="${v ? 'verde-t' : 'rosso-t'}">${v ? '✓' : '✗'}</span>`;
  const rigaConto = (k, nome) => {
    const v = b.voci[k];
    return `<tr><th colspan="2">${nome}</th></tr>
      <tr><td>Saldo iniziale</td><td class="num">${euroDaCent(b.iniziale[k])}</td></tr>
      <tr><td>+ Incassi quote</td><td class="num">${euroDaCent(v.incassi)}</td></tr>
      ${v.altreEntrate ? `<tr><td>+ Altre entrate</td><td class="num">${euroDaCent(v.altreEntrate)}</td></tr>` : ''}
      <tr><td>− Pagamenti spese</td><td class="num">${euroDaCent(v.pagamenti)}</td></tr>
      ${v.f24 ? `<tr><td>− Versamenti F24</td><td class="num">${euroDaCent(v.f24)}</td></tr>` : ''}
      <tr><td>± Versamenti / prelievi</td><td class="num">${euroDaCent(v.giroconti)}</td></tr>
      ${v.rimborsi ? `<tr><td>− Rimborsi anticipi</td><td class="num">${euroDaCent(v.rimborsi)}</td></tr>` : ''}
      <tr class="tot"><td>Saldo finale al ${dataIT(es.al)}</td><td class="num ${b.finale[k] < 0 ? 'rosso-t' : ''}">${euroDaCent(b.finale[k])}</td></tr>`;
  };

  $main.innerHTML = `<div class="solo-stampa intest-stampa"><b>${esc(c.denominazione)}</b> – Rendiconto esercizio ${esc(es.nome)} (${dataIT(es.dal)} – ${dataIT(es.al)}) – gestione ${g}</div>
    <a class="indietro nascondi-stampa" href="#/altro">‹ Altro</a>
    <div class="filtri nascondi-stampa">
      <select id="b-es">${elenco.map((e) => `<option value="${e.anno}" ${e.anno === es.anno ? 'selected' : ''}>Esercizio ${e.nome} (${dataIT(e.dal)} – ${dataIT(e.al)})</option>`).join('')}</select>
      <select id="b-g"><option value="ordinaria" ${g === 'ordinaria' ? 'selected' : ''}>Gestione ordinaria</option><option value="straordinaria" ${g === 'straordinaria' ? 'selected' : ''}>Gestione straordinaria</option></select>
    </div>
    <div class="card"><div class="riga-titolo"><h2>Rendiconto ${esc(es.nome)} – ${g}</h2>${rec?.chiuso ? '<span class="etichetta verde">chiuso</span>' : '<span class="etichetta gialla">aperto</span>'}</div>
      <p class="tenue">${esc(c.denominazione)} · ${dataIT(es.dal)} – ${dataIT(es.al)}${rec?.chiuso ? ` · chiuso il ${dataIT(rec.chiusoIl)}, conguaglio con scadenza ${dataIT(rec.scadenzaConguaglio)}` : ''}</p>
      <div class="numeri quattro"><div><b>${euroDaCent(b.totSpese)}</b><span>spese a consuntivo</span></div><div><b>${euroDaCent(b.totRate)}</b><span>rate emesse</span></div>
        <div><b class="${b.totSpese - b.totRate > 0 ? 'rosso-t' : 'verde-t'}">${euroDaCent(b.totSpese - b.totRate)}</b><span>conguaglio totale</span></div><div><b>${euroDaCent(b.crediti)}</b><span>crediti vs condòmini</span></div></div>
      <div class="azioni-riga nascondi-stampa"><a class="btn piccolo primario" href="#/rendiconto">📄 Rendiconto sintetico</a>
        <button class="btn piccolo" id="b-stampa">📄 Tutto in PDF</button><button class="btn piccolo" id="b-excel">📊 Tutto in Excel</button>
        ${rec?.chiuso ? '<button class="btn piccolo rosso-t" id="b-riapri">Riapri esercizio</button>' : '<button class="btn piccolo primario" id="b-chiudi">Chiudi esercizio e riporta il conguaglio</button>'}</div>
      ${rec?.chiuso && congSalvato !== b.totCong ? `<div class="card avviso rosso">Dopo la chiusura sono cambiati dei dati: il conguaglio riportato (${euroDaCent(congSalvato)}) non corrisponde più a quello calcolato (${euroDaCent(b.totCong)}). Riapri e richiudi l'esercizio.</div>` : ''}
    </div>

    <details class="card sez" data-sez="1" open><summary><h3>1 · Riepilogo finanziario</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="1">PDF</button><button type="button" data-xls="1">Excel</button></span></summary>
      <div class="tabella-scorre"><table class="tab fin">${rigaConto('cassa', 'Cassa contanti')}${rigaConto('conto', 'Conto corrente condominiale')}
        <tr><th colspan="2">Situazione al ${dataIT(es.al)}</th></tr>
        <tr><td>Crediti verso condòmini (quote scadute non versate)</td><td class="num">${euroDaCent(b.crediti)}</td></tr>
        <tr><td>Debiti verso fornitori (${b.debitiSpese.length} spese non pagate)</td><td class="num">${euroDaCent(b.debiti)}</td></tr>
        <tr><td>Anticipi dell'amministratore da rimborsare</td><td class="num">${euroDaCent(b.finale.anticipi)}</td></tr>
        <tr><td>Ritenute d'acconto operate nell'esercizio</td><td class="num">${euroDaCent(b.ritenute)}</td></tr>
        <tr><td>Ritenute versate con F24 nell'esercizio</td><td class="num">${euroDaCent(b.f24Versati)}</td></tr>
        <tr><td>Ritenute ancora da versare</td><td class="num ${b.ritenute - b.f24Versati > 0 ? 'rosso-t' : ''}">${euroDaCent(b.ritenute - b.f24Versati)}</td></tr>
      </table></div>
      <p class="tenue">Cassa e conto riguardano tutte le gestioni e usano le date reali dei movimenti.</p>
      <h4>Quadratura con la banca e la cassa</h4>
      <div class="due"><label>Saldo da estratto conto al ${dataIT(es.al)} (€)<input id="q-banca" inputmode="decimal" value="${rec?.saldoBanca != null ? (rec.saldoBanca / 100).toFixed(2).replace('.', ',') : ''}"></label>
        <label>Contanti contati in cassa (€)<input id="q-cassa" inputmode="decimal" value="${rec?.contantiContati != null ? (rec.contantiContati / 100).toFixed(2).replace('.', ',') : ''}"></label></div>
      <button class="btn piccolo nascondi-stampa" id="q-salva">Verifica e salva</button>
      ${rec?.saldoBanca != null ? `<p class="quadratura ${rec.saldoBanca === b.finale.conto ? 'ok' : 'ko'}">Conto: banca ${euroDaCent(rec.saldoBanca)} − contabile ${euroDaCent(b.finale.conto)} = differenza <b>${euroDaCent(rec.saldoBanca - b.finale.conto)}</b> ${rec.saldoBanca === b.finale.conto ? '✓ Quadra' : ''}</p>` : ''}
      ${rec?.contantiContati != null ? `<p class="quadratura ${rec.contantiContati === b.finale.cassa ? 'ok' : 'ko'}">Cassa: contati ${euroDaCent(rec.contantiContati)} − contabile ${euroDaCent(b.finale.cassa)} = differenza <b>${euroDaCent(rec.contantiContati - b.finale.cassa)}</b> ${rec.contantiContati === b.finale.cassa ? '✓ Quadra' : ''}</p>` : ''}
    </details>

    <details class="card sez" data-sez="2" open><summary><h3>2 · Situazione patrimoniale al ${dataIT(es.al)}</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="2">PDF</button><button type="button" data-xls="2">Excel</button></span></summary>
      ${htmlPatrimoniale(pat, es)}</details>

    <details class="card sez" data-sez="3" open><summary><h3>3 · Entrate e uscite per categoria</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="3">PDF</button><button type="button" data-xls="3">Excel</button></span></summary>
      ${htmlEntrateUscite(b, es)}</details>

    <details class="card sez" data-sez="4" open><summary><h3>4 · Consuntivo per voce</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="4">PDF</button><button type="button" data-xls="4">Excel</button></span></summary>
      <div class="tabella-scorre"><table class="tab"><thead><tr><th>Voce</th><th>Consuntivo</th><th>Preventivo</th><th>Scost. €</th><th>Scost. %</th></tr></thead><tbody>
      ${vociUsate.map((v) => { const cv = b.perVoce[v] || 0, pv = b.prevVoce[v] || 0; return `<tr><td>${esc(q.V[v]?.nome || '—')}</td><td class="num">${euroDaCent(cv)}</td><td class="num">${pv ? euroDaCent(pv) : '—'}</td><td class="num ${pv - cv > 0 ? 'verde-t' : pv - cv < 0 ? 'rosso-t' : ''}">${pv ? euroDaCent(pv - cv) : ''}</td><td class="num ${pv - cv > 0 ? 'verde-t' : pv - cv < 0 ? 'rosso-t' : ''}">${pv ? scostPct(cv, pv) : ''}</td></tr>`; }).join('') || '<tr><td colspan="5">Nessuna spesa nell\'esercizio.</td></tr>'}
      </tbody><tfoot><tr><td>Totale</td><td class="num">${euroDaCent(b.totSpese)}</td><td class="num">${totPrevVoci ? euroDaCent(totPrevVoci) : euroDaCent(b.totRate)}</td>
        ${(() => { const d = (totPrevVoci || b.totRate) - b.totSpese, cl = d > 0 ? 'verde-t' : d < 0 ? 'rosso-t' : ''; return `<td class="num ${cl}">${euroDaCent(d)}</td><td class="num ${cl}">${scostPct(b.totSpese, totPrevVoci || b.totRate)}</td>`; })()}</tr></tfoot></table></div>
      <p class="tenue">Scostamento = preventivo − consuntivo: positivo (verde) = si è speso meno del previsto; negativo (rosso) = si è speso di più.</p>
      ${!totPrevVoci && b.totRate ? '<p class="tenue">Il piano rate non ha un preventivo per voce (metodo A o B): il confronto è sul totale delle rate.</p>' : ''}</details>

    <details class="card sez" data-sez="5" open><summary><h3>5 · Prospetto spese per condòmino</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="5">PDF</button><button type="button" data-xls="5">Excel</button></span></summary>
      ${htmlProspetto(q, b, es, nomi)}</details>

    <details class="card sez" data-sez="6"><summary><h3>6 · Stato di riparto e conguagli</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="6">PDF</button><button type="button" data-xls="6">Excel</button></span></summary>
      <div class="tabella-scorre"><table class="tab"><thead><tr><th>Unità</th><th>Quota consuntivo</th><th>Rate emesse</th><th>Rate pagate</th><th>Conguaglio</th></tr></thead><tbody>
      ${b.righe.map((r) => `<tr><td>${esc(nomeUnita(r.x.unita))}${r.x.intestatario === 'inquilino' ? ' · inquilino' : ''}<br><small class="tenue">${esc((nomi[r.x.unita.id] || []).join(' · '))}</small></td>
        <td class="num">${euroDaCent(r.cons)}</td><td class="num">${euroDaCent(r.rate)}</td><td class="num ${r.ratePagate < r.rate ? 'rosso-t' : ''}">${euroDaCent(r.ratePagate)}</td><td class="num ${r.cong > 0 ? 'rosso-t' : r.cong < 0 ? 'verde-t' : ''}">${euroDaCent(r.cong)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>Totale</td><td class="num">${euroDaCent(b.totCons)}</td><td class="num">${euroDaCent(b.totRateR)}</td><td class="num">${euroDaCent(b.righe.reduce((t, r) => t + r.ratePagate, 0))}</td><td class="num">${euroDaCent(b.totCong)}</td></tr></tfoot></table></div>
      <p class="tenue">Rate pagate = parte delle rate dell'esercizio coperta dai versamenti fatti entro il ${dataIT(es.al)} (in rosso se non tutte pagate). Il conguaglio si calcola sulle rate emesse, pagate o no: le rate non pagate restano dovute. Conguaglio positivo = il condòmino deve versare; negativo = è a credito.${conInq ? ' Le quote a carico degli inquilini sono su righe separate.' : ''}</p>
      <h4>Situazione dei condòmini</h4>
      <div class="tabella-scorre"><table class="tab"><thead><tr><th>Unità</th><th>Saldo iniziale</th><th>Addebiti</th><th>Versato</th><th>Saldo al ${dataIT(es.al)}</th><th>Dopo conguaglio</th></tr></thead><tbody>
      ${b.righe.map((r) => `<tr><td>${esc(nomeUnita(r.x.unita))}${r.x.intestatario === 'inquilino' ? ' · inq.' : ''}</td><td class="num">${euroDaCent(r.iniziale)}</td><td class="num">${euroDaCent(r.addebiti)}</td>
        <td class="num">${euroDaCent(r.versato)}</td><td class="num">${euroDaCent(r.saldoAl)}</td><td class="num ${r.dopo > 0 ? 'rosso-t' : r.dopo < 0 ? 'verde-t' : ''}"><b>${euroDaCent(r.dopo)}</b></td></tr>`).join('')}
      </tbody></table></div>
      <p class="tenue">Saldo finale = saldo iniziale + quota a consuntivo − versato. Positivo = debito del condòmino.</p></details>

    <details class="card sez" data-sez="7"><summary><h3>7 · Prima nota entrate / uscite (${b.righeNota.length} movimenti)</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="7">PDF</button><button type="button" data-xls="7">Excel</button></span></summary>
      <div class="tabella-scorre"><table class="tab estratto primanota"><thead><tr><th>Data</th><th>N. doc.</th><th>Descrizione</th><th>Categoria</th><th>Fornitore / condòmino</th><th>Entrate</th><th>Uscite</th><th>Saldo</th></tr></thead><tbody>
      <tr class="tot"><td>${dataIT(es.dal)}</td><td></td><td>Saldo iniziale (cassa + conto)</td><td></td><td></td><td></td><td></td><td class="num">${euroDaCent(b.iniziale.cassa + b.iniziale.conto)}</td></tr>
      ${b.righeNota.map((m) => `<tr><td>${dataIT(m.data)}</td><td>${esc(m.doc)}</td><td>${esc(m.descr)}</td><td>${esc(m.cat)}</td><td>${esc(m.chi)}</td>
        <td class="num">${m.entrata != null ? euroDaCent(m.entrata) : ''}</td><td class="num">${m.uscita != null ? euroDaCent(m.uscita) : ''}</td><td class="num">${euroDaCent(m.saldo)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="5">Totali</td><td class="num">${euroDaCent(b.righeNota.reduce((t, m) => t + (m.entrata || 0), 0))}</td>
        <td class="num">${euroDaCent(b.righeNota.reduce((t, m) => t + (m.uscita || 0), 0))}</td><td class="num">${euroDaCent(b.finale.cassa + b.finale.conto)}</td></tr></tfoot></table></div>
      <p class="tenue">Versamenti e prelievi tra cassa e conto non compaiono: non cambiano il totale. I pagamenti anticipati da te compaiono quando li rimborsi.</p></details>

    <details class="card sez" data-sez="8" open><summary><h3>8 · Nota sintetica esplicativa</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="8">PDF</button><button type="button" data-xls="8">Excel</button></span></summary>
      <textarea id="b-nota" rows="12" class="nota">${esc(rec?.nota || bozzaNota(c, es, g, b, extraNota))}</textarea>
      <div class="azioni-riga nascondi-stampa"><button class="btn piccolo primario" id="b-salva-nota">Salva nota</button><button class="btn piccolo" id="b-rigenera">Rigenera bozza</button></div>
      ${rec?.nota ? '' : '<p class="tenue nascondi-stampa">Bozza generata dall\'app: modificala e salvala.</p>'}</details>

    <details class="card sez" data-sez="9" open><summary><h3>9 · Controlli di quadratura</h3><span class="esporta nascondi-stampa"><button type="button" data-pdf="9">PDF</button><button type="button" data-xls="9">Excel</button></span></summary>
      <ul class="controlli">
        <li>${ok(b.quadra.riparto)} Totale ripartito ${euroDaCent(b.ripartito)} = spese a consuntivo ${euroDaCent(b.totSpese)}${b.senzaTabella.length ? ` – <span class="rosso-t">${b.senzaTabella.length} spese senza tabella (${euroDaCent(b.senzaTabella.reduce((t, s) => t + s.totale, 0))})</span>` : ''}</li>
        <li>${ok(b.quadra.cassa)} Cassa: saldo iniziale + movimenti = saldo finale (${euroDaCent(b.finale.cassa)})</li>
        <li>${ok(b.quadra.conto)} Conto: saldo iniziale + movimenti = saldo finale (${euroDaCent(b.finale.conto)})</li>
        <li>${ok(b.quadra.conguagli)} Conguagli ${euroDaCent(b.totCong)} = consuntivo ${euroDaCent(b.totCons)} − rate ${euroDaCent(b.totRateR)}</li>
        ${b.finale.cassa < 0 ? `<li>${ok(false)} Cassa negativa a fine esercizio</li>` : ''}
        ${(() => { const f = b.spese.filter((x) => /\bf24\b|ritenut/i.test(`${x.descrizione} ${q.V[x.voceId]?.nome || ''}`)); return f.length ? `<li><span class="rosso-t">⚠</span> ${f.length} spese sembrano versamenti F24 (${f.map((x) => esc(x.descrizione)).join(', ')}): le ritenute sono già nelle fatture, così vengono ripartite due volte. Annulla la spesa e registra l'F24 in Conti → Versamento F24.</li>` : ''; })()}
      </ul></details>`;

  const $ = (s) => $main.querySelector(s);
  $('#b-es').onchange = (e) => { stato.bilancioAnno = +e.target.value; ridisegna(); };
  $('#b-g').onchange = (e) => { stato.bilancioGestione = e.target.value; ridisegna(); };
  // ---------- Esportazioni ----------
  const E = (cent) => (cent == null ? null : cent / 100);
  const nomiDi = (r) => (nomi[r.x.unita.id] || []).join(', ');
  const unitaDi = (r) => nomeUnita(r.x.unita) + (r.x.intestatario === 'inquilino' ? ' (inquilino)' : '');
  const titolo = `Bilancio ${c.denominazione} ${es.nome} ${g}`;
  const testa = [[`${c.denominazione} – esercizio ${es.nome} (${dataIT(es.dal)} – ${dataIT(es.al)}) – gestione ${g}`], []];
  const fogli = {
    1: () => {
      const conto = (k, n) => { const vv = b.voci[k]; return [[n], ['Saldo iniziale', E(b.iniziale[k])], ['+ Incassi quote', E(vv.incassi)], ['+ Altre entrate', E(vv.altreEntrate)],
        ['− Pagamenti spese', E(vv.pagamenti)], ['− Versamenti F24', E(vv.f24)], ['± Versamenti / prelievi', E(vv.giroconti)], ['− Rimborsi anticipi', E(vv.rimborsi)], [`Saldo finale al ${dataIT(es.al)}`, E(b.finale[k])], []]; };
      return [{ nome: 'Riepilogo finanziario', formati: { 1: 'euro' }, larghezze: [52, 16], righe: [...testa, ...conto('cassa', 'Cassa contanti'), ...conto('conto', 'Conto corrente condominiale'),
        [`Situazione al ${dataIT(es.al)}`], ['Crediti verso condòmini (quote scadute non versate)', E(b.crediti)], ['Debiti verso fornitori', E(b.debiti)],
        ["Anticipi dell'amministratore da rimborsare", E(b.finale.anticipi)], ["Ritenute d'acconto operate", E(b.ritenute)], ['Ritenute versate con F24', E(b.f24Versati)], ['Ritenute da versare', E(b.ritenute - b.f24Versati)],
        ...(rec?.saldoBanca != null ? [[], ['Saldo da estratto conto bancario', E(rec.saldoBanca)], ['Differenza con il conto', E(rec.saldoBanca - b.finale.conto)]] : []),
        ...(rec?.contantiContati != null ? [['Contanti contati in cassa', E(rec.contantiContati)], ['Differenza con la cassa', E(rec.contantiContati - b.finale.cassa)]] : [])] }];
    },
    2: () => [{ nome: 'Situazione patrimoniale', formati: { 1: 'euro' }, larghezze: [60, 16], righe: [...testa,
      ['ATTIVITÀ', 'Importo'], ...pat.attivita.map(([k, x]) => [k, E(x)]), ['Totale attività', E(pat.totA)], [],
      ['PASSIVITÀ E FONDI', 'Importo'], ...pat.passivita.map(([k, x]) => [k, E(x)]), ['Totale passività e fondi', E(pat.totP)], [],
      ['Differenza (avanzo / disavanzo)', E(pat.totA - pat.totP)]] }],
    3: () => {
      const ord = (o) => Object.entries(o).filter(([, x]) => x).sort((p1, p2) => p2[1] - p1[1]);
      return [{ nome: 'Entrate e uscite', formati: { 1: 'euro', 2: 'perc' }, larghezze: [44, 16, 10], righe: [...testa,
        ['Entrate per categoria', 'Importo', '%'], ...ord(b.entrateCat).map(([k, x]) => [k, E(x), b.totEntrate ? x / b.totEntrate : null]), ['Totale entrate', E(b.totEntrate)], [],
        ['Uscite per categoria', 'Importo', '%'], ...ord(b.usciteCat).map(([k, x]) => [k, E(x), b.totUscite ? x / b.totUscite : null]), ['Totale uscite', E(b.totUscite)], [],
        ['Situazione condominio (cassa + conto)'], ['Saldo iniziale', E(b.iniziale.cassa + b.iniziale.conto)], ['+ Totale entrate', E(b.totEntrate)], ['− Totale uscite', E(b.totUscite)],
        ['Saldo finale (cassa + conto)', E(b.finale.cassa + b.finale.conto)]] }];
    },
    4: () => [{ nome: 'Consuntivo per voce', formati: { 1: 'euro', 2: 'euro', 3: 'euro', 4: 'perc' }, larghezze: [40, 14, 14, 14, 10], righe: [...testa,
      ['Voce', 'Consuntivo', 'Preventivo', 'Scostamento €', 'Scostamento %'],
      ...vociUsate.map((x) => { const cv = b.perVoce[x] || 0, pv = b.prevVoce[x] || 0; return [q.V[x]?.nome || '—', E(cv), pv ? E(pv) : null, pv ? E(pv - cv) : null, pv ? (pv - cv) / pv : null]; }),
      ['Totale', E(b.totSpese), E(totPrevVoci || b.totRate), E((totPrevVoci || b.totRate) - b.totSpese), (totPrevVoci || b.totRate) ? ((totPrevVoci || b.totRate) - b.totSpese) / (totPrevVoci || b.totRate) : null],
      [], ['Scostamento = preventivo − consuntivo: positivo = speso meno del previsto']] }],
    5: () => {
      const conRip = stato.prospettoRiporto !== false;
      const { perVoce, voci, quote } = datiProspetto(q, b);
      const cella = (k, sp) => quote[sp.id].get(k) || 0;
      const coda = (r) => { const dav = (conRip ? r.iniziale : 0) + r.cons - r.versato; return [E(r.cons), ...(conRip ? [E(r.iniziale)] : []), E(r.rate), E(r.versato), E(dav)]; };
      const testaCoda = ['Totale spese', ...(conRip ? ['Saldo iniziale'] : []), 'Quote da pagare', 'Quote pagate', 'Da versare'];
      const totCoda = () => { const t = (f) => b.righe.reduce((x, r) => x + f(r), 0); return [E(b.totCons), ...(conRip ? [E(t((r) => r.iniziale))] : []), E(t((r) => r.rate)), E(t((r) => r.versato)), E(t((r) => (conRip ? r.iniziale : 0) + r.cons - r.versato))]; };
      const fmt = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 2, 'euro']));
      const spese = voci.flatMap((x) => perVoce[x]);
      return [
        { nome: 'Prospetto per voce', formati: fmt(voci.length + 5), larghezze: [26, 30, ...voci.map(() => 16), 14, 14, 14, 14, 14], righe: [...testa,
          ['Unità', 'Nominativi', ...voci.map((x) => q.V[x]?.nome || 'Senza voce'), ...testaCoda],
          ...b.righe.map((r) => [unitaDi(r), nomiDi(r), ...voci.map((x) => E(perVoce[x].reduce((t, sp) => t + cella(r.x.k, sp), 0))), ...coda(r)]),
          ['Totale', '', ...voci.map((x) => E(perVoce[x].reduce((t, sp) => t + sp.totale, 0))), ...totCoda()]] },
        { nome: 'Prospetto per spesa', formati: fmt(spese.length + 5), larghezze: [26, 30, ...spese.map(() => 16), 14, 14, 14, 14, 14], righe: [...testa,
          ['', '', ...spese.map((sp) => q.V[sp.voceId]?.nome || '')],
          ['Unità', 'Nominativi', ...spese.map((sp) => `${sp.descrizione} (${dataIT(eff(sp))})`), ...testaCoda],
          ...b.righe.map((r) => [unitaDi(r), nomiDi(r), ...spese.map((sp) => E(cella(r.x.k, sp))), ...coda(r)]),
          ['Totale', '', ...spese.map((sp) => E(sp.totale)), ...totCoda()]] },
      ];
    },
    6: () => [{ nome: 'Stato di riparto', formati: { 2: 'euro', 3: 'euro', 4: 'euro', 5: 'euro', 6: 'euro', 7: 'euro', 8: 'euro', 9: 'euro', 10: 'euro' }, larghezze: [26, 30, 14, 14, 14, 14, 14, 14, 14, 14, 16], righe: [...testa,
      ['Unità', 'Nominativi', 'Quota consuntivo', 'Rate emesse', 'Rate pagate', 'Conguaglio', 'Saldo iniziale', 'Addebiti', 'Versato', `Saldo al ${dataIT(es.al)}`, 'Dopo conguaglio'],
      ...b.righe.map((r) => [unitaDi(r), nomiDi(r), E(r.cons), E(r.rate), E(r.ratePagate), E(r.cong), E(r.iniziale), E(r.addebiti), E(r.versato), E(r.saldoAl), E(r.dopo)]),
      ['Totale', '', E(b.totCons), E(b.totRateR), E(b.righe.reduce((t, r) => t + r.ratePagate, 0)), E(b.totCong)]] }],
    7: () => [{ nome: 'Prima nota', formati: { 5: 'euro', 6: 'euro', 7: 'euro' }, larghezze: [11, 14, 40, 30, 26, 14, 14, 14], righe: [...testa,
      ['Data', 'N. doc.', 'Descrizione', 'Categoria', 'Fornitore / condòmino', 'Entrate', 'Uscite', 'Saldo progressivo'],
      [dataIT(es.dal), '', 'Saldo iniziale (cassa + conto)', '', '', null, null, E(b.iniziale.cassa + b.iniziale.conto)],
      ...b.righeNota.map((m) => [dataIT(m.data), m.doc, m.descr, m.cat, m.chi, E(m.entrata), E(m.uscita), E(m.saldo)]),
      ['Totali', '', '', '', '', E(b.righeNota.reduce((t, m) => t + (m.entrata || 0), 0)), E(b.righeNota.reduce((t, m) => t + (m.uscita || 0), 0)), E(b.finale.cassa + b.finale.conto)]] }],
    8: () => [{ nome: 'Nota sintetica', larghezze: [120], righe: [...testa, ...($('#b-nota').value.split('\n').map((l) => [l]))] }],
    9: () => [{ nome: 'Controlli di quadratura', larghezze: [120], righe: [...testa, ...[...$main.querySelectorAll('.controlli li')].map((li) => [li.innerText])] }],
  };
  const NOMI_SEZ = { 1: 'Riepilogo finanziario', 2: 'Situazione patrimoniale', 3: 'Entrate e uscite', 4: 'Consuntivo per voce', 5: 'Prospetto condomini', 6: 'Stato di riparto', 7: 'Prima nota', 8: 'Nota sintetica', 9: 'Controlli' };
  const excel = (sez) => scaricaExcel(sez ? `${titolo} - ${NOMI_SEZ[sez]}` : titolo, sez ? fogli[sez]() : Object.keys(fogli).flatMap((k) => fogli[k]()))
    .then(() => toast('File Excel creato')).catch((e) => toast(e.message, 'ko'));
  $main.querySelectorAll('[data-xls]').forEach((bt) => bt.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); excel(bt.dataset.xls); }));
  $main.querySelectorAll('[data-pdf]').forEach((bt) => bt.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); stampa([bt.closest('details')]); }));
  $('#b-excel').onclick = () => excel(null);
  $('#b-stampa').onclick = () => stampa();
  const salvaRec = (agg) => db.salva('bilanci', { ...(rec || {}), condominioId: c.id, chiave: b.chiave, anno: es.anno, nome: es.nome, dal: es.dal, al: es.al, gestione: g, ...agg });
  $('#b-salva-nota').onclick = async () => { await salvaRec({ nota: $('#b-nota').value }); toast('Nota salvata'); ridisegna(); };
  $('#q-salva').onclick = async () => {
    const lb = centDaTesto($('#q-banca').value), lc = centDaTesto($('#q-cassa').value);
    if (Number.isNaN(lb) || Number.isNaN(lc)) { toast('Importo non valido (es. 1.364,20)', 'ko'); return; }
    await salvaRec({ saldoBanca: lb, contantiContati: lc }); toast('Quadratura salvata'); ridisegna();
  };
  collegaProspetto(q, b);
  $('#b-rigenera').onclick = () => { $('#b-nota').value = bozzaNota(c, es, g, b, extraNota); toast('Bozza rigenerata: ricordati di salvare'); };

  $('#b-chiudi')?.addEventListener('click', () => {
    if (!b.quadra.riparto) { toast('Prima sistema le spese senza tabella di riparto', 'ko'); return; }
    const prossimo = q.piani.filter((p) => !p.annullato && p.gestione === g && p.dal > es.al).sort((a, z) => a.dal.localeCompare(z.dal))[0];
    const giornoRate = Number(c.giornoScadenzaRate) || 10;
    const sugg = prossimo?.scadenze?.[0] || generaScadenze(`${es.anno + 1}${es.dal.slice(4)}`, 1, giornoRate)[0];
    const daFare = b.righe.filter((r) => r.cong !== 0);
    apriModulo({
      titolo: 'Chiudi esercizio',
      extraTesta: `<div class="card piccola">Vengono creati <b>${daFare.length}</b> conguagli per un totale di <b>${euroDaCent(b.totCong)}</b>
        (${daFare.filter((r) => r.cong > 0).length} a debito, ${daFare.filter((r) => r.cong < 0).length} a credito). Compariranno negli estratti conto e negli incassi.</div>`,
      schema: [{ k: 'scadenza', l: 'Scadenza del conguaglio', t: 'date', obbl: true, pred: sugg, aiuto: 'Di solito insieme alla prima rata dell\'esercizio successivo.' }],
      onSalva: async (v) => {
        const ops = daFare.map((r) => ({ archivio: 'rate', record: {
          condominioId: c.id, pianoId: 'conguaglio', unitaId: r.x.unita.id, intestatario: r.x.intestatario, n: 0, scadenza: v.scadenza, dataBilancio: es.al,
          importo: r.cong, gestione: g, rifBilancio: b.chiave,
          descrizione: `Conguaglio consuntivo ${es.nome}${g === 'straordinaria' ? ' (straordinaria)' : ''}`, descrizioneBreve: `conguaglio ${es.nome}`,
        } }));
        ops.push({ archivio: 'bilanci', record: { ...(rec || {}), id: rec?.id || uid(), condominioId: c.id, chiave: b.chiave, anno: es.anno, nome: es.nome, dal: es.dal, al: es.al, gestione: g,
          chiuso: true, chiusoIl: oggi(), scadenzaConguaglio: v.scadenza, nota: rec?.nota || $('#b-nota').value } });
        await db.salvaInsieme(ops, `Chiusura esercizio ${es.nome} (${g})`);
      },
    });
  });
  $('#b-riapri')?.addEventListener('click', async () => {
    const cong = q.rate.filter((r) => r.rifBilancio === b.chiave);
    const okR = await conferma({ titolo: 'Riaprire l\'esercizio?', testo: `Vengono eliminati i ${cong.length} conguagli riportati. Gli incassi già registrati restano e vengono riabbinati automaticamente.`, ok: 'Riapri', pericolo: true });
    if (!okR) return;
    await db.salvaInsieme([...cong.map((r) => ({ archivio: 'rate', elimina: r.id })), { archivio: 'bilanci', record: { ...rec, chiuso: false } }], `Riapertura esercizio ${es.nome} (${g})`);
    toast('Esercizio riaperto'); ridisegna();
  });
}


// =============== RENDICONTO SINTETICO ===============
// Due parti: 1) totali di entrate, uscite e saldi; 2) una scheda per condòmino con riparto per voce e saldi.
export async function vistaRendiconto(c) {
  const q = await caricaQuote(c);
  const elenco = esercizi(c, q);
  const es = elenco.find((e) => e.anno === stato.bilancioAnno) || elenco[0];
  const g = stato.bilancioGestione || 'ordinaria';
  const b = calcola(c, q, es, g);
  const nomi = await nomiTitolari(q);
  const nomeFirma = await firma();
  const nv = (v) => q.V[v]?.nome || 'Spese senza voce';
  const ord = (o) => Object.entries(o).sort((a, z) => z[1] - a[1]);
  const sezEU = `
    <section class="card rend">
      <h3>1 · Entrate, uscite e saldi</h3>
      ${htmlEntrateUscite(b, es)}
      <table class="tab fin">
        <tr><th colspan="2">Situazione al ${dataIT(es.al)}</th></tr>
        <tr><td class="rientro">di cui cassa contanti</td><td class="num">${euroDaCent(b.finale.cassa)}</td></tr>
        <tr><td class="rientro">di cui conto corrente</td><td class="num">${euroDaCent(b.finale.conto)}</td></tr>
        <tr><td>Spese di competenza dell'esercizio (gestione ${g})</td><td class="num">${euroDaCent(b.totSpese)}</td></tr>
        <tr><td>Rate emesse</td><td class="num">${euroDaCent(b.totRate)}</td></tr>
        <tr><td>Crediti verso condòmini (quote scadute non versate)</td><td class="num">${euroDaCent(b.crediti)}</td></tr>
        <tr><td>Debiti verso fornitori</td><td class="num">${euroDaCent(b.debiti)}</td></tr>
        ${b.finale.anticipi ? `<tr><td>Anticipi da rimborsare all'amministratore</td><td class="num">${euroDaCent(b.finale.anticipi)}</td></tr>` : ''}
        <tr><td>Ritenute ancora da versare con F24</td><td class="num">${euroDaCent(b.ritenute - b.f24Versati)}</td></tr>
      </table>
    </section>`;

  const testoCondomino = (r) => `${c.denominazione}
Rendiconto ${es.nome} (gestione ${g}) – ${nomeUnita(r.x.unita)}${r.x.intestatario === 'inquilino' ? ' (inquilino)' : ''}

Spese a suo carico:
${ord(r.perVoce).map(([v, t]) => `- ${nv(v)}: ${euroDaCent(t)}`).join('\n') || '- nessuna'}
Totale quota: ${euroDaCent(r.cons)}

Rate emesse: ${euroDaCent(r.rate)}
Conguaglio: ${euroDaCent(r.cong)} (${r.cong > 0 ? 'da versare' : r.cong < 0 ? 'a credito' : 'nessuno'})

Saldo iniziale: ${euroDaCent(r.iniziale)}
Versato nell'esercizio: ${euroDaCent(r.versato)}
SALDO FINALE: ${euroDaCent(r.dopo)} ${r.dopo > 0 ? '(da versare)' : r.dopo < 0 ? '(a credito)' : '(in pari)'}

L'amministratore
${nomeFirma}`;

  const schede = b.righe.map((r, i) => `
    <section class="card rend scheda-cond">
      <div class="riga-titolo"><div><b>${esc(nomeUnita(r.x.unita))}${r.x.intestatario === 'inquilino' ? ' · inquilino' : ''}</b><br><small class="tenue">${esc((nomi[r.x.unita.id] || []).join(' · '))}</small></div>
        <span class="saldo-pill ${r.dopo > 0 ? 'debito' : r.dopo < 0 ? 'credito' : ''}">${euroDaCent(Math.abs(r.dopo))}<small>${r.dopo > 0 ? 'da versare' : r.dopo < 0 ? 'a credito' : 'in pari'}</small></span></div>
      <table class="tab fin">
        ${ord(r.perVoce).map(([v, t]) => `<tr><td>${esc(nv(v))}</td><td class="num">${euroDaCent(t)}</td></tr>`).join('')}
        <tr class="tot"><td>Totale quota a consuntivo</td><td class="num">${euroDaCent(r.cons)}</td></tr>
        <tr><td>Rate emesse</td><td class="num">${euroDaCent(r.rate)}</td></tr>
        <tr><td>Conguaglio</td><td class="num ${r.cong > 0 ? 'rosso-t' : r.cong < 0 ? 'verde-t' : ''}">${euroDaCent(r.cong)}</td></tr>
        <tr><td>Saldo iniziale</td><td class="num">${euroDaCent(r.iniziale)}</td></tr>
        <tr><td>Versato nell'esercizio</td><td class="num">${euroDaCent(r.versato)}</td></tr>
        <tr class="tot"><td>Saldo finale</td><td class="num ${r.dopo > 0 ? 'rosso-t' : r.dopo < 0 ? 'verde-t' : ''}">${euroDaCent(r.dopo)}</td></tr>
      </table>
      <details class="nascondi-stampa"><summary>Invia a ${esc(r.x.persone.map((p) => p.nome || p.ragioneSociale).join(', ') || 'condòmino')}</summary>
        ${bottoniInvio(r.x.persone, `${c.denominazione} – rendiconto ${es.nome}`, testoCondomino(r))}</details>
    </section>`).join('');

  $main.innerHTML = `<a class="indietro nascondi-stampa" href="#/bilancio">‹ Bilancio</a>
    <div class="filtri nascondi-stampa">
      <select id="r-es">${elenco.map((e) => `<option value="${e.anno}" ${e.anno === es.anno ? 'selected' : ''}>Esercizio ${e.nome}</option>`).join('')}</select>
      <select id="r-g"><option value="ordinaria" ${g === 'ordinaria' ? 'selected' : ''}>Gestione ordinaria</option><option value="straordinaria" ${g === 'straordinaria' ? 'selected' : ''}>Gestione straordinaria</option></select>
    </div>
    <div class="intestazione-rend">
      <h2>${esc(c.denominazione)}</h2>
      <p>Rendiconto sintetico · esercizio ${esc(es.nome)} (${dataIT(es.dal)} – ${dataIT(es.al)}) · gestione ${g}</p>
      <div class="azioni-riga nascondi-stampa"><button class="btn piccolo" id="r-stampa">📄 PDF</button><button class="btn piccolo" id="r-excel">📊 Excel</button></div>
    </div>
    ${sezEU}
    <h3 class="titolo-sez">2 · Riparto e saldi per condòmino</h3>
    <div class="card rend riepilogo-cond"><table class="tab"><thead><tr><th>Unità</th><th>Quota</th><th>Versato</th><th>Saldo finale</th></tr></thead><tbody>
      ${b.righe.map((r) => `<tr><td>${esc(nomeUnita(r.x.unita))}${r.x.intestatario === 'inquilino' ? ' · inq.' : ''}<br><small class="tenue">${esc((nomi[r.x.unita.id] || []).join(' · '))}</small></td>
        <td class="num">${euroDaCent(r.cons)}</td><td class="num">${euroDaCent(r.versato)}</td><td class="num ${r.dopo > 0 ? 'rosso-t' : r.dopo < 0 ? 'verde-t' : ''}"><b>${euroDaCent(r.dopo)}</b></td></tr>`).join('')}
      </tbody><tfoot><tr><td>Totale</td><td class="num">${euroDaCent(b.totCons)}</td><td class="num">${euroDaCent(b.righe.reduce((t, r) => t + r.versato, 0))}</td><td class="num">${euroDaCent(b.righe.reduce((t, r) => t + r.dopo, 0))}</td></tr></tfoot></table>
      <p class="tenue">Saldo finale = saldo iniziale + quota a consuntivo − versato (positivo = da versare, negativo = a credito).</p></div>
    ${schede}`;
  collegaCopia();
  $main.querySelector('#r-es').onchange = (e) => { stato.bilancioAnno = +e.target.value; ridisegna(); };
  $main.querySelector('#r-g').onchange = (e) => { stato.bilancioGestione = e.target.value; ridisegna(); };
  $main.querySelector('#r-stampa').onclick = () => window.print();
  $main.querySelector('#r-excel').onclick = () => {
    const E = (x) => (x == null ? null : x / 100);
    const ordE = (o) => Object.entries(o).filter(([, x]) => x).sort((p1, p2) => p2[1] - p1[1]);
    const vociTutte = [...new Set(b.righe.flatMap((r) => Object.keys(r.perVoce)))].sort((a, z) => nv(a).localeCompare(nv(z)));
    const testa = [[`${c.denominazione} – rendiconto sintetico ${es.nome} (${dataIT(es.dal)} – ${dataIT(es.al)}) – gestione ${g}`], []];
    scaricaExcel(`Rendiconto sintetico ${c.denominazione} ${es.nome} ${g}`, [
      { nome: 'Entrate uscite saldi', formati: { 1: 'euro', 2: 'perc' }, larghezze: [46, 16, 10], righe: [...testa,
        ['Saldo iniziale (cassa + conto)', E(b.iniziale.cassa + b.iniziale.conto)], [],
        ['Entrate per categoria', 'Importo', '%'], ...ordE(b.entrateCat).map(([k, x]) => [k, E(x), b.totEntrate ? x / b.totEntrate : null]), ['Totale entrate', E(b.totEntrate)], [],
        ['Uscite per categoria', 'Importo', '%'], ...ordE(b.usciteCat).map(([k, x]) => [k, E(x), b.totUscite ? x / b.totUscite : null]), ['Totale uscite', E(b.totUscite)], [],
        ['Saldo finale (cassa + conto)', E(b.finale.cassa + b.finale.conto)], ['di cui cassa', E(b.finale.cassa)], ['di cui conto', E(b.finale.conto)], [],
        ['Spese di competenza', E(b.totSpese)], ['Rate emesse', E(b.totRate)], ['Crediti verso condòmini', E(b.crediti)], ['Debiti verso fornitori', E(b.debiti)]] },
      { nome: 'Condòmini', formati: Object.fromEntries(Array.from({ length: vociTutte.length + 6 }, (_, i) => [i + 2, 'euro'])), larghezze: [26, 30, ...vociTutte.map(() => 16), 14, 14, 14, 14, 14, 14],
        righe: [...testa, ['Unità', 'Nominativi', ...vociTutte.map(nv), 'Totale quota', 'Rate emesse', 'Conguaglio', 'Saldo iniziale', 'Versato', 'Saldo finale'],
          ...b.righe.map((r) => [nomeUnita(r.x.unita) + (r.x.intestatario === 'inquilino' ? ' (inquilino)' : ''), (nomi[r.x.unita.id] || []).join(', '),
            ...vociTutte.map((x) => E(r.perVoce[x] || 0)), E(r.cons), E(r.rate), E(r.cong), E(r.iniziale), E(r.versato), E(r.dopo)])] },
    ]).then(() => toast('File Excel creato')).catch((e) => toast(e.message, 'ko'));
  };
}
