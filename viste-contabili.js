// Fase 2: tabelle millesimali, voci di bilancio, spese, pagamenti, cassa e conti, riparto, Registra al volo.

import * as db from './db.js';
import { esc, dataIT, oggi, euroDaCent, percIT, uid, giorniTra } from './util.js';
import {
  MILLE, millDaTesto, millIT, ripartisci, ritenutaDa, nettoDaPagare, statoSpesa, pesiTabella, sommaTabella,
  tabellaQuadra, ripartoSpesa, saldiConti, VOCI_STANDARD, abbinamenti,
} from './contabilita.js';
import { preparaFoto, leggiCodici, interpretaCodice, leggiTesto, estraiDaTesto } from './scanner.js';
import {
  stato, $main, toast, conferma, apriModulo, nomeUnita, ordinaUnita, righeDati, campoRicerca, collegaRicerca, ridisegna, scegliCondominio,
} from './ui.js';

// ---------- Dati ----------
export async function caricaContabilita(c) {
  const [unita, titolarita, tabelle, voci, spese, pagamenti, movimenti, fornitori, incassi, fondi, soggetti] = await Promise.all([
    db.tutti('unita', 'condominioId', c.id), db.tutti('titolarita'), db.tutti('tabelle', 'condominioId', c.id),
    db.tutti('voci', 'condominioId', c.id), db.tutti('spese', 'condominioId', c.id), db.tutti('pagamenti', 'condominioId', c.id),
    db.tutti('movimenti', 'condominioId', c.id), db.tutti('fornitori'), db.tutti('incassi', 'condominioId', c.id),
    db.tutti('fondi', 'condominioId', c.id), db.tutti('soggetti'),
  ]);
  unita.sort(ordinaUnita);
  const mappa = (a) => Object.fromEntries(a.map((x) => [x.id, x]));
  const pagPerSpesa = {};
  for (const p of pagamenti) (pagPerSpesa[p.spesaId] ||= []).push(p);
  const statoDi = (s) => statoSpesa(s, pagPerSpesa[s.id] || []);
  return {
    unita, titolarita, tabelle, voci, spese, pagamenti, movimenti, fornitori, incassi, fondi, pagPerSpesa, statoDi,
    U: mappa(unita), T: mappa(tabelle), V: mappa(voci), F: mappa(fornitori), S: mappa(soggetti),
  };
}

// Nomi di chi ha versato una quota: proprietari (o inquilini, se la quota è dell'inquilino) attivi alla data dell'incasso.
// Se alla data non risulta nessuno, si usano i titolari attuali.
const RUOLI_PROPRIETA = ['proprietario', 'nudo proprietario', 'usufruttuario'];
export function nomiVersante(d, i, S = d.S || {}) {
  const ruoli = i.intestatario === 'inquilino' ? ['inquilino'] : RUOLI_PROPRIETA;
  const attiva = (t, data) => (!t.dal || t.dal <= data) && (!t.al || t.al >= data);
  const tit = d.titolarita.filter((t) => t.unitaId === i.unitaId && ruoli.includes(t.ruolo));
  let scelti = tit.filter((t) => attiva(t, i.data));
  if (!scelti.length) scelti = tit.filter((t) => attiva(t, oggi()));
  const nomi = scelti.map((t) => S[t.soggettoId]).filter(Boolean).map((x) => (x.tipo === 'giuridica' ? x.ragioneSociale : `${x.cognome} ${x.nome}`.trim()));
  return [...new Set(nomi)].join(', ') + (nomi.length && i.intestatario === 'inquilino' ? ' (inquilino)' : '');
}

const NOMI_STATO = { 'da pagare': 'Da pagare', parziale: 'Parzialmente pagata', pagata: 'Pagata', annullata: 'Annullata' };
const COLORE_STATO = { 'da pagare': 'gialla', parziale: 'gialla', pagata: 'verde', annullata: 'grigia' };
const METODI = [['conto', 'Conto condominiale'], ['anticipo', 'Anticipo dell\'amministratore'], ['cassa', 'Cassa contanti']];
const NOME_METODO = Object.fromEntries(METODI);
const MEZZI = ['pagoPA / bollettino in posta', 'Bonifico', 'Addebito diretto (SDD)', 'Carta', 'Contanti', 'Assegno', 'Altro'];
const etichettaStato = (st) => `<span class="etichetta ${COLORE_STATO[st]}">${NOMI_STATO[st]}</span>`;
const nomeFornitore = (f) => f?.ragioneSociale || '—';

// =============== TABELLE MILLESIMALI ===============

export async function vistaTabelle(c) {
  const d = await caricaContabilita(c);
  const prova = c.codiceFiscale === '97123456788' && !d.tabelle.length;
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <p class="tenue">Ogni tabella millesimale deve sommare 1000,000. Le tabelle "in parti uguali" dividono la spesa per numero di unità.</p>
    ${prova ? '<button class="btn primario pieno" id="b-prova2">Carica tabelle, voci e spese di prova</button>' : ''}
    <div class="lista">${d.tabelle.sort((a, b) => a.nome.localeCompare(b.nome)).map((t) => {
      const n = pesiTabella(t).length;
      const ok = tabellaQuadra(t);
      return `<button class="voce" data-id="${t.id}"><b>${esc(t.nome)}</b>
        <small>${t.criterio === 'uguali' ? 'Parti uguali' : 'Millesimi'} · ${n} unità${t.criterio === 'millesimi' ? ' · totale ' + millIT(sommaTabella(t)) : ''}</small>
        <span class="etichetta ${ok ? 'verde' : 'gialla'}">${ok ? 'quadra' : 'non quadra'}</span></button>`;
    }).join('') || '<p class="tenue">Nessuna tabella. Crea per prima la tabella "Proprietà generale".</p>'}</div>
    <button class="fab" id="b-nuova" aria-label="Nuova tabella">+</button>`;
  document.getElementById('b-nuova').onclick = () => modificaTabella(c, d, {});
  document.getElementById('b-prova2')?.addEventListener('click', async () => {
    const { caricaProvaFase2 } = await import('./seed.js');
    await caricaProvaFase2(c); toast('Dati di prova caricati'); ridisegna();
  });
  $main.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => modificaTabella(c, d, d.T[b.dataset.id])));
}

// Nomi dei titolari attivi di ogni unità, per riconoscerle meglio (es. "Rossi Mario · Ricci Marco (inquilino)").
export async function nomiTitolari(d) {
  const soggetti = Object.fromEntries((await db.tutti('soggetti')).map((s) => [s.id, s]));
  const o = oggi();
  const out = {};
  const ordine = ['proprietario', 'nudo proprietario', 'usufruttuario', 'inquilino'];
  for (const t of [...d.titolarita].sort((a, b) => ordine.indexOf(a.ruolo) - ordine.indexOf(b.ruolo))) {
    if (!d.U[t.unitaId] || (t.dal && t.dal > o) || (t.al && t.al < o)) continue;
    const s = soggetti[t.soggettoId];
    if (!s) continue;
    const nome = s.tipo === 'giuridica' ? s.ragioneSociale : `${s.cognome} ${s.nome}`;
    (out[t.unitaId] ||= []).push(t.ruolo === 'proprietario' ? nome : `${nome} (${t.ruolo})`);
  }
  return out;
}

async function modificaTabella(c, d, t) {
  const nomi = await nomiTitolari(d);
  const crit = t.criterio || 'millesimi';
  const quote = Object.fromEntries((t.quote || []).map((q) => [q.unitaId, q.mill]));
  const s = document.createElement('div');
  s.className = 'foglio';
  s.innerHTML = `<header class="testa-foglio"><button class="btn-testo" data-a="annulla">Annulla</button>
    <h2>${t.id ? 'Modifica tabella' : 'Nuova tabella'}</h2><button class="btn-testo forte" data-a="salva">Salva</button></header>
    <form class="corpo-foglio" novalidate>
      <label class="campo" data-campo="nome"><span>Nome *</span><input name="nome" value="${esc(t.nome || '')}" placeholder="Es. Proprietà generale, Scala A, Ascensore"><em class="errore" hidden></em></label>
      <label class="campo"><span>Criterio</span><select name="criterio">
        <option value="millesimi" ${crit === 'millesimi' ? 'selected' : ''}>Millesimi</option>
        <option value="uguali" ${crit === 'uguali' ? 'selected' : ''}>Parti uguali tra le unità scelte</option></select></label>
      <p class="tenue" id="spieg"></p>
      <div class="griglia-mill">${d.unita.map((u) => `<label class="riga-mill">
        <span>${esc(nomeUnita(u))}<small>${esc((nomi[u.id] || ['nessun titolare']).join(' · '))}</small>${u.descrizione ? `<small>${esc(u.descrizione)}</small>` : ''}</span>
        <input class="mill" data-u="${u.id}" inputmode="decimal" placeholder="esclusa" value="${quote[u.id] ? millIT(quote[u.id]) : ''}">
        <input class="ugu" type="checkbox" data-u="${u.id}" ${quote[u.id] ? 'checked' : ''}></label>`).join('')}</div>
      <div class="totale-mill" id="tot"></div>
      <label class="campo"><span>Note</span><textarea name="note" rows="2">${esc(t.note || '')}</textarea></label>
      ${t.id ? '<button type="button" class="btn rosso pieno" data-a="elimina">Elimina tabella</button>' : ''}
      <div class="spazio"></div></form>`;
  const f = s.querySelector('form');
  const aggiorna = () => {
    const uguali = f.criterio.value === 'uguali';
    s.querySelectorAll('.mill').forEach((i) => (i.hidden = uguali));
    s.querySelectorAll('.ugu').forEach((i) => (i.hidden = !uguali));
    f.querySelector('#spieg').textContent = uguali ? 'Spunta le unità che partecipano: la spesa si divide in parti uguali.' : 'Lascia vuote le unità escluse da questa tabella.';
    const $t = f.querySelector('#tot');
    if (uguali) { $t.className = 'totale-mill ok'; $t.textContent = `${s.querySelectorAll('.ugu:checked').length} unità partecipanti`; return; }
    let tot = 0, errati = 0;
    s.querySelectorAll('.mill').forEach((i) => {
      const v = millDaTesto(i.value);
      i.classList.toggle('ko', Number.isNaN(v));
      if (Number.isNaN(v)) errati++; else tot += v || 0;
    });
    const diff = MILLE - tot;
    $t.className = 'totale-mill ' + (diff === 0 && !errati ? 'ok' : 'ko');
    $t.innerHTML = `Totale <b>${millIT(tot)}</b> · ${diff === 0 ? 'quadra ✓' : diff > 0 ? `mancano ${millIT(diff)}` : `eccedono ${millIT(-diff)}`}${errati ? ` · ${errati} valori non validi` : ''}`;
  };
  f.addEventListener('input', aggiorna); f.addEventListener('change', aggiorna); aggiorna();
  const chiudi = () => { s.remove(); document.body.classList.remove('bloccato'); };
  s.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'annulla') chiudi();
    if (a === 'elimina') {
      const usata = d.voci.some((v) => v.tabellaId === t.id) || d.spese.some((x) => x.tabellaId === t.id);
      if (usata) { toast('Non si può eliminare: la tabella è usata da voci o spese', 'ko'); return; }
      if (!(await conferma({ titolo: 'Eliminare la tabella?', testo: t.nome, ok: 'Elimina', pericolo: true }))) return;
      await db.elimina('tabelle', t.id); chiudi(); toast('Tabella eliminata'); ridisegna();
    }
    if (a === 'salva') {
      const nome = f.nome.value.trim();
      const box = f.querySelector('[data-campo="nome"]');
      box.classList.toggle('ko', !nome); box.querySelector('.errore').hidden = !!nome; box.querySelector('.errore').textContent = 'Campo obbligatorio';
      if (!nome) return;
      const uguali = f.criterio.value === 'uguali';
      const q = [];
      for (const u of d.unita) {
        if (uguali) { if (s.querySelector(`.ugu[data-u="${u.id}"]`).checked) q.push({ unitaId: u.id, mill: 1 }); continue; }
        const v = millDaTesto(s.querySelector(`.mill[data-u="${u.id}"]`).value);
        if (Number.isNaN(v)) { toast('Ci sono millesimi non validi (es. 125,500)', 'ko'); return; }
        if (v) q.push({ unitaId: u.id, mill: v });
      }
      if (!q.length) { toast('Inserisci almeno un\'unità', 'ko'); return; }
      const tot = q.reduce((x, y) => x + y.mill, 0);
      if (!uguali && tot !== MILLE) {
        const ok = await conferma({ titolo: 'La tabella non quadra', testo: `Il totale è ${millIT(tot)} invece di 1000,000. Puoi salvarla e completarla dopo: verrà segnalata negli avvisi.`, ok: 'Salva comunque' });
        if (!ok) return;
      }
      await db.salva('tabelle', { ...t, condominioId: c.id, nome, criterio: uguali ? 'uguali' : 'millesimi', quote: q, note: f.note.value.trim() });
      chiudi(); toast('Tabella salvata'); ridisegna();
    }
  });
  document.body.appendChild(s); document.body.classList.add('bloccato');
}

// =============== VOCI DI BILANCIO ===============

function schemaVoce(d) {
  return [
    { k: 'nome', l: 'Nome della voce', t: 'text', obbl: true },
    { k: 'tipo', l: 'Gestione', t: 'select', opzioni: [['ordinaria', 'Ordinaria'], ['straordinaria', 'Straordinaria']], pred: 'ordinaria' },
    { k: 'tabellaId', l: 'Tabella di riparto', t: 'select', vuota: true, obbl: true, opzioni: d.tabelle.map((t) => [t.id, t.nome]) },
    { k: 'percInquilino', l: 'Quota a carico dell\'inquilino (%)', t: 'perc', aiuto: 'Lascia vuoto: tutto a carico del proprietario. Vale solo per le unità con inquilino.' },
    { k: 'attiva', l: 'Voce in uso', t: 'check', pred: true },
  ];
}

export async function creaVociStandard(c, tabelle) {
  const perNome = Object.fromEntries(tabelle.map((t) => [t.nome.toLowerCase(), t.id]));
  const generale = tabelle.find((t) => /propriet/i.test(t.nome))?.id || tabelle[0]?.id || '';
  const ops = VOCI_STANDARD.map(([nome, tipo, tab]) => ({
    archivio: 'voci', record: { condominioId: c.id, nome, tipo, tabellaId: perNome[tab.toLowerCase()] || generale, percInquilino: null, attiva: true },
  }));
  await db.salvaInsieme(ops, 'Voci standard');
}

export async function vistaVoci(c) {
  const d = await caricaContabilita(c);
  const gruppi = ['ordinaria', 'straordinaria'];
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    ${!d.voci.length ? `<div class="card"><p>Nessuna voce. Parti dall'elenco standard e poi modificalo.</p>
      ${d.tabelle.length ? '<button class="btn primario pieno" id="b-std">Crea voci standard</button>' : '<p class="tenue">Prima crea almeno una tabella millesimale.</p><a class="btn pieno" href="#/tabelle">Vai alle tabelle</a>'}</div>` : ''}
    ${gruppi.map((g) => {
      const vv = d.voci.filter((v) => v.tipo === g).sort((a, b) => a.nome.localeCompare(b.nome));
      return vv.length ? `<h3 class="titolo-sez">Gestione ${g}</h3><div class="lista">${vv.map((v) => `<button class="voce ${v.attiva === false ? 'spenta' : ''}" data-id="${v.id}">
        <b>${esc(v.nome)}</b><small>Tabella: ${esc(d.T[v.tabellaId]?.nome || '— da impostare —')}${v.percInquilino ? ' · inquilino ' + percIT(v.percInquilino) : ''}</small>
        ${d.T[v.tabellaId] ? '' : '<span class="etichetta gialla">senza tabella</span>'}</button>`).join('')}</div>` : '';
    }).join('')}
    <button class="fab" id="b-nuova" aria-label="Nuova voce">+</button>`;
  document.getElementById('b-std')?.addEventListener('click', async () => { await creaVociStandard(c, d.tabelle); toast('Voci create'); ridisegna(); });
  document.getElementById('b-nuova').onclick = () => modificaVoce(c, d, {});
  $main.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => modificaVoce(c, d, d.V[b.dataset.id])));
}

function modificaVoce(c, d, v) {
  apriModulo({
    titolo: v.id ? 'Modifica voce' : 'Nuova voce', schema: schemaVoce(d), record: v,
    onSalva: (x) => db.salva('voci', { ...x, condominioId: c.id }),
    onElimina: v.id ? async () => {
      if (d.spese.some((s) => s.voceId === v.id)) throw new Error('Ci sono spese su questa voce: disattivala invece di eliminarla.');
      if (!(await conferma({ titolo: 'Eliminare la voce?', testo: v.nome, ok: 'Elimina', pericolo: true }))) return false;
      await db.elimina('voci', v.id); return true;
    } : null,
  });
}

// =============== SPESE ===============

// Se la data cade in un esercizio già chiuso, chiede conferma prima di salvare. Restituisce true per procedere.
export async function avvisoEsercizioChiuso(c, data, gestione = 'ordinaria') {
  if (!data) return true;
  const chiusi = (await db.tutti('bilanci', 'condominioId', c.id)).filter((b) => b.chiuso && b.gestione === gestione && data >= b.dal && data <= b.al);
  if (!chiusi.length) return true;
  return conferma({
    titolo: 'Esercizio già chiuso',
    testo: `La data ${dataIT(data)} cade nell'esercizio ${chiusi[0].nome}, già chiuso con il conguaglio. La modifica cambia il consuntivo ma non il conguaglio già riportato: dovrai riaprire e richiudere l'esercizio. Salvare comunque?`,
    ok: 'Salva comunque',
  });
}

// Tabella proposta per una spesa: quella della voce; se la voce non ne ha, la tabella generale (o l'unica registrata).
export function tabellaPredefinita(d, voceId) {
  const daVoce = d.V[voceId]?.tabellaId;
  if (daVoce && d.T[daVoce]) return daVoce;
  return (d.tabelle.find((t) => /propriet|general/i.test(t.nome)) || d.tabelle[0])?.id || '';
}
// Quando cambia la voce, aggiorna la tabella proposta (se non l'hai scelta tu a mano).
function collegaTabellaAVoce(d) {
  let toccata = false;
  return (form, e) => {
    if (e.target.name === 'tabellaId') toccata = true;
    if (e.target.name === 'voceId' && !toccata) {
      const sel = form.querySelector('[name="tabellaId"]');
      if (sel) sel.value = tabellaPredefinita(d, e.target.value);
    }
  };
}

function schemaSpesa(d, s = {}) {
  const forn = [...d.fornitori].sort((a, b) => a.ragioneSociale.localeCompare(b.ragioneSociale));
  const voci = d.voci.filter((v) => v.attiva !== false || v.id === s.voceId).sort((a, b) => a.nome.localeCompare(b.nome));
  return [
    { k: 'data', l: 'Data del documento', t: 'date', obbl: true, pred: oggi() },
    { k: 'dataBilancio', l: 'Data di bilancio (facoltativa)', t: 'date', aiuto: 'Solo se la spesa va in un esercizio diverso da quello della data del documento.' },
    { k: 'fornitoreId', l: 'Fornitore', t: 'select', vuota: true, opzioni: forn.map((f) => [f.id, f.ragioneSociale]) },
    { k: 'descrizione', l: 'Descrizione', t: 'text', obbl: true, aiuto: 'Es. Bolletta luce nov. 2026' },
    { k: 'voceId', l: 'Voce di bilancio', t: 'select', vuota: true, obbl: true, opzioni: voci.map((v) => [v.id, `${v.nome}${v.tipo === 'straordinaria' ? ' (straord.)' : ''}`]) },
    { k: 'tabellaId', l: 'Tabella di riparto', t: 'select', opzioni: d.tabelle.map((t) => [t.id, t.nome]), pred: tabellaPredefinita(d, s.voceId),
      aiuto: 'Proposta quella della voce di bilancio (o la tabella generale): puoi cambiarla per questa spesa.' },
    { k: 'fondoId', l: 'Fondo speciale (art. 1135) da cui si paga', t: 'select', vuota: true, opzioni: (d.fondi || []).map((f) => [f.id, f.nome]),
      se: (v) => d.V[v.voceId]?.tipo === 'straordinaria' && (d.fondi || []).length > 0 },
    { sezione: 'Importi' },
    { k: 'imponibile', l: 'Imponibile (€)', t: 'euro', aiuto: 'Obbligatorio se il fornitore è soggetto a ritenuta: la ritenuta si calcola su questo importo.' },
    { k: 'iva', l: 'IVA (€)', t: 'euro' },
    { k: 'totale', l: 'Totale documento (€)', t: 'euro', aiuto: 'Se lo lasci vuoto: imponibile + IVA.' },
    { sezione: 'Pagamento' },
    { k: 'scadenza', l: 'Scadenza', t: 'date' },
    { k: 'numeroDocumento', l: 'Numero fattura / bolletta', t: 'text' },
    { k: 'codiceAvviso', l: 'Codice avviso pagoPA', t: 'text', inputmode: 'numeric', max: 18 },
    { k: 'note', l: 'Note', t: 'textarea' },
  ];
}

// Completa i calcoli di una spesa: totale, ritenuta, gestione. Restituisce eventuali errori per campo.
function completaSpesa(x, d) {
  const errori = {};
  if (x.totale == null && x.imponibile != null) x.totale = x.imponibile + (x.iva || 0);
  if (x.totale == null) errori.totale = 'Inserisci il totale (o l\'imponibile)';
  else if (x.totale <= 0) errori.totale = 'Deve essere maggiore di zero';
  if (x.imponibile != null && x.totale != null && x.imponibile + (x.iva || 0) !== x.totale) {
    errori.totale = `Non torna: imponibile + IVA = ${euroDaCent(x.imponibile + (x.iva || 0))}`;
  }
  const f = d.F[x.fornitoreId];
  if (f?.soggettoRitenuta) {
    if (x.imponibile == null) errori.imponibile = `${f.ragioneSociale} è soggetto a ritenuta (${percIT(f.aliquotaRitenuta)}): serve l'imponibile`;
    x.aliquotaRitenuta = f.aliquotaRitenuta;
    x.ritenuta = ritenutaDa(x.imponibile || 0, f.aliquotaRitenuta);
  } else { x.aliquotaRitenuta = null; x.ritenuta = 0; }
  x.gestione = d.V[x.voceId]?.tipo || 'ordinaria';
  if (x.codiceAvviso && !/^\d{18}$/.test(x.codiceAvviso)) errori.codiceAvviso = 'Il codice avviso ha 18 cifre';
  return errori;
}

export async function modificaSpesa(c, d, s = {}, dopo) {
  if (!d.voci.length) { toast('Prima crea le voci di bilancio (Altro → Voci)', 'ko'); return; }
  const pagato = s.id ? d.statoDi(s).pagato : 0;
  // Per una spesa nuova si sceglie subito se è da pagare o già pagata (con i dati del pagamento).
  let schema = schemaSpesa(d, s);
  if (!s.id) {
    const i = schema.findIndex((x) => x.sezione === 'Pagamento');
    const gp = (v) => v.statoPag === 'pagata';
    schema = [
      ...schema.slice(0, i + 1),
      { k: 'statoPag', l: 'Stato', t: 'select', opzioni: [['da pagare', 'Da pagare'], ['pagata', 'Già pagata']], pred: 'da pagare' },
      { k: 'pag_data', l: 'Data del pagamento', t: 'date', obbl: true, pred: oggi(), se: gp },
      { k: 'pag_metodo', l: 'Con quali soldi', t: 'select', opzioni: METODI, pred: 'conto', se: gp },
      { k: 'pag_mezzo', l: 'Come', t: 'select', opzioni: MEZZI, pred: MEZZI[1], se: gp },
      ...schema.slice(i + 1).map((x) => (x.k === 'scadenza' ? { ...x, se: (v) => !gp(v) } : x)),
    ];
  }
  apriModulo({
    titolo: s.id ? 'Modifica spesa' : 'Nuova spesa', schema, record: { ...s, tabellaId: s.tabellaId || tabellaPredefinita(d, s.voceId) },
    alCambio: collegaTabellaAVoce(d),
    controlli: async (x) => {
      const e = completaSpesa(x, d);
      if (s.id && !e.totale && nettoDaPagare(x) < pagato) e.totale = `Già pagati ${euroDaCent(pagato)}: il netto non può essere inferiore`;
      if (!Object.keys(e).length && !(await avvisoEsercizioChiuso(c, x.dataBilancio || x.data, x.gestione))) return { data: 'Esercizio chiuso: salvataggio annullato' };
      if (!Object.keys(e).length && x.statoPag === 'pagata' && x.pag_metodo === 'cassa') return avvisoCassa(d, nettoDaPagare(x), 'pag_metodo');
      return e;
    },
    onSalva: async (x) => {
      const pag = {};
      for (const k of Object.keys(x)) if (k.startsWith('pag_')) { pag[k.slice(4)] = x[k]; delete x[k]; }
      const giaPagata = x.statoPag === 'pagata';
      delete x.statoPag;
      completaSpesa(x, d); x.condominioId = c.id;
      let r;
      if (giaPagata) {
        const id = uid();
        [r] = await db.salvaInsieme([
          { archivio: 'spese', record: { ...x, id } },
          { archivio: 'pagamenti', record: { ...pag, importo: nettoDaPagare(x), condominioId: c.id, spesaId: id, note: '' } },
        ]);
      } else r = await db.salva('spese', x);
      if (dopo) setTimeout(() => dopo(r), 50); else if (!s.id) location.hash = `#/spesa/${r.id}`;
    },
  });
}

export async function vistaSpese(c) {
  const d = await caricaContabilita(c);
  const f = (stato.filtriSpese ||= { stato: 'aperte', voce: '', fornitore: '', da: '', a: '' });
  const righe = d.spese.map((s) => ({ s, st: d.statoDi(s) })).sort((a, b) => (b.s.data || '').localeCompare(a.s.data || ''));
  $main.innerHTML = `
    <div class="filtri">
      <select id="f-stato">${[['aperte', 'Da pagare e parziali'], ['tutte', 'Tutte'], ['da pagare', 'Da pagare'], ['parziale', 'Parzialmente pagate'], ['pagata', 'Pagate'], ['annullata', 'Annullate']]
        .map(([v, l]) => `<option value="${v}" ${f.stato === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="f-voce"><option value="">Tutte le voci</option>${d.voci.map((v) => `<option value="${v.id}" ${f.voce === v.id ? 'selected' : ''}>${esc(v.nome)}</option>`).join('')}</select>
      <select id="f-forn"><option value="">Tutti i fornitori</option>${d.fornitori.map((x) => `<option value="${x.id}" ${f.fornitore === x.id ? 'selected' : ''}>${esc(x.ragioneSociale)}</option>`).join('')}</select>
      <div class="due"><label>Dal<input type="date" id="f-da" value="${f.da}"></label><label>Al<input type="date" id="f-a" value="${f.a}"></label></div>
    </div>
    ${campoRicerca('spese', 'Cerca descrizione, numero, importo…')}
    <div class="totale-lista" id="tot"></div>
    <div class="lista" id="l-spese">${righe.map(({ s, st }) => {
      const scaduta = s.scadenza && s.scadenza < oggi() && ['da pagare', 'parziale'].includes(st.stato);
      return `<a class="voce" href="#/spesa/${s.id}" data-stato="${st.stato}" data-voce="${s.voceId}" data-forn="${s.fornitoreId || ''}" data-data="${s.data}"
        data-tot="${s.totale}" data-res="${st.residuo}" data-testo="${esc([s.descrizione, s.numeroDocumento, nomeFornitore(d.F[s.fornitoreId]), euroDaCent(s.totale)].join(' ').toLowerCase())}">
        <b>${esc(s.descrizione)}</b><span class="importo">${euroDaCent(s.totale)}</span>
        <small>${dataIT(s.data)} · ${esc(nomeFornitore(d.F[s.fornitoreId]))} · ${esc(d.V[s.voceId]?.nome || '')}</small>
        <small>${etichettaStato(st.stato)} ${st.stato === 'parziale' ? 'residuo ' + euroDaCent(st.residuo) : ''}
        ${s.scadenza && st.stato !== 'pagata' && st.stato !== 'annullata' ? `<span class="${scaduta ? 'rosso-t' : ''}">scad. ${dataIT(s.scadenza)}</span>` : ''}</small></a>`;
    }).join('') || '<p class="tenue">Nessuna spesa registrata.</p>'}</div>
    <button class="fab" id="b-nuova" aria-label="Nuova spesa">+</button>`;
  const filtra = () => {
    Object.assign(f, { stato: $('#f-stato').value, voce: $('#f-voce').value, fornitore: $('#f-forn').value, da: $('#f-da').value, a: $('#f-a').value });
    const q = (stato.ricerca.spese || '').toLowerCase().trim();
    let n = 0, tot = 0, res = 0;
    $main.querySelectorAll('#l-spese .voce').forEach((v) => {
      const ds = v.dataset;
      const okStato = f.stato === 'tutte' || (f.stato === 'aperte' ? ['da pagare', 'parziale'].includes(ds.stato) : ds.stato === f.stato);
      const ok = okStato && (!f.voce || ds.voce === f.voce) && (!f.fornitore || ds.forn === f.fornitore)
        && (!f.da || ds.data >= f.da) && (!f.a || ds.data <= f.a) && (!q || ds.testo.includes(q));
      v.hidden = !ok;
      if (ok && ds.stato !== 'annullata') { n++; tot += +ds.tot; res += +ds.res; }
    });
    $('#tot').innerHTML = `${n} spese · totale <b>${euroDaCent(tot)}</b> · da pagare <b>${euroDaCent(res)}</b>`;
  };
  const $ = (sel) => $main.querySelector(sel);
  $main.querySelectorAll('.filtri select, .filtri input').forEach((el) => (el.onchange = filtra));
  collegaRicerca($main, 'spese', filtra);
  $('#b-nuova').onclick = () => modificaSpesa(c, d, {});
}

function tabellaDiSpesa(s, d) { return d.T[s.tabellaId] || d.T[d.V[s.voceId]?.tabellaId]; }

export async function vistaSpesa(c, id) {
  const d = await caricaContabilita(c);
  const s = d.spese.find((x) => x.id === id);
  if (!s) { $main.innerHTML = '<a class="indietro" href="#/spese">‹ Spese</a><div class="card">Spesa non trovata.</div>'; return; }
  const st = d.statoDi(s);
  const pag = (d.pagPerSpesa[s.id] || []).sort((a, b) => (a.data || '').localeCompare(b.data || '') || (a.creatoIl || '').localeCompare(b.creatoIl || ''));
  const tab = tabellaDiSpesa(s, d);
  const voce = d.V[s.voceId];
  const rip = tab ? ripartoSpesa(s, tab, d.unita, d.titolarita, voce) : null;
  const allegati = await Promise.all([s.allegatoId, ...pag.map((p) => p.allegatoId)].filter(Boolean).map((a) => db.leggi('allegati', a)));
  $main.innerHTML = `<a class="indietro" href="#/spese">‹ Spese</a>
    <div class="card"><div class="riga-titolo"><h2>${esc(s.descrizione)}</h2>${etichettaStato(st.stato)}</div>
      ${righeDati([['Data', dataIT(s.data)], ['Fornitore', nomeFornitore(d.F[s.fornitoreId])], ['Voce', voce?.nome], ['Gestione', s.gestione],
        ['Tabella', tab?.nome || '— nessuna —'], ['Numero', s.numeroDocumento], ['Codice avviso', s.codiceAvviso], ['Scadenza', dataIT(s.scadenza)],
        ['Imponibile', s.imponibile != null ? euroDaCent(s.imponibile) : ''], ['IVA', s.iva != null ? euroDaCent(s.iva) : ''],
        ['Totale documento', euroDaCent(s.totale)], ['Ritenuta', s.ritenuta ? `${euroDaCent(s.ritenuta)} (${percIT(s.aliquotaRitenuta)}, da versare con F24)` : ''],
        ['Netto al fornitore', euroDaCent(st.netto)], ['Pagato', euroDaCent(st.pagato)], ['Residuo', euroDaCent(st.residuo)],
        ['Annullata', s.annullata ? `sì – ${s.motivoAnnullamento || ''}` : ''], ['Note', s.note]])}
      ${allegati.filter(Boolean).map((a) => `<img class="miniatura" src="${a.dataUrl}" alt="Foto">`).join('')}
      ${!s.annullata && st.residuo > 0 ? '<button class="btn primario pieno" id="b-paga">Registra pagamento</button>' : ''}
      ${!s.annullata ? '<button class="btn pieno" id="b-mod">Modifica</button>' : ''}
      ${!s.annullata && st.pagato === 0 ? '<button class="btn pieno rosso-t" id="b-annulla">Annulla spesa</button>' : ''}
    </div>
    <h3 class="titolo-sez">Pagamenti</h3>
    <div class="lista">${pag.map((p) => `<button class="voce apribile ${p.stornatoDa || p.stornoDi ? 'spenta' : ''}" data-pag="${p.id}">
      <b>${dataIT(p.data)} · ${euroDaCent(p.importo)}</b>
      <small>${esc(NOME_METODO[p.metodo] || p.metodo)}${p.mezzo ? ' · ' + esc(p.mezzo) : ''}${p.note ? ' · ' + esc(p.note) : ''}</small>
      ${p.stornoDi ? '<small>Storno di un pagamento</small>' : ''}${p.stornatoDa ? '<small>Stornato</small>' : ''}<span class="freccia">›</span></button>`).join('') || '<p class="tenue">Nessun pagamento.</p>'}</div>
    ${pag.length ? '<p class="tenue">Tocca un pagamento per cambiarne il modo o stornarlo.</p>' : ''}
    <h3 class="titolo-sez">Riparto per unità</h3>
    ${rip ? tabellaRiparto(rip, tab, voce) : '<div class="card avviso giallo">Manca la tabella di riparto: imposta la tabella sulla voce o sulla spesa.</div>'}`;
  document.getElementById('b-paga')?.addEventListener('click', () => registraPagamento(c, d, s, {}));
  document.getElementById('b-mod')?.addEventListener('click', () => modificaSpesa(c, d, s));
  document.getElementById('b-annulla')?.addEventListener('click', async () => {
    const ok = await conferma({ titolo: 'Annullare la spesa?', testo: 'La spesa resta nel registro ma non entra più nei totali e nei riparti.',
      htmlExtra: '<label class="campo"><span>Motivo</span><input id="motivo-ann"></label>', ok: 'Annulla spesa', pericolo: true });
    if (!ok) return;
    const motivo = conferma.valori?.['motivo-ann'] || '';
    await db.salva('spese', { ...s, annullata: true, motivoAnnullamento: motivo }, 'Annullamento');
    toast('Spesa annullata'); ridisegna();
  });
  $main.querySelectorAll('[data-pag]').forEach((b) => (b.onclick = () => schedaMovimento(c, d, { tipo: 'pagamento', r: pag.find((p) => p.id === b.dataset.pag), spesa: s })));
  $main.querySelectorAll('.miniatura').forEach((im) => (im.onclick = () => im.classList.toggle('grande')));
}

export function tabellaRiparto(rip, tab, voce) {
  const conInq = rip.righe.some((r) => r.quotaInq);
  const uguali = tab.criterio === 'uguali';
  return `<div class="card tabella-scorre"><table class="tab"><thead><tr><th>Unità</th><th>${uguali ? 'Parti' : 'Millesimi'}</th><th>Quota</th>
    ${conInq ? '<th>Propr.</th><th>Inquil.</th>' : ''}</tr></thead><tbody>
    ${rip.righe.map((r) => `<tr><td>${esc(nomeUnita(r.unita))}</td><td class="num">${uguali ? '1' : millIT(r.peso)}</td><td class="num">${euroDaCent(r.quota)}</td>
      ${conInq ? `<td class="num">${euroDaCent(r.quotaProp)}</td><td class="num">${euroDaCent(r.quotaInq)}</td>` : ''}</tr>`).join('')}
    </tbody><tfoot><tr><td>Totale</td><td class="num">${uguali ? rip.righe.length : millIT(rip.righe.reduce((s, r) => s + r.peso, 0))}</td>
    <td class="num">${euroDaCent(rip.righe.reduce((s, r) => s + r.quota, 0))}</td>${conInq ? '<td></td><td></td>' : ''}</tr></tfoot></table>
    <p class="quadratura ${rip.residuo === 0 ? 'ok' : 'ko'}">Spesa ${euroDaCent(rip.totale)} · ripartito ${euroDaCent(rip.totale - rip.residuo)} · differenza residua <b>${euroDaCent(rip.residuo)}</b></p>
    ${!tabellaQuadra(tab) ? '<p class="rosso-t">Attenzione: la tabella non somma 1000,000. Il riparto è comunque proporzionale ai millesimi inseriti.</p>' : ''}
    ${voce?.percInquilino ? `<p class="tenue">A carico dell'inquilino: ${percIT(voce.percInquilino)} (solo unità con inquilino alla data della spesa).</p>` : ''}</div>`;
}

// ---------- Pagamenti ----------

function schemaPagamento(residuo) {
  return [
    { k: 'data', l: 'Data del pagamento', t: 'date', obbl: true, pred: oggi() },
    { k: 'importo', l: 'Importo pagato (€)', t: 'euro', obbl: true, positivo: true, pred: residuo, aiuto: `Residuo da pagare: ${euroDaCent(residuo)}` },
    { k: 'metodo', l: 'Con quali soldi', t: 'select', opzioni: METODI, pred: 'conto' },
    { k: 'mezzo', l: 'Come', t: 'select', opzioni: MEZZI, pred: MEZZI[0] },
    { k: 'note', l: 'Note', t: 'text' },
  ];
}

export function registraPagamento(c, d, s, { importo, allegatoDataUrl, dopo } = {}) {
  const st = d.statoDi(s);
  apriModulo({
    titolo: 'Pagamento', schema: schemaPagamento(st.residuo),
    record: { importo: importo ?? st.residuo },
    extraTesta: `<div class="card piccola"><b>${esc(s.descrizione)}</b><br><small>${esc(nomeFornitore(d.F[s.fornitoreId]))} · residuo ${euroDaCent(st.residuo)}</small></div>`,
    controlli: async (x) => {
      if (x.importo > st.residuo) return { importo: `Supera il residuo di ${euroDaCent(st.residuo)}` };
      if (x.metodo === 'cassa') return avvisoCassa(d, x.importo, 'metodo');
      return {};
    },
    onSalva: async (x) => {
      const ops = [];
      let allegatoId = null;
      if (allegatoDataUrl) { allegatoId = uid(); ops.push({ archivio: 'allegati', record: { id: allegatoId, condominioId: c.id, dataUrl: allegatoDataUrl } }); }
      ops.push({ archivio: 'pagamenti', record: { ...x, condominioId: c.id, spesaId: s.id, allegatoId } });
      await db.salvaInsieme(ops);
      if (x.metodo === 'anticipo') toast('Registrato come anticipo: il condominio ti deve ' + euroDaCent(x.importo));
      if (dopo) setTimeout(() => dopo(), 50);
    },
  });
}

// Se il pagamento in contanti supera la cassa, avvisa e chiede conferma (non blocca).
async function avvisoCassa(d, importo, campo) {
  const cassa = saldiConti(d.movimenti, d.pagamenti, d.incassi).cassa;
  if (importo <= cassa) return {};
  const ok = await conferma({
    titolo: 'Contanti insufficienti in cassa',
    testo: `In cassa risultano ${euroDaCent(cassa)}: dopo questo pagamento la cassa sarà a ${euroDaCent(cassa - importo)}. Registrare comunque?`,
    ok: 'Registra comunque',
  });
  return ok ? {} : { [campo]: `In cassa ci sono ${euroDaCent(cassa)}` };
}

// Cambia "con quali soldi" e "come" di un pagamento già registrato (resta traccia nel registro modifiche).
export function cambiaModoPagamento(p, d) {
  apriModulo({
    titolo: 'Cambia modo di pagamento', record: p,
    extraTesta: `<div class="card piccola"><b>${dataIT(p.data)} · ${euroDaCent(p.importo)}</b><br><small>Attuale: ${esc(NOME_METODO[p.metodo] || p.metodo)}${p.mezzo ? ' · ' + esc(p.mezzo) : ''}</small></div>`,
    schema: [
      { k: 'metodo', l: 'Con quali soldi', t: 'select', opzioni: METODI },
      { k: 'mezzo', l: 'Come', t: 'select', opzioni: MEZZI },
    ],
    controlli: async (x) => (x.metodo === 'cassa' && p.metodo !== 'cassa' ? avvisoCassa(d, x.importo, 'metodo') : {}),
    onSalva: (x) => db.salva('pagamenti', x, 'Cambio modo di pagamento'),
  });
}

// Incassi: il modo decide se l'importo va in cassa (contanti) o sul conto (bonifico, assegno, POS).
export const MEZZI_INCASSO = [['Contanti', 'cassa'], ['Bonifico', 'conto'], ['Assegno', 'conto'], ['POS / carta', 'conto']];
export function cambiaModoIncasso(i) {
  apriModulo({
    titolo: 'Cambia modo di incasso', record: { mezzo: i.mezzo || 'Contanti' },
    extraTesta: `<div class="card piccola"><b>${dataIT(i.data)} · ${euroDaCent(i.importo)}${i.numeroRicevuta ? ' · ric. ' + esc(i.numeroRicevuta) : ''}</b>
      <br><small>Attuale: ${esc(i.mezzo || '')} → ${i.metodo === 'cassa' ? 'cassa' : 'conto'}</small></div>`,
    schema: [{ k: 'mezzo', l: 'Modo di incasso', t: 'select', opzioni: MEZZI_INCASSO.map(([m, dove]) => [m, `${m} (va ${dove === 'cassa' ? 'in cassa' : 'sul conto'})`]) }],
    onSalva: (x) => db.salva('incassi', { ...i, mezzo: x.mezzo, metodo: MEZZI_INCASSO.find(([m]) => m === x.mezzo)[1] }, 'Cambio modo di incasso'),
  });
}

async function stornaPagamento(p) {
  const ok = await conferma({ titolo: 'Stornare il pagamento?', testo: `Viene registrato un movimento opposto di ${euroDaCent(p.importo)}. Il pagamento originale resta nel registro.`,
    htmlExtra: '<label class="campo"><span>Motivo</span><input id="motivo-st"></label>', ok: 'Storna', pericolo: true });
  if (!ok) return;
  const motivo = conferma.valori?.['motivo-st'] || '';
  const idStorno = uid();
  const { id, creatoIl, modificatoIl, allegatoId, ...resto } = p;
  await db.salvaInsieme([
    { archivio: 'pagamenti', record: { ...resto, id: idStorno, importo: -p.importo, data: oggi(), stornoDi: p.id, note: 'Storno: ' + motivo } },
    { archivio: 'pagamenti', record: { ...p, stornatoDa: idStorno } },
  ], 'Storno pagamento');
  toast('Pagamento stornato'); ridisegna();
}

// =============== CONTI: CASSA, CONTO, ANTICIPI ===============

export const TIPI_MOV = {
  saldoIniziale: 'Saldo iniziale', versamento: 'Versamento contanti in banca', prelievo: 'Prelievo dal conto in cassa', rimborso: 'Rimborso anticipi all\'amministratore',
  entrata: 'Altra entrata', f24: 'Versamento F24 ritenute',
};
// Categorie delle entrate diverse dalle quote (interessi, rimborsi…).
export const CATEGORIE_ENTRATA = ['Interessi attivi bancari', 'Rimborsi assicurativi', 'Altre entrate'];
function daA(tipo, conto) {
  if (tipo === 'saldoIniziale') return { da: 'esterno', a: conto };
  if (tipo === 'versamento') return { da: 'cassa', a: 'conto' };
  if (tipo === 'prelievo') return { da: 'conto', a: 'cassa' };
  if (tipo === 'rimborso') return { da: conto, a: 'amministratore' };
  if (tipo === 'entrata') return { da: 'esterno', a: conto };
  if (tipo === 'f24') return { da: conto, a: 'erario' }; // uscita di cassa: non è una spesa da ripartire
  return {};
}

export async function vistaConti(c, apri) {
  const d = await caricaContabilita(c);
  const saldi = saldiConti(d.movimenti, d.pagamenti, d.incassi);
  const sp = Object.fromEntries(d.spese.map((s) => [s.id, s]));
  const voci = [
    ...d.movimenti.map((m) => ({ id: m.id, data: m.data, ts: m.creatoIl, testo: `${TIPI_MOV[m.tipo] || m.tipo}${m.categoria ? ' – ' + m.categoria : ''}${m.descrizione ? ' – ' + m.descrizione : ''}`, m,
      eff: { cassa: (m.a === 'cassa' ? m.importo : 0) - (m.da === 'cassa' ? m.importo : 0), conto: (m.a === 'conto' ? m.importo : 0) - (m.da === 'conto' ? m.importo : 0), anticipi: m.a === 'amministratore' ? -m.importo : 0 } })),
    ...d.pagamenti.map((p) => ({ id: p.id, data: p.data, ts: p.creatoIl, testo: `Pagamento: ${sp[p.spesaId]?.descrizione || ''}${p.mezzo ? ' · ' + p.mezzo : ''}`, p,
      eff: { cassa: p.metodo === 'cassa' ? -p.importo : 0, conto: p.metodo === 'conto' ? -p.importo : 0, anticipi: p.metodo === 'anticipo' ? p.importo : 0 } })),
    ...d.incassi.map((i) => ({ id: i.id, data: i.data, ts: i.creatoIl, testo: `Incasso ${i.numeroRicevuta ? 'ric. ' + i.numeroRicevuta + ' – ' : ''}${nomiVersante(d, i) ? nomiVersante(d, i) + ' – ' : ''}${nomeUnita(d.U[i.unitaId])}${i.mezzo ? ' · ' + i.mezzo : ''}`, inc: i,
      eff: { cassa: i.metodo === 'cassa' ? i.importo : 0, conto: i.metodo === 'conto' ? i.importo : 0, anticipi: 0 } })),
  ].sort((a, b) => (b.data || '').localeCompare(a.data || '') || (b.ts || '').localeCompare(a.ts || ''));
  const filtro = stato.filtroConti || 'cassa';
  const mie = voci.filter((v) => v.eff[filtro]);
  const spento = (v) => v.m?.stornatoDa || v.m?.stornoDi || v.p?.stornatoDa || v.p?.stornoDi || v.inc?.stornatoDa || v.inc?.stornoDi;
  $main.innerHTML = `
    <div class="saldi">
      <button class="saldo ${filtro === 'cassa' ? 'scelto' : ''} ${saldi.cassa < 0 ? 'negativo' : ''}" data-f="cassa"><span>Cassa contanti</span><b class="${saldi.cassa < 0 ? 'rosso-t' : ''}">${euroDaCent(saldi.cassa)}</b></button>
      <button class="saldo ${filtro === 'conto' ? 'scelto' : ''} ${saldi.conto < 0 ? 'negativo' : ''}" data-f="conto"><span>Conto condominiale</span><b class="${saldi.conto < 0 ? 'rosso-t' : ''}">${euroDaCent(saldi.conto)}</b></button>
      <button class="saldo ${filtro === 'anticipi' ? 'scelto' : ''}" data-f="anticipi"><span>Anticipi da rimborsarti</span><b>${euroDaCent(saldi.anticipi)}</b></button>
    </div>
    ${avvisiSaldi(c, saldi).map(([col, txt]) => `<div class="card avviso ${col}">${esc(txt)}</div>`).join('')}
    <p class="tenue">Il saldo del conto qui è quello contabile (saldo iniziale, incassi, pagamenti e movimenti registrati). La riconciliazione con l'estratto conto della banca arriva nella fase 6.</p>
    <div class="azioni-griglia">
      <button class="btn" data-mov="versamento">Versa in banca</button><button class="btn" data-mov="prelievo">Preleva in cassa</button>
      <button class="btn" data-mov="rimborso">Rimborsa anticipi</button><button class="btn" data-mov="saldoIniziale">Saldo iniziale</button>
      <button class="btn" data-mov="entrata">Altra entrata</button><button class="btn" data-mov="f24">Versamento F24</button>
    </div>
    <h3 class="titolo-sez">Movimenti – ${filtro === 'cassa' ? 'cassa' : filtro === 'conto' ? 'conto' : 'anticipi'} · tocca per le azioni</h3>
    <div class="lista">${mie.map((v) => {
      const imp = v.eff[filtro];
      return `<button class="voce apribile ${spento(v) ? 'spenta' : ''}" data-voce="${v.id}">
        <b>${dataIT(v.data)}</b><span class="importo ${imp < 0 ? 'rosso-t' : 'verde-t'}">${imp > 0 ? '+' : ''}${euroDaCent(imp)}</span>
        <small>${esc(v.testo)}</small>${spento(v) ? '<small>stornato</small>' : ''}<span class="freccia">›</span></button>`;
    }).join('') || '<p class="tenue">Nessun movimento.</p>'}</div>`;
  $main.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { stato.filtroConti = b.dataset.f; ridisegna(); }));
  $main.querySelectorAll('[data-mov]').forEach((b) => (b.onclick = () => nuovoMovimento(c, b.dataset.mov, saldi)));
  $main.querySelectorAll('[data-voce]').forEach((b) => (b.onclick = () => {
    const v = voci.find((x) => x.id === b.dataset.voce);
    schedaMovimento(c, d, v.p ? { tipo: 'pagamento', r: v.p, spesa: sp[v.p.spesaId] } : v.inc ? { tipo: 'incasso', r: v.inc } : { tipo: 'movimento', r: v.m });
  }));
  if (apri === 'versa') nuovoMovimento(c, 'versamento', saldi);
}

// Avvisi su cassa e conto, usati in Conti e in Home.
export function avvisiSaldi(c, saldi) {
  const out = [];
  const soglia = c.sogliaCassa == null ? 50000 : c.sogliaCassa;
  if (saldi.conto < 0) out.push(['rosso', `Conto condominiale in rosso: ${euroDaCent(saldi.conto)}. Verifica se ci sono incassi registrati come contanti o versa i contanti in banca.`, '#/conti', 'Conti']);
  if (saldi.cassa < 0) out.push(['rosso', `Cassa negativa: ${euroDaCent(saldi.cassa)}. Manca un saldo iniziale, un prelievo o un incasso in contanti.`, '#/conti', 'Conti']);
  else if (soglia > 0 && saldi.cassa > soglia) out.push(['giallo', `In cassa ci sono ${euroDaCent(saldi.cassa)} in contanti (soglia ${euroDaCent(soglia)}): versali sul conto condominiale (art. 1129 c. 7).`, '#/conti/versa', 'Versa in banca']);
  return out;
}

// Scheda di un movimento con tutte le azioni possibili. sel: { tipo: 'pagamento'|'incasso'|'movimento', r, spesa? }
export function schedaMovimento(c, d, sel) {
  const r = sel.r;
  const stornato = r.stornatoDa || r.stornoDi;
  const righe = [['Data', dataIT(r.data)], ['Importo', euroDaCent(r.importo)]];
  if (sel.tipo === 'pagamento') {
    righe.push(['Spesa', sel.spesa?.descrizione || ''], ['Con quali soldi', NOME_METODO[r.metodo] || r.metodo], ['Come', r.mezzo || '']);
  } else if (sel.tipo === 'incasso') {
    righe.push(['Versato da', nomiVersante(d, r) || '—'], ['Unità', nomeUnita(d.U[r.unitaId])], ['Ricevuta', r.numeroRicevuta || ''], ['Modo', `${r.mezzo || ''} → ${r.metodo === 'cassa' ? 'cassa' : 'conto'}`]);
  } else {
    righe.push(['Tipo', TIPI_MOV[r.tipo] || r.tipo], ['Descrizione', r.descrizione || '']);
  }
  if (r.note) righe.push(['Note', r.note]);
  if (stornato) righe.push(['Stato', r.stornoDi ? 'Storno di un altro movimento' : 'Stornato']);
  const azioni = [];
  if (sel.tipo === 'pagamento') {
    azioni.push(['modifica', 'Modifica data e dettagli', 'primario']);
    if (!stornato) azioni.push(['modo', 'Cambia modo di pagamento', '']);
    azioni.push(['spesa', 'Apri la spesa', '']);
    if (!stornato) azioni.push(['storna', 'Storna il pagamento', 'rosso-t']);
  } else if (sel.tipo === 'incasso') {
    azioni.push(['modifica', 'Modifica data e dettagli', 'primario']);
    if (!stornato) azioni.push(['modo', 'Cambia modo di incasso', ''], ['ricevuta', 'Ricevuta (WhatsApp / email)', '']);
    azioni.push(['estratto', 'Estratto conto del condòmino', '']);
    if (!stornato) azioni.push(['storna', 'Storna l\'incasso', 'rosso-t']);
  } else {
    azioni.push(['modifica', 'Modifica data e dettagli', 'primario']);
    if (!stornato) azioni.push(['storna', 'Storna il movimento', 'rosso-t']);
  }
  const v = document.createElement('div');
  v.className = 'velo';
  v.innerHTML = `<div class="dialogo"><h3>${{ pagamento: 'Pagamento', incasso: 'Incasso', movimento: 'Movimento' }[sel.tipo]}</h3>
    ${righeDati(righe)}
    ${azioni.map(([k, l, cl]) => `<button class="btn pieno ${cl}" data-az="${k}">${esc(l)}</button>`).join('')}
    <button class="btn pieno" data-az="chiudi">Chiudi</button></div>`;
  v.addEventListener('click', async (e) => {
    if (e.target === v) { v.remove(); return; }
    const az = e.target.closest('[data-az]')?.dataset.az;
    if (!az) return;
    v.remove();
    if (az === 'chiudi') return;
    if (az === 'modifica') { modificaMovimento(c, d, sel); return; }
    if (sel.tipo === 'pagamento') {
      if (az === 'modo') cambiaModoPagamento(r, d);
      if (az === 'spesa') location.hash = `#/spesa/${r.spesaId}`;
      if (az === 'storna') stornaPagamento(r);
    } else if (sel.tipo === 'incasso') {
      const q = await import('./viste-quote.js');
      if (az === 'modo') cambiaModoIncasso(r);
      if (az === 'ricevuta') q.apriRicevutaIncasso(c, r.id);
      if (az === 'estratto') location.hash = `#/estratto/${r.unitaId}/${r.intestatario || 'proprietario'}`;
      if (az === 'storna') q.stornaIncasso(r);
    } else if (az === 'storna') stornaMovimento(r);
  });
  document.body.appendChild(v);
}

// Modifica di data, data di bilancio e dettagli descrittivi. L'importo non si modifica: si storna e si registra di nuovo.
// La modifica è bloccata se la vecchia o la nuova data cade in un esercizio già chiuso.
async function esercizioChiusoPer(c, data, gestione) {
  if (!data) return null;
  return (await db.tutti('bilanci', 'condominioId', c.id)).find((b) => b.chiuso && (!gestione || b.gestione === gestione) && data >= b.dal && data <= b.al) || null;
}
function modificaMovimento(c, d, sel) {
  const r = sel.r;
  const archivio = { pagamento: 'pagamenti', incasso: 'incassi', movimento: 'movimenti' }[sel.tipo];
  const gestione = sel.tipo === 'pagamento' ? (sel.spesa?.gestione || 'ordinaria') : null;
  const schema = [
    { k: 'data', l: 'Data', t: 'date', obbl: true },
    { k: 'dataBilancio', l: 'Data di bilancio (facoltativa)', t: 'date', aiuto: 'Solo se il movimento va in un esercizio diverso da quello della sua data.' },
    ...(sel.tipo === 'pagamento' ? [{ k: 'mezzo', l: 'Come', t: 'select', vuota: true, opzioni: MEZZI }] : []),
    ...(sel.tipo === 'movimento' && r.tipo === 'entrata' ? [{ k: 'categoria', l: 'Categoria', t: 'select', opzioni: CATEGORIE_ENTRATA }] : []),
    ...(sel.tipo === 'movimento' ? [{ k: 'descrizione', l: 'Descrizione', t: 'text' }] : []),
    { k: 'note', l: 'Note', t: 'textarea' },
  ];
  apriModulo({
    titolo: 'Modifica movimento', record: r, schema,
    extraTesta: `<div class="card piccola"><b>${euroDaCent(r.importo)}${r.numeroRicevuta ? ' · ric. ' + esc(r.numeroRicevuta) : ''}</b><br>
      <small>L'importo non si modifica${r.stornoDi ? '' : ': se è sbagliato, storna il movimento e registralo di nuovo'}.${r.numeroRicevuta && !r.stornoDi ? ' Il numero di ricevuta resta lo stesso: se l\'avevi già inviata, mandala di nuovo.' : ''}
      ${r.stornoDi || r.stornatoDa ? `<br>${r.stornoDi ? 'Questo è uno storno' : 'Questo movimento è stornato'}: se movimento e storno finiscono in esercizi diversi, ogni esercizio ne mostra solo la sua parte.` : ''}</small></div>`,
    controlli: async (x) => {
      const prima = r.dataBilancio || r.data, dopo = x.dataBilancio || x.data;
      if (prima === dopo) return {};
      for (const [dt, quale] of [[prima, 'attuale'], [dopo, 'nuova']]) {
        const b = await esercizioChiusoPer(c, dt, gestione);
        if (b) return { [x.dataBilancio ? 'dataBilancio' : 'data']: `La data ${quale} (${dataIT(dt)}) è nell'esercizio ${b.nome}, già chiuso: riaprilo dal Bilancio prima di correggere.` };
      }
      return {};
    },
    onSalva: async (x) => {
      const cambi = [];
      if (x.data !== r.data) cambi.push(`data ${dataIT(r.data)} → ${dataIT(x.data)}`);
      if ((x.dataBilancio || '') !== (r.dataBilancio || '')) cambi.push(`data di bilancio ${dataIT(r.dataBilancio) || '—'} → ${dataIT(x.dataBilancio) || '—'}`);
      const nuovo = { ...r, ...x, importo: r.importo, metodo: r.metodo };
      if (!x.dataBilancio) delete nuovo.dataBilancio;
      await db.salva(archivio, nuovo, `Correzione ${sel.tipo}${cambi.length ? ': ' + cambi.join(', ') : ''}`);
      toast('Movimento corretto');
    },
  });
}

function nuovoMovimento(c, tipo, saldi) {
  const schema = [
    ...(tipo === 'saldoIniziale' ? [{ k: 'conto', l: 'Di cosa', t: 'select', opzioni: [['cassa', 'Cassa contanti'], ['conto', 'Conto condominiale']], pred: 'conto' }] : []),
    ...(tipo === 'rimborso' ? [{ k: 'conto', l: 'Rimborsato da', t: 'select', opzioni: [['conto', 'Conto condominiale'], ['cassa', 'Cassa contanti']], pred: 'conto' }] : []),
    ...(tipo === 'entrata' ? [
      { k: 'categoria', l: 'Categoria', t: 'select', opzioni: CATEGORIE_ENTRATA, pred: CATEGORIE_ENTRATA[0] },
      { k: 'conto', l: 'Entra in', t: 'select', opzioni: [['conto', 'Conto condominiale'], ['cassa', 'Cassa contanti']], pred: 'conto' }] : []),
    ...(tipo === 'f24' ? [{ k: 'conto', l: 'Pagato da', t: 'select', opzioni: [['conto', 'Conto condominiale'], ['cassa', 'Cassa contanti']], pred: 'conto' }] : []),
    { k: 'data', l: 'Data', t: 'date', obbl: true, pred: oggi() },
    { k: 'importo', l: 'Importo (€)', t: 'euro', obbl: true, positivo: true, pred: tipo === 'rimborso' ? saldi.anticipi || null : tipo === 'versamento' ? saldi.cassa > 0 ? saldi.cassa : null : null },
    { k: 'descrizione', l: tipo === 'f24' ? 'Descrizione (es. ritenute di marzo 2026)' : 'Descrizione', t: 'text' },
  ];
  apriModulo({
    titolo: TIPI_MOV[tipo], schema, record: {},
    extraTesta: tipo === 'f24' ? '<p class="tenue">Il versamento F24 è un\'uscita di cassa, non una spesa: le ritenute sono già dentro le fatture dei fornitori, quindi non va ripartito.</p>' : '',
    controlli: (x) => {
      if (tipo === 'versamento' && x.importo > saldi.cassa) return { importo: `In cassa ci sono ${euroDaCent(saldi.cassa)}` };
      if (tipo === 'rimborso' && x.importo > saldi.anticipi) return { importo: `Gli anticipi da rimborsare sono ${euroDaCent(saldi.anticipi)}` };
      return {};
    },
    onSalva: async (x) => {
      const { conto, ...resto } = x;
      await db.salva('movimenti', { ...resto, condominioId: c.id, tipo, ...daA(tipo, conto) });
    },
  });
}

async function stornaMovimento(m) {
  const ok = await conferma({ titolo: 'Stornare il movimento?', testo: `Viene registrato un movimento opposto di ${euroDaCent(m.importo)}.`, ok: 'Storna', pericolo: true });
  if (!ok) return;
  const idStorno = uid();
  const { id, creatoIl, modificatoIl, ...resto } = m;
  await db.salvaInsieme([
    { archivio: 'movimenti', record: { ...resto, id: idStorno, importo: -m.importo, data: oggi(), stornoDi: m.id, descrizione: 'Storno' } },
    { archivio: 'movimenti', record: { ...m, stornatoDa: idStorno } },
  ], 'Storno movimento');
  toast('Movimento stornato'); ridisegna();
}

// =============== RIPARTO PER PERIODO ===============

export async function vistaRiparto(c) {
  const d = await caricaContabilita(c);
  const anno = oggi().slice(0, 4);
  const f = (stato.filtriRiparto ||= { da: `${anno}-01-01`, a: `${anno}-12-31`, gestione: 'ordinaria' });
  const spese = d.spese.filter((s) => { const e = s.dataBilancio || s.data; return !s.annullata && e >= f.da && e <= f.a && (f.gestione === 'tutte' || s.gestione === f.gestione); });
  const perUnita = Object.fromEntries(d.unita.map((u) => [u.id, { u, tot: 0, prop: 0, inq: 0 }]));
  const senzaTabella = [];
  const perVoce = {};
  let totSpese = 0, totRip = 0;
  for (const s of spese) {
    totSpese += s.totale;
    perVoce[s.voceId] = (perVoce[s.voceId] || 0) + s.totale;
    const tab = tabellaDiSpesa(s, d);
    if (!tab) { senzaTabella.push(s); continue; }
    const r = ripartoSpesa(s, tab, d.unita, d.titolarita, d.V[s.voceId]);
    for (const x of r.righe) { const p = perUnita[x.unita.id]; p.tot += x.quota; p.prop += x.quotaProp; p.inq += x.quotaInq; totRip += x.quota; }
  }
  const conInq = Object.values(perUnita).some((p) => p.inq);
  const diff = totSpese - totRip;
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <div class="filtri"><div class="due"><label>Dal<input type="date" id="r-da" value="${f.da}"></label><label>Al<input type="date" id="r-a" value="${f.a}"></label></div>
      <select id="r-g">${[['ordinaria', 'Gestione ordinaria'], ['straordinaria', 'Gestione straordinaria'], ['tutte', 'Tutte le gestioni']].map(([v, l]) => `<option value="${v}" ${f.gestione === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="card tabella-scorre"><table class="tab"><thead><tr><th>Unità</th><th>Totale</th>${conInq ? '<th>Propr.</th><th>Inquil.</th>' : ''}</tr></thead><tbody>
      ${Object.values(perUnita).map((p) => `<tr><td>${esc(nomeUnita(p.u))}</td><td class="num">${euroDaCent(p.tot)}</td>${conInq ? `<td class="num">${euroDaCent(p.prop)}</td><td class="num">${euroDaCent(p.inq)}</td>` : ''}</tr>`).join('')}
      </tbody><tfoot><tr><td>Totale</td><td class="num">${euroDaCent(totRip)}</td>${conInq ? '<td></td><td></td>' : ''}</tr></tfoot></table>
      <p class="quadratura ${diff === 0 ? 'ok' : 'ko'}">Totale spese ${euroDaCent(totSpese)} (${spese.length}) · totale ripartito ${euroDaCent(totRip)} · differenza <b>${euroDaCent(diff)}</b></p>
      ${senzaTabella.length ? `<p class="rosso-t">${senzaTabella.length} spese senza tabella di riparto (${euroDaCent(senzaTabella.reduce((x, s) => x + s.totale, 0))}): la differenza viene da qui.</p>` : ''}</div>
    <h3 class="titolo-sez">Per voce</h3>
    <div class="card tabella-scorre"><table class="tab"><tbody>${Object.entries(perVoce).sort((a, b) => b[1] - a[1]).map(([v, t]) => `<tr><td>${esc(d.V[v]?.nome || '—')}</td><td class="num">${euroDaCent(t)}</td></tr>`).join('')
      || '<tr><td>Nessuna spesa nel periodo</td></tr>'}</tbody></table></div>`;
  const agg = () => { Object.assign(f, { da: $main.querySelector('#r-da').value, a: $main.querySelector('#r-a').value, gestione: $main.querySelector('#r-g').value }); ridisegna(); };
  $main.querySelectorAll('.filtri input, .filtri select').forEach((el) => (el.onchange = agg));
}

// =============== REGISTRA AL VOLO ===============

const volo = { letto: null, foto: null, messaggio: '', testo: '' };

const toggleRegistra = (modo) => `<div class="segmenti"><a href="#/registra" data-modo="pagamento" class="${modo === 'pagamento' ? 'attivo' : ''}">Paga una spesa</a>
  <a href="#/registra" data-modo="incasso" class="${modo === 'incasso' ? 'attivo' : ''}">Incassa una quota</a></div>`;
function collegaToggle() {
  $main.querySelectorAll('[data-modo]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); stato.modoRegistra = a.dataset.modo; ridisegna(); }));
}

export async function vistaRegistra(c) {
  if (stato.modoRegistra === 'incasso') {
    const { vistaIncassa } = await import('./viste-quote.js');
    await vistaIncassa(c, toggleRegistra('incasso'));
    collegaToggle();
    return;
  }
  const d = await caricaContabilita(c);
  const condomini = (await db.tutti('condomini')).sort((a, b) => a.denominazione.localeCompare(b.denominazione));
  const candidati = d.spese.map((s) => ({ spesa: s, stato: d.statoDi(s), fornitore: d.F[s.fornitoreId] }));
  const aperte = candidati.filter((x) => ['da pagare', 'parziale'].includes(x.stato.stato))
    .sort((a, b) => (a.spesa.scadenza || '9999').localeCompare(b.spesa.scadenza || '9999'));
  const proposte = volo.letto ? abbinamenti(volo.letto, candidati) : [];
  // Il codice avviso o il fornitore potrebbero appartenere a un altro condominio.
  let altrove = [];
  if (volo.letto?.codiceAvviso && !proposte.some((p) => p.motivi.includes('stesso codice avviso'))) {
    const tutte = await db.tutti('spese');
    altrove = tutte.filter((s) => s.codiceAvviso === volo.letto.codiceAvviso && s.condominioId !== c.id);
  }
  const L = volo.letto;
  const rigaSpesa = (x, extra = '') => `<div class="voce"><b>${esc(x.spesa.descrizione)}</b><span class="importo">${euroDaCent(x.stato.residuo)}</span>
      <small>${esc(nomeFornitore(x.fornitore))}${x.spesa.scadenza ? ' · scad. ' + dataIT(x.spesa.scadenza) : ''} · ${etichettaStato(x.stato.stato)}</small>${extra}
      <button class="btn primario piccolo" data-paga="${x.spesa.id}">Paga questa</button></div>`;
  $main.innerHTML = `${toggleRegistra('pagamento')}
    ${condomini.length > 1 ? `<div class="chips">${condomini.map((x) => `<button class="chip ${x.id === c.id ? 'scelto' : ''}" data-cond="${x.id}">${esc(x.denominazione)}</button>`).join('')}</div>` : ''}
    <div class="card">
      <h2>⚡ Registra al volo</h2>
      <p class="tenue">${esc(c.denominazione)}</p>
      <label class="btn primario pieno grande">📷 Inquadra bolletta o ricevuta
        <input type="file" id="foto" accept="image/*" capture="environment" hidden></label>
      ${volo.foto ? `<img class="miniatura" src="${volo.foto.dataUrl}" alt="Foto"><small class="tenue">Foto salvata piccola: ${volo.foto.kb} KB</small>
        <button class="btn piccolo" id="b-via">Togli foto</button>` : ''}
      ${volo.messaggio ? `<p class="stato-lettura">${esc(volo.messaggio)}</p>` : ''}
      ${L ? `<div class="letto">${L.importo != null ? `<span>Importo <b>${euroDaCent(L.importo)}</b></span>` : ''}${L.codiceAvviso ? `<span>Avviso <b>${L.codiceAvviso}</b></span>` : ''}
        ${L.cfEnte ? `<span>Ente <b>${esc(nomeFornitore(d.fornitori.find((f) => [f.partitaIva, f.codiceFiscale].includes(L.cfEnte))) !== '—' ? nomeFornitore(d.fornitori.find((f) => [f.partitaIva, f.codiceFiscale].includes(L.cfEnte))) : L.cfEnte)}</b></span>` : ''}
        ${L.altriImporti?.length > 1 ? `<span>Altri importi letti: ${L.altriImporti.slice(1, 4).map((i) => `<button class="chip piccolo" data-imp="${i}">${euroDaCent(i)}</button>`).join('')}</span>` : ''}</div>` : ''}
      ${volo.foto && !L?.daQR && navigator.onLine ? '<button class="btn pieno" id="b-ocr">Leggi il testo della foto</button>' : ''}
    </div>
    ${altrove.length ? `<div class="card avviso giallo">Questo avviso risulta in un altro condominio: ${altrove.map((s) => `<button class="btn piccolo" data-cond="${s.condominioId}">${esc(condomini.find((x) => x.id === s.condominioId)?.denominazione || '')}</button>`).join(' ')}</div>` : ''}
    ${proposte.length ? `<h3 class="titolo-sez">Abbinamento proposto</h3><div class="lista">${proposte.slice(0, 3).map((x) => rigaSpesa(x, `<small class="verde-t">✓ ${x.motivi.join(', ')}</small>`)).join('')}</div>` : ''}
    <h3 class="titolo-sez">${proposte.length ? 'Altre spese da pagare' : 'Spese da pagare'}</h3>
    <div class="lista">${aperte.filter((x) => !proposte.slice(0, 3).some((p) => p.spesa.id === x.spesa.id)).map((x) => rigaSpesa(x)).join('') || '<p class="tenue">Nessuna spesa da pagare.</p>'}</div>
    <button class="btn pieno" id="b-nuova">+ Nuova spesa già pagata</button>
    <button class="btn pieno" id="b-nuova-dp">+ Nuova spesa da pagare</button>`;

  collegaToggle();
  const fineRegistrazione = () => { Object.assign(volo, { letto: null, foto: null, messaggio: '' }); toast('Registrato ✓'); ridisegna(); };
  $main.querySelectorAll('[data-cond]').forEach((b) => (b.onclick = async () => { await scegliCondominio(b.dataset.cond); ridisegna(); }));
  $main.querySelectorAll('[data-imp]').forEach((b) => (b.onclick = () => { volo.letto.importo = +b.dataset.imp; ridisegna(); }));
  $main.querySelector('#foto').onchange = (e) => fotoScelta(e.target.files[0]);
  $main.querySelector('#b-via')?.addEventListener('click', () => { Object.assign(volo, { letto: null, foto: null, messaggio: '' }); ridisegna(); });
  $main.querySelector('#b-ocr')?.addEventListener('click', () => leggiTestoFoto());
  $main.querySelectorAll('[data-paga]').forEach((b) => (b.onclick = () => {
    const s = d.spese.find((x) => x.id === b.dataset.paga);
    const st = d.statoDi(s);
    const imp = L?.importo != null && L.importo <= st.residuo ? L.importo : undefined;
    registraPagamento(c, d, s, { importo: imp, allegatoDataUrl: volo.foto?.dataUrl, dopo: fineRegistrazione });
  }));
  const nuova = (giaPagata) => {
    const f = L?.cfEnte ? d.fornitori.find((x) => [x.partitaIva, x.codiceFiscale].includes(L.cfEnte)) : null;
    // Proposta di voce: l'ultima usata con questo fornitore.
    const ultima = f ? d.spese.filter((s) => s.fornitoreId === f.id).sort((a, b) => (b.data || '').localeCompare(a.data || ''))[0] : null;
    const base = {
      data: (L?.date || [])[0] || oggi(), fornitoreId: f?.id || '', voceId: ultima?.voceId || '',
      descrizione: f ? `${f.tipo === 'utenza' ? 'Bolletta' : 'Fattura'} ${f.ragioneSociale}` : '',
      totale: L?.importo ?? null, codiceAvviso: L?.codiceAvviso || '',
    };
    nuovaSpesaRapida(c, d, base, giaPagata, volo.foto?.dataUrl, fineRegistrazione);
  };
  $main.querySelector('#b-nuova').onclick = () => nuova(true);
  $main.querySelector('#b-nuova-dp').onclick = () => nuova(false);
}

async function fotoScelta(file) {
  if (!file) return;
  volo.messaggio = 'Preparo la foto…'; volo.letto = null; ridisegna();
  try {
    volo.foto = await preparaFoto(file);
    volo.messaggio = 'Cerco il QR code…'; ridisegna();
    const codici = await leggiCodici(volo.foto.grande);
    const info = codici.map(interpretaCodice).find(Boolean);
    if (info) {
      volo.letto = { ...info, daQR: true };
      volo.messaggio = `Letto dal ${info.tipo === 'pagoPA' ? 'QR code pagoPA' : 'codice del bollettino'} ✓`;
    } else if (navigator.onLine) {
      volo.messaggio = codici.length ? 'Codice trovato ma non è un avviso pagoPA: leggo il testo…' : 'Nessun QR code: leggo il testo…';
      ridisegna();
      await leggiTestoFoto();
      return;
    } else volo.messaggio = 'Nessun QR code trovato. Senza internet non posso leggere il testo: inserisci i dati a mano.';
  } catch (e) { console.error(e); volo.messaggio = 'Non sono riuscito a leggere la foto: ' + e.message; }
  ridisegna();
}

async function leggiTestoFoto() {
  if (!volo.foto) return;
  try {
    volo.messaggio = 'Leggo il testo… (la prima volta può richiedere qualche secondo)'; ridisegna();
    const testo = await leggiTesto(volo.foto.grande, (p) => { const el = document.querySelector('.stato-lettura'); if (el) el.textContent = `Leggo il testo… ${p}%`; });
    const e = estraiDaTesto(testo);
    volo.testo = testo;
    volo.letto = { importo: e.importi[0] ?? null, altriImporti: e.importi, date: e.date, codiceAvviso: e.codiceAvviso, cfEnte: e.partiteIva[0] || null, daQR: false };
    volo.messaggio = e.importi.length ? 'Dati letti dal testo: controlla che siano giusti.' : 'Nel testo non ho trovato importi: inseriscili a mano.';
  } catch (err) { volo.messaggio = err.message; }
  ridisegna();
}

function nuovaSpesaRapida(c, d, base, giaPagata, fotoDataUrl, dopo) {
  if (!d.voci.length) { toast('Prima crea le voci di bilancio (Altro → Voci)', 'ko'); return; }
  const schema = [
    ...schemaSpesa(d, base).filter((x) => !['numeroDocumento', 'note'].includes(x.k) && x.sezione !== 'Pagamento'),
    ...(giaPagata ? [{ sezione: 'Pagamento' }, ...schemaPagamento(0).filter((x) => x.k !== 'importo').map((x) => ({ ...x, k: 'pag_' + x.k }))] : []),
  ];
  apriModulo({
    titolo: giaPagata ? 'Spesa già pagata' : 'Spesa da pagare', schema, record: { ...base, tabellaId: base.tabellaId || tabellaPredefinita(d, base.voceId) },
    alCambio: collegaTabellaAVoce(d),
    controlli: async (x) => {
      const e = completaSpesa(x, d);
      if (!Object.keys(e).length && !(await avvisoEsercizioChiuso(c, x.dataBilancio || x.data, x.gestione))) return { data: 'Esercizio chiuso: salvataggio annullato' };
      if (!Object.keys(e).length && giaPagata && x.pag_metodo === 'cassa') return avvisoCassa(d, nettoDaPagare(x), 'pag_metodo');
      return e;
    },
    onSalva: async (x) => {
      const pag = {};
      for (const k of Object.keys(x)) if (k.startsWith('pag_')) { pag[k.slice(4)] = x[k]; delete x[k]; }
      completaSpesa(x, d);
      const ops = [];
      const spesaId = uid();
      let allegatoId = null;
      if (fotoDataUrl) { allegatoId = uid(); ops.push({ archivio: 'allegati', record: { id: allegatoId, condominioId: c.id, dataUrl: fotoDataUrl } }); }
      ops.push({ archivio: 'spese', record: { ...x, id: spesaId, condominioId: c.id, allegatoId } });
      if (giaPagata) ops.push({ archivio: 'pagamenti', record: { ...pag, importo: nettoDaPagare(x), condominioId: c.id, spesaId } });
      await db.salvaInsieme(ops);
      if (dopo) setTimeout(dopo, 50);
    },
  });
}

// =============== RIEPILOGO PER LA HOME ===============

export async function riepilogoHome(c) {
  const d = await caricaContabilita(c);
  const saldi = saldiConti(d.movimenti, d.pagamenti, d.incassi);
  let nAperte = 0, daPagare = 0;
  const avvisi = [];
  for (const s of d.spese) {
    const st = d.statoDi(s);
    if (!['da pagare', 'parziale'].includes(st.stato)) continue;
    nAperte++; daPagare += st.residuo;
    if (s.scadenza) {
      const g = giorniTra(oggi(), s.scadenza);
      if (g < 0) avvisi.push(['rosso', `Scaduta il ${dataIT(s.scadenza)}: ${s.descrizione} (${euroDaCent(st.residuo)})`, `#/spesa/${s.id}`, 'Apri']);
      else if (g <= 7) avvisi.push(['giallo', `Scade il ${dataIT(s.scadenza)}: ${s.descrizione} (${euroDaCent(st.residuo)})`, `#/spesa/${s.id}`, 'Apri']);
    }
  }
  for (const t of d.tabelle) if (!tabellaQuadra(t)) avvisi.push(['giallo', `La tabella "${t.nome}" non somma 1000,000.`, '#/tabelle', 'Apri']);
  const vociSenza = d.voci.filter((v) => !d.T[v.tabellaId]).length;
  if (vociSenza) avvisi.push(['giallo', `${vociSenza} voci senza tabella di riparto.`, '#/voci', 'Apri']);
  if (!d.tabelle.length) avvisi.push(['giallo', 'Non ci sono ancora tabelle millesimali.', '#/tabelle', 'Crea']);
  else if (!d.voci.length) avvisi.push(['giallo', 'Non ci sono ancora voci di bilancio.', '#/voci', 'Crea']);
  return { saldi, nAperte, daPagare, avvisi };
}
