// Assemblee: convocazione (art. 66 disp. att.), seduta con deleghe (art. 67), quorum per teste e millesimi (art. 1136),
// verbale, registro dei verbali (art. 1130 n. 7), invio del verbale agli assenti (art. 1137).

import * as db from './db.js';
import { esc, dataIT, oggi, giorniTra } from './util.js';
import { millIT, sommaTabella } from './contabilita.js';
import { caricaQuote, bottoniInvio, collegaCopia, firma } from './viste-quote.js';
import { stato, $main, toast, conferma, apriModulo, nomeSoggetto, nomeUnita, ridisegna } from './ui.js';
import { stampa } from './esporta.js';

// Tipi di delibera e maggioranze (art. 1136 c.c. e norme richiamate). soglia = frazione del valore dell'edificio.
export const TIPI_DELIBERA = {
  ordinaria: { nome: 'Ordinaria (gestione, rendiconto, preventivo…)', soglia1: [1, 2], soglia2: [1, 3] },
  qualificata: { nome: 'Nomina/revoca amministratore, liti, riparazioni straordinarie di notevole entità (art. 1136 c. 4)', soglia1: [1, 2], soglia2: [1, 2] },
  innovazioni: { nome: 'Innovazioni (art. 1120 c. 1)', soglia1: [2, 3], soglia2: [2, 3] },
  agevolate: { nome: 'Innovazioni agevolate art. 1120 c. 2, videosorveglianza art. 1122-ter', soglia1: [1, 2], soglia2: [1, 2] },
  unanimita: { nome: 'Unanimità (es. modifica tabelle contrattuali)', unanimita: true },
};
const MEZZI_CONV = [['pec', 'PEC'], ['raccomandata', 'Raccomandata A/R'], ['mano', 'Consegna a mano'], ['fax', 'Fax'], ['email', 'Email (solo con consenso)']];
const RUOLI_VOTO = ['proprietario', 'nudo proprietario', 'usufruttuario'];
const dataDi = (dt) => (dt || '').slice(0, 10);
const oraDi = (dt) => (dt || '').slice(11, 16);
const quando = (dt) => (dt ? `${dataIT(dataDi(dt))} ore ${oraDi(dt) || '—'}` : '—');

// ---------- Condòmini "teste" ----------
// Un condòmino conta una sola testa anche con più unità; i comproprietari della stessa unità contano come una testa.
// Le unità che hanno almeno un titolare in comune finiscono nello stesso gruppo.
export function gruppiVoto(q, data, tabella) {
  const quota = Object.fromEntries((tabella?.quote || []).map((x) => [x.unitaId, x.mill]));
  const titolari = {};
  for (const u of q.unita) {
    titolari[u.id] = q.titolarita.filter((t) => t.unitaId === u.id && RUOLI_VOTO.includes(t.ruolo) && (!t.dal || t.dal <= data) && (!t.al || t.al >= data)).map((t) => t.soggettoId);
  }
  const padre = Object.fromEntries(q.unita.map((u) => [u.id, u.id]));
  const radice = (x) => (padre[x] === x ? x : (padre[x] = radice(padre[x])));
  const primo = {};
  for (const u of q.unita) for (const s of titolari[u.id]) { if (primo[s]) padre[radice(u.id)] = radice(primo[s]); else primo[s] = u.id; }
  const gruppi = {};
  for (const u of q.unita) {
    const r = radice(u.id);
    const g = (gruppi[r] ||= { id: r, unita: [], soggetti: new Set(), mill: 0 });
    g.unita.push(u); titolari[u.id].forEach((s) => g.soggetti.add(s)); g.mill += quota[u.id] || 0;
  }
  return Object.values(gruppi).map((g) => ({ ...g, soggetti: [...g.soggetti].map((id) => q.S[id]).filter(Boolean) }))
    .sort((a, b) => nomeUnita(a.unita[0]).localeCompare(nomeUnita(b.unita[0]), 'it', { numeric: true }));
}
const nomeGruppo = (g) => g.soggetti.map(nomeSoggetto).join(', ') || 'Senza titolare';
const unitaGruppo = (g) => g.unita.map(nomeUnita).join(' + ');

// Costituzione dell'assemblea (art. 1136 c. 1 e 3).
export function costituzione(gruppi, presenti, totMill, conv) {
  const tT = gruppi.length, pT = presenti.length, pM = presenti.reduce((s, g) => s + g.mill, 0);
  const ok = conv === 1 ? pT * 2 > tT && pM * 3 >= totMill * 2 : pT * 3 >= tT && pM * 3 >= totMill;
  return { ok, teste: pT, totTeste: tT, mill: pM, regola: conv === 1 ? 'maggioranza dei partecipanti e 2/3 del valore' : '1/3 dei partecipanti e 1/3 del valore' };
}

// Esito di una delibera: maggioranza degli intervenuti per teste + soglia di valore (in millesimi dell'edificio).
export function esitoDelibera(tipo, conv, fav, intervenuti, totTeste, totMill) {
  const t = TIPI_DELIBERA[tipo] || TIPI_DELIBERA.ordinaria;
  const fT = fav.length, fM = fav.reduce((s, g) => s + g.mill, 0);
  if (t.unanimita) return { ok: fT === totTeste, fT, fM, regola: 'unanimità dei partecipanti al condominio' };
  const [n, d] = conv === 1 ? t.soglia1 : t.soglia2;
  const ok = fT * 2 > intervenuti.length && fM * d >= totMill * n;
  return { ok, fT, fM, regola: `maggioranza degli intervenuti e almeno ${n}/${d} del valore` };
}

// Limiti alle deleghe (art. 67 disp. att.): oltre 20 condòmini un delegato non può rappresentare più di 1/5 dei condòmini e del valore.
export function controlliDeleghe(gruppi, seduta, totMill, nomeAmm) {
  const per = {};
  for (const g of gruppi) {
    const p = seduta.presenze?.[g.id];
    if (p?.stato !== 'delegato' || !p.delegato) continue;
    const k = p.delegato.trim().toLowerCase();
    (per[k] ||= { nome: p.delegato.trim(), teste: 0, mill: 0 }); per[k].teste++; per[k].mill += g.mill;
  }
  const avvisi = [];
  for (const x of Object.values(per)) {
    if (nomeAmm && x.nome.toLowerCase() === nomeAmm.toLowerCase()) avvisi.push(`${x.nome}: all'amministratore non possono essere conferite deleghe (art. 67 c. 5 disp. att.).`);
    if (gruppi.length > 20 && (x.teste * 5 > gruppi.length || x.mill * 5 > totMill)) avvisi.push(`${x.nome} rappresenta ${x.teste} condòmini e ${millIT(x.mill)} millesimi: oltre 1/5 (art. 67 c. 1 disp. att.).`);
  }
  return avvisi;
}

// ---------- Elenco ----------
export async function vistaAssemblee(c) {
  const ass = (await db.tutti('assemblee', 'condominioId', c.id)).sort((a, b) => (b.conv1 || '').localeCompare(a.conv1 || ''));
  const STATI = { bozza: 'Da convocare', convocata: 'Convocata', svolta: 'Svolta', verbalizzata: 'Verbale nel registro' };
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <div class="azioni-riga"><a class="btn piccolo" href="#/registro-verbali">📖 Registro dei verbali</a></div>
    <div class="lista">${ass.map((a) => `<a class="voce" href="#/assemblea/${a.id}"><b>${a.tipo === 'straordinaria' ? 'Straordinaria' : 'Ordinaria'} del ${dataIT(dataDi(a.seduta?.data || a.conv2 || a.conv1))}</b>
      <span class="etichetta ${a.stato === 'verbalizzata' ? 'verde' : 'gialla'}">${STATI[a.stato] || a.stato}</span>
      <small>${(a.odg || []).length} punti all'ordine del giorno${a.numeroVerbale ? ' · verbale n. ' + a.numeroVerbale : ''}</small></a>`).join('') || '<p class="tenue">Nessuna assemblea.</p>'}</div>
    <button class="fab" id="b-nuova" aria-label="Nuova assemblea">+</button>`;
  document.getElementById('b-nuova').onclick = async () => {
    const tab = (await db.tutti('tabelle', 'condominioId', c.id));
    const gen = tab.find((t) => /propriet|general/i.test(t.nome)) || tab[0];
    if (!gen) { toast('Prima crea la tabella millesimale di proprietà generale', 'ko'); return; }
    const a = await db.salva('assemblee', { condominioId: c.id, tipo: 'ordinaria', stato: 'bozza', luogo: c.indirizzo || '', conv1: '', conv2: '', video: false, link: '',
      tabellaId: gen.id, odg: [{ id: 'p1', testo: 'Approvazione del rendiconto consuntivo e del relativo riparto', tipo: 'ordinaria' }, { id: 'p2', testo: 'Approvazione del preventivo e del piano di riparto', tipo: 'ordinaria' }, { id: 'p3', testo: 'Varie ed eventuali', tipo: 'ordinaria' }],
      inviti: {}, seduta: { presenze: {} }, voti: {}, verbale: '', annotazioni: [], invioVerbale: {} });
    location.hash = `#/assemblea/${a.id}`;
  };
}

// ---------- Scheda assemblea ----------
export async function vistaAssemblea(c, id) {
  const a = await db.leggi('assemblee', id);
  if (!a) { $main.innerHTML = '<a class="indietro" href="#/assemblee">‹ Assemblee</a><div class="card">Assemblea non trovata.</div>'; return; }
  const q = await caricaQuote(c);
  const tab = q.T[a.tabellaId];
  const dataRif = dataDi(a.seduta?.data || a.conv1) || oggi();
  const gruppi = gruppiVoto(q, dataRif, tab);
  const totMill = sommaTabella(tab) || 1;
  const nomeAmm = await firma();
  const bloccata = a.stato === 'verbalizzata';
  const scheda = stato.schedaAssemblea || 'convocazione';
  const salva = async (agg, nota) => { await db.salva('assemblee', { ...a, ...agg }, nota); };
  const SCHEDE = [['convocazione', '1 · Convocazione'], ['seduta', '2 · Seduta e voti'], ['verbale', '3 · Verbale']];

  let corpo = '';
  if (scheda === 'convocazione') corpo = convocazioneHTML(c, a, q, gruppi, bloccata);
  else if (scheda === 'seduta') corpo = sedutaHTML(a, gruppi, totMill, nomeAmm, bloccata);
  else corpo = verbaleHTML(a, gruppi, bloccata);

  $main.innerHTML = `<a class="indietro" href="#/assemblee">‹ Assemblee</a>
    <div class="card"><div class="riga-titolo"><h2>Assemblea ${a.tipo}</h2>${bloccata ? `<span class="etichetta verde">verbale n. ${esc(a.numeroVerbale)}</span>` : ''}</div>
      <p class="tenue">1ª conv. ${quando(a.conv1)} · 2ª conv. ${quando(a.conv2)}${a.luogo ? ' · ' + esc(a.luogo) : ''} · millesimi: ${esc(tab?.nome || '—')}</p></div>
    <div class="schede">${SCHEDE.map(([k, l]) => `<a href="#" data-sch="${k}" class="${k === scheda ? 'attiva' : ''}">${l}</a>`).join('')}</div>
    ${corpo}`;
  $main.querySelectorAll('[data-sch]').forEach((x) => (x.onclick = (e) => { e.preventDefault(); stato.schedaAssemblea = x.dataset.sch; ridisegna(); }));
  collegaCopia();

  if (scheda === 'convocazione') collegaConvocazione(c, a, q, gruppi, salva, bloccata);
  else if (scheda === 'seduta') collegaSeduta(a, gruppi, salva);
  else collegaVerbale(c, a, q, gruppi, totMill, salva, nomeAmm);
}

// ---------- 1 · Convocazione ----------
function controlliConvocazione(a) {
  const av = [];
  if (!a.conv1) av.push('Manca la data della prima convocazione.');
  if (a.conv1 && a.conv2) {
    const g = giorniTra(dataDi(a.conv1), dataDi(a.conv2));
    if (g < 1) av.push('La seconda convocazione deve essere in un giorno successivo alla prima (art. 1136 c. 3).');
    if (g > 10) av.push('La seconda convocazione non può essere oltre 10 giorni dalla prima (art. 1136 c. 3).');
  }
  if (!(a.odg || []).length) av.push('L\'ordine del giorno è vuoto.');
  return av;
}

function testoAvviso(c, a, tab, nomeAmm) {
  return `${c.denominazione}
${[c.indirizzo, c.cap, c.comune].filter(Boolean).join(' ')}

AVVISO DI CONVOCAZIONE DELL'ASSEMBLEA ${a.tipo === 'straordinaria' ? 'STRAORDINARIA' : 'ORDINARIA'}

I signori condòmini sono convocati in assemblea
- in prima convocazione il ${quando(a.conv1)}
- in seconda convocazione il ${quando(a.conv2)}
presso ${a.luogo || '—'}${a.video ? `\noppure in videoconferenza: ${a.link || '(il collegamento sarà comunicato)'}` : ''}

per discutere e deliberare sul seguente
ORDINE DEL GIORNO
${(a.odg || []).map((p, i) => `${i + 1}. ${p.testo}`).join('\n')}

Ciascun condòmino può farsi rappresentare da un delegato con delega scritta (art. 67 disp. att. c.c.); non possono essere conferite deleghe all'amministratore. Si raccomanda la puntuale partecipazione.

${dataIT(oggi())}
L'amministratore
${nomeAmm}`;
}

function convocazioneHTML(c, a, q, gruppi, bloccata) {
  const av = controlliConvocazione(a);
  const soggetti = [...new Map(gruppi.flatMap((g) => g.soggetti).map((s) => [s.id, s])).values()].sort((x, y) => nomeSoggetto(x).localeCompare(nomeSoggetto(y)));
  const scad = a.conv1 ? dataDi(a.conv1) : null;
  const rigaInvito = (s) => {
    const inv = a.inviti?.[s.id] || {};
    const problemi = [];
    if (!inv.data) problemi.push('non inviato');
    else if (scad && giorniTra(inv.data, scad) < 5) problemi.push(`inviato ${giorniTra(inv.data, scad)} giorni prima: ne servono almeno 5`);
    if (inv.mezzo === 'email' && !s.consensoDigitale) problemi.push('email senza consenso: non è un mezzo previsto dall\'art. 66');
    return `<div class="voce"><b>${esc(nomeSoggetto(s))}</b>
      <small>${esc(s.pec ? 'PEC ' + s.pec : s.email ? 'email ' + s.email : 'nessun recapito digitale')}${s.consensoDigitale ? ' · consenso digitale' : ''}</small>
      <div class="due">
        <label>Mezzo<select data-mezzo="${s.id}" ${bloccata ? 'disabled' : ''}><option value="">—</option>${MEZZI_CONV.map(([v, l]) => `<option value="${v}" ${inv.mezzo === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Data invio/consegna<input type="date" data-datainv="${s.id}" value="${inv.data || ''}" ${bloccata ? 'disabled' : ''}></label></div>
      <small class="${problemi.length ? 'rosso-t' : 'verde-t'}">${problemi.length ? '⚠ ' + problemi.join(' · ') : '✓ convocazione regolare'}</small></div>`;
  };
  return `
    <div class="card"><h3>Dati dell'assemblea</h3>
      <button class="btn pieno" id="a-mod" ${bloccata ? 'disabled' : ''}>Modifica date, luogo, tabella</button>
      ${av.length ? `<div class="card avviso rosso colonna">${av.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}</div>
    <div class="card"><h3>Ordine del giorno</h3>
      <div class="lista">${(a.odg || []).map((p, i) => `<div class="voce"><b>${i + 1}. ${esc(p.testo)}</b><small>${esc(TIPI_DELIBERA[p.tipo]?.nome || '')}</small>
        ${bloccata ? '' : `<div class="azioni-riga"><button class="btn piccolo" data-modpunto="${p.id}">Modifica</button><button class="btn piccolo rosso-t" data-elpunto="${p.id}">Togli</button></div>`}</div>`).join('')}</div>
      ${bloccata ? '' : '<button class="btn pieno" id="a-punto">+ Aggiungi punto</button>'}</div>
    <div class="card"><h3>Avviso di convocazione</h3>
      <p class="tenue">Va recapitato almeno 5 giorni prima della prima convocazione con PEC, raccomandata, fax o consegna a mano (art. 66 disp. att.).</p>
      <button class="btn pieno" id="a-avviso">Vedi, stampa o invia l'avviso</button></div>
    <h3 class="titolo-sez">Invio a ciascun condòmino (${soggetti.filter((s) => a.inviti?.[s.id]?.data).length}/${soggetti.length})</h3>
    <div class="lista">${soggetti.map(rigaInvito).join('') || '<p class="tenue">Nessun condòmino in anagrafica.</p>'}</div>`;
}

function collegaConvocazione(c, a, q, gruppi, salva, bloccata) {
  const $ = (s) => $main.querySelector(s);
  $('#a-mod')?.addEventListener('click', () => apriModulo({
    titolo: 'Dati dell\'assemblea', record: a,
    schema: [
      { k: 'tipo', l: 'Tipo', t: 'select', opzioni: [['ordinaria', 'Ordinaria'], ['straordinaria', 'Straordinaria']] },
      { k: 'conv1', l: 'Prima convocazione (data e ora)', t: 'datetime' },
      { k: 'conv2', l: 'Seconda convocazione (data e ora)', t: 'datetime', aiuto: 'In un giorno successivo alla prima ed entro 10 giorni' },
      { k: 'luogo', l: 'Luogo', t: 'text' },
      { k: 'video', l: 'Anche in videoconferenza (art. 66 c. 6)', t: 'check' },
      { k: 'link', l: 'Collegamento videoconferenza', t: 'text', se: (v) => v.video },
      { k: 'tabellaId', l: 'Millesimi per quorum e votazioni', t: 'select', opzioni: q.tabelle.map((t) => [t.id, t.nome]) },
    ],
    onSalva: (x) => db.salva('assemblee', { ...x, stato: x.stato === 'bozza' && x.conv1 ? 'convocata' : x.stato }),
  }));
  const punto = (p) => apriModulo({
    titolo: p.id ? 'Punto all\'ordine del giorno' : 'Nuovo punto', record: p,
    schema: [{ k: 'testo', l: 'Argomento', t: 'textarea', obbl: true }, { k: 'tipo', l: 'Maggioranza richiesta', t: 'select', opzioni: Object.entries(TIPI_DELIBERA).map(([k, v]) => [k, v.nome]), pred: 'ordinaria' }],
    onSalva: async (x) => {
      const odg = [...(a.odg || [])];
      if (p.id) odg[odg.findIndex((y) => y.id === p.id)] = { ...p, ...x };
      else odg.push({ ...x, id: 'p' + Date.now().toString(36) });
      await salva({ odg });
    },
  });
  $('#a-punto')?.addEventListener('click', () => punto({}));
  $main.querySelectorAll('[data-modpunto]').forEach((b) => (b.onclick = () => punto(a.odg.find((p) => p.id === b.dataset.modpunto))));
  $main.querySelectorAll('[data-elpunto]').forEach((b) => (b.onclick = async () => { await salva({ odg: a.odg.filter((p) => p.id !== b.dataset.elpunto) }); ridisegna(); }));
  const aggInvito = async (sid, campo, val) => {
    const inviti = { ...(a.inviti || {}) };
    inviti[sid] = { ...(inviti[sid] || {}), [campo]: val };
    await salva({ inviti }); ridisegna();
  };
  $main.querySelectorAll('[data-mezzo]').forEach((s) => (s.onchange = () => aggInvito(s.dataset.mezzo, 'mezzo', s.value)));
  $main.querySelectorAll('[data-datainv]').forEach((s) => (s.onchange = () => aggInvito(s.dataset.datainv, 'data', s.value)));
  $('#a-avviso').onclick = async () => {
    const testo = testoAvviso(c, a, q.T[a.tabellaId], await firma());
    const soggetti = [...new Map(gruppi.flatMap((g) => g.soggetti).map((s) => [s.id, s])).values()];
    const v = document.createElement('div');
    v.className = 'velo';
    v.innerHTML = `<div class="dialogo"><h3>Avviso di convocazione</h3><pre class="testo-msg" id="testo-avviso">${esc(testo)}</pre>
      <p class="tenue">Toccando PEC o Email l'invio viene segnato con la data di oggi. Per raccomandata e consegna a mano segna la data nell'elenco.</p>
      <div class="lista">${soggetti.map((s) => `<div class="voce"><b>${esc(nomeSoggetto(s))}</b>${bottoniInvio([s], `${c.denominazione} – convocazione assemblea`, testo, `data-sogg="${s.id}"`)}</div>`).join('')}</div>
      <div class="azioni"><button class="btn" id="stampa-avviso">📄 Stampa / PDF</button><button class="btn primario" data-chiudi>Chiudi</button></div></div>`;
    v.querySelector('[data-chiudi]').onclick = () => { v.remove(); ridisegna(); };
    v.querySelector('#stampa-avviso').onclick = () => stampaTesto(`Avviso di convocazione – ${c.denominazione}`, testo);
    v.querySelectorAll('[data-sogg]').forEach((l) => l.addEventListener('click', async () => {
      const mezzo = l.dataset.canale === 'pec' ? 'pec' : l.dataset.canale === 'email' ? 'email' : null;
      if (!mezzo) return;
      const inviti = { ...((await db.leggi('assemblee', a.id)).inviti || {}) };
      inviti[l.dataset.sogg] = { mezzo, data: oggi() };
      await db.salva('assemblee', { ...(await db.leggi('assemblee', a.id)), inviti });
      toast('Invio segnato');
    }));
    collegaCopia(v);
    document.body.appendChild(v);
  };
}

// ---------- 2 · Seduta e votazioni ----------
function sedutaHTML(a, gruppi, totMill, nomeAmm, bloccata) {
  const s = a.seduta || { presenze: {} };
  const conv = s.convocazione || 2;
  const intervenuti = gruppi.filter((g) => ['presente', 'delegato'].includes(s.presenze?.[g.id]?.stato));
  const cost = costituzione(gruppi, intervenuti, totMill, conv);
  const deleghe = controlliDeleghe(gruppi, s, totMill, nomeAmm);
  const dis = bloccata ? 'disabled' : '';
  return `
    <div class="card"><h3>Seduta</h3>
      <div class="due"><label>Convocazione<select id="s-conv" ${dis}><option value="1" ${conv === 1 ? 'selected' : ''}>Prima</option><option value="2" ${conv === 2 ? 'selected' : ''}>Seconda</option></select></label>
        <label>Data<input type="date" id="s-data" value="${s.data || dataDi(conv === 1 ? a.conv1 : a.conv2) || oggi()}" ${dis}></label></div>
      <div class="due"><label>Ora inizio<input id="s-ora" value="${esc(s.ora || oraDi(conv === 1 ? a.conv1 : a.conv2) || '')}" ${dis}></label><label>Ora fine<input id="s-fine" value="${esc(s.oraFine || '')}" ${dis}></label></div>
      <div class="due"><label>Presidente<input id="s-pres" value="${esc(s.presidente || '')}" ${dis}></label><label>Segretario<input id="s-segr" value="${esc(s.segretario || '')}" ${dis}></label></div>
      <p class="quadratura ${cost.ok ? 'ok' : 'ko'}">${cost.ok ? '✓ Assemblea validamente costituita' : '✗ Assemblea non costituita'}: ${cost.teste}/${cost.totTeste} condòmini, ${millIT(cost.mill)}/${millIT(totMill)} millesimi (serve ${cost.regola}).</p>
      ${deleghe.map((x) => `<div class="card avviso rosso">${esc(x)}</div>`).join('')}</div>
    <h3 class="titolo-sez">Presenze (${intervenuti.length} intervenuti)</h3>
    <div class="lista">${gruppi.map((g) => {
      const p = s.presenze?.[g.id] || {};
      return `<div class="voce"><b>${esc(nomeGruppo(g))}</b><span class="importo">${millIT(g.mill)}</span><small>${esc(unitaGruppo(g))}</small>
        <div class="chips">${[['presente', 'Presente'], ['delegato', 'Con delega'], ['assente', 'Assente']].map(([v, l]) => `<button class="chip piccolo ${(p.stato || 'assente') === v ? 'scelto' : ''}" data-pres="${g.id}" data-st="${v}" ${dis}>${l}</button>`).join('')}</div>
        ${p.stato === 'delegato' ? `<label class="campo"><span>Delegato</span><input data-deleg="${g.id}" value="${esc(p.delegato || '')}" ${dis}></label>` : ''}</div>`;
    }).join('')}</div>
    <h3 class="titolo-sez">Votazioni</h3>
    ${(a.odg || []).map((pt, i) => {
      const v = a.voti?.[pt.id] || {};
      const voto = (g) => v.voti?.[g.id] || 'fav';
      const fav = intervenuti.filter((g) => voto(g) === 'fav'), con = intervenuti.filter((g) => voto(g) === 'con'), ast = intervenuti.filter((g) => voto(g) === 'ast');
      const es = esitoDelibera(pt.tipo, conv, fav, intervenuti, gruppi.length, totMill);
      const sm = (l) => l.reduce((x, g) => x + g.mill, 0);
      return `<div class="card"><b>${i + 1}. ${esc(pt.testo)}</b><p class="tenue">${esc(TIPI_DELIBERA[pt.tipo]?.nome || '')}</p>
        ${v.rinviato ? '<p class="tenue">Punto non discusso / rinviato.</p>' : `<div class="lista">${intervenuti.map((g) => `<div class="riga-voto"><span>${esc(nomeGruppo(g))} <small class="tenue">${millIT(g.mill)}</small></span>
          <span class="chips">${[['fav', 'Fav.'], ['con', 'Contr.'], ['ast', 'Ast.']].map(([k, l]) => `<button class="chip piccolo ${voto(g) === k ? 'scelto' : ''}" data-voto="${pt.id}" data-g="${g.id}" data-v="${k}" ${dis}>${l}</button>`).join('')}</span></div>`).join('') || '<p class="tenue">Segna prima le presenze.</p>'}</div>
        <p class="quadratura ${es.ok ? 'ok' : 'ko'}">${es.ok ? '✓ APPROVATO' : '✗ NON APPROVATO'} – favorevoli ${fav.length} (${millIT(sm(fav))}), contrari ${con.length} (${millIT(sm(con))}), astenuti ${ast.length} (${millIT(sm(ast))}). Serve ${es.regola}.</p>`}
        <label class="campo"><span>Discussione e dichiarazioni a verbale</span><textarea data-note="${pt.id}" rows="2" ${dis}>${esc(v.note || '')}</textarea></label>
        ${bloccata ? '' : `<button class="btn piccolo" data-rinvia="${pt.id}">${v.rinviato ? 'Rimetti in votazione' : 'Segna come rinviato'}</button>`}</div>`;
    }).join('')}`;
}

function collegaSeduta(a, gruppi, salva) {
  const $ = (s) => $main.querySelector(s);
  const s = structuredClone(a.seduta || { presenze: {} });
  const salvaS = async (agg = {}) => { Object.assign(s, agg); await salva({ seduta: s, stato: a.stato === 'verbalizzata' ? a.stato : 'svolta' }); };
  [['#s-conv', 'convocazione', (v) => +v], ['#s-data', 'data'], ['#s-ora', 'ora'], ['#s-fine', 'oraFine'], ['#s-pres', 'presidente'], ['#s-segr', 'segretario']].forEach(([sel, k, f]) => {
    const el = $(sel); if (el) el.onchange = async () => { await salvaS({ [k]: f ? f(el.value) : el.value }); ridisegna(); };
  });
  $main.querySelectorAll('[data-pres]').forEach((b) => (b.onclick = async () => {
    s.presenze[b.dataset.pres] = { ...(s.presenze[b.dataset.pres] || {}), stato: b.dataset.st };
    await salvaS(); ridisegna();
  }));
  $main.querySelectorAll('[data-deleg]').forEach((i) => (i.onchange = async () => { s.presenze[i.dataset.deleg].delegato = i.value; await salvaS(); ridisegna(); }));
  const aggVoti = async (pid, f) => { const voti = structuredClone(a.voti || {}); voti[pid] = f({ voti: {}, ...(voti[pid] || {}) }); await salva({ voti }); ridisegna(); };
  $main.querySelectorAll('[data-voto]').forEach((b) => (b.onclick = () => aggVoti(b.dataset.voto, (v) => ({ ...v, voti: { ...v.voti, [b.dataset.g]: b.dataset.v } }))));
  $main.querySelectorAll('[data-note]').forEach((t) => (t.onchange = () => aggVoti(t.dataset.note, (v) => ({ ...v, note: t.value }))));
  $main.querySelectorAll('[data-rinvia]').forEach((b) => (b.onclick = () => aggVoti(b.dataset.rinvia, (v) => ({ ...v, rinviato: !v.rinviato }))));
}

// ---------- 3 · Verbale ----------
function bozzaVerbale(c, a, gruppi, totMill, tab) {
  const s = a.seduta || { presenze: {} };
  const conv = s.convocazione || 2;
  const intervenuti = gruppi.filter((g) => ['presente', 'delegato'].includes(s.presenze?.[g.id]?.stato));
  const cost = costituzione(gruppi, intervenuti, totMill, conv);
  const sm = (l) => millIT(l.reduce((x, g) => x + g.mill, 0));
  const pres = intervenuti.map((g) => `- ${nomeGruppo(g)} (${unitaGruppo(g)}) – millesimi ${millIT(g.mill)}${s.presenze[g.id].stato === 'delegato' ? ` – per delega a ${s.presenze[g.id].delegato || '—'}` : ''}`).join('\n');
  const punti = (a.odg || []).map((pt, i) => {
    const v = a.voti?.[pt.id] || {};
    if (v.rinviato) return `${i + 1}. ${pt.testo}\nIl punto non viene discusso ed è rinviato.${v.note ? '\n' + v.note : ''}`;
    const voto = (g) => v.voti?.[g.id] || 'fav';
    const fav = intervenuti.filter((g) => voto(g) === 'fav'), con = intervenuti.filter((g) => voto(g) === 'con'), ast = intervenuti.filter((g) => voto(g) === 'ast');
    const es = esitoDelibera(pt.tipo, conv, fav, intervenuti, gruppi.length, totMill);
    const nomi = (l) => (l.length ? ': ' + l.map(nomeGruppo).join(', ') : '');
    return `${i + 1}. ${pt.testo}
${v.note ? v.note + '\n' : ''}Messo ai voti, il punto riporta: favorevoli ${fav.length} condòmini per ${sm(fav)} millesimi; contrari ${con.length} per ${sm(con)} millesimi${nomi(con)}; astenuti ${ast.length} per ${sm(ast)} millesimi${nomi(ast)}.
L'assemblea ${es.ok ? 'APPROVA' : 'NON APPROVA'} (maggioranza richiesta: ${es.regola}).`;
  }).join('\n\n');
  return `VERBALE DI ASSEMBLEA ${a.tipo === 'straordinaria' ? 'STRAORDINARIA' : 'ORDINARIA'}
${c.denominazione} – ${[c.indirizzo, c.comune].filter(Boolean).join(', ')}${c.codiceFiscale ? ' – C.F. ' + c.codiceFiscale : ''}

Il giorno ${dataIT(s.data || dataDi(conv === 1 ? a.conv1 : a.conv2))} alle ore ${s.ora || oraDi(conv === 1 ? a.conv1 : a.conv2) || '—'}, presso ${a.luogo || '—'}${a.video ? ' e in videoconferenza' : ''}, si è riunita in ${conv === 1 ? 'prima' : 'seconda'} convocazione l'assemblea del condominio, regolarmente convocata con avviso del quale si dà atto.
Assume la presidenza ${s.presidente || '—'}; funge da segretario ${s.segretario || '—'}.

Sono presenti, in proprio o per delega, ${intervenuti.length} condòmini su ${gruppi.length}, per ${sm(intervenuti)} millesimi su ${millIT(totMill)} (tabella ${tab?.nome || '—'}):
${pres || '- nessuno'}

Il presidente constata che l'assemblea ${cost.ok ? 'è validamente costituita' : 'NON è validamente costituita'} (${cost.regola}) e apre la discussione sul seguente ordine del giorno.

${punti}

Esauriti gli argomenti all'ordine del giorno, la seduta è chiusa alle ore ${s.oraFine || '—'}.

Il presidente ____________________          Il segretario ____________________`;
}

function verbaleHTML(a, gruppi, bloccata) {
  const assenti = gruppi.filter((g) => !['presente', 'delegato'].includes(a.seduta?.presenze?.[g.id]?.stato));
  const sogg = [...new Map(assenti.flatMap((g) => g.soggetti).map((s) => [s.id, s])).values()];
  return `<div class="card"><h3>Verbale${bloccata ? ` n. ${esc(a.numeroVerbale)} – trascritto il ${dataIT(a.trascrittoIl)}` : ''}</h3>
      <textarea id="v-testo" rows="18" class="nota" ${bloccata ? 'readonly' : ''}>${esc(a.verbale || '')}</textarea>
      <div class="azioni-riga">${bloccata ? '' : '<button class="btn piccolo" id="v-genera">Genera dalla seduta</button><button class="btn piccolo primario" id="v-salva">Salva</button>'}
        <button class="btn piccolo" id="v-stampa">📄 PDF</button></div>
      ${bloccata ? '' : `<button class="btn primario pieno" id="v-trascrivi">Trascrivi nel registro dei verbali</button>
        <p class="tenue">Dopo la trascrizione il verbale non si può più modificare: le correzioni si aggiungono come annotazioni datate.</p>`}</div>
    ${bloccata ? `<div class="card"><h3>Annotazioni</h3>${(a.annotazioni || []).map((n) => `<p><b>${dataIT(n.data)}</b> – ${esc(n.testo)}</p>`).join('') || '<p class="tenue">Nessuna.</p>'}
      <button class="btn piccolo" id="v-annota">+ Aggiungi annotazione</button></div>
    <h3 class="titolo-sez">Invio del verbale agli assenti (art. 1137: 30 giorni per impugnare dalla comunicazione)</h3>
    <div class="lista">${sogg.map((s) => { const inv = a.invioVerbale?.[s.id] || {}; return `<div class="voce"><b>${esc(nomeSoggetto(s))}</b>
      <div class="due"><label>Mezzo<select data-vmezzo="${s.id}"><option value="">—</option>${MEZZI_CONV.map(([v, l]) => `<option value="${v}" ${inv.mezzo === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Data<input type="date" data-vdata="${s.id}" value="${inv.data || ''}"></label></div>
      <small class="${inv.data ? 'verde-t' : 'rosso-t'}">${inv.data ? `Termine per impugnare: ${dataIT(new Date(new Date(inv.data).getTime() + 30 * 864e5).toISOString().slice(0, 10))}` : 'Non ancora comunicato'}</small>
      ${bottoniInvio([s], 'Verbale di assemblea', a.verbale || '', `data-vsogg="${s.id}"`)}</div>`; }).join('') || '<p class="tenue">Nessun assente.</p>'}</div>` : ''}`;
}

function collegaVerbale(c, a, q, gruppi, totMill, salva, nomeAmm) {
  const $ = (s) => $main.querySelector(s);
  $('#v-genera')?.addEventListener('click', () => { $('#v-testo').value = bozzaVerbale(c, a, gruppi, totMill, q.T[a.tabellaId]); toast('Verbale generato: controllalo e salva'); });
  $('#v-salva')?.addEventListener('click', async () => { await salva({ verbale: $('#v-testo').value }); toast('Verbale salvato'); });
  $('#v-stampa').onclick = () => stampaTesto(`Verbale – ${c.denominazione}`, $('#v-testo').value);
  $('#v-trascrivi')?.addEventListener('click', async () => {
    const testo = $('#v-testo').value.trim();
    if (!testo) { toast('Il verbale è vuoto: generalo o scrivilo', 'ko'); return; }
    const tutte = await db.tutti('assemblee', 'condominioId', c.id);
    const num = tutte.filter((x) => x.numeroVerbale).length + 1;
    const ok = await conferma({ titolo: `Trascrivere come verbale n. ${num}?`, testo: 'Dopo la trascrizione il testo non sarà più modificabile.', ok: 'Trascrivi' });
    if (!ok) return;
    await salva({ verbale: testo, numeroVerbale: String(num), trascrittoIl: oggi(), stato: 'verbalizzata' }, `Verbale n. ${num} trascritto nel registro`);
    toast('Verbale trascritto nel registro'); ridisegna();
  });
  $('#v-annota')?.addEventListener('click', () => apriModulo({
    titolo: 'Annotazione al verbale', record: {}, schema: [{ k: 'testo', l: 'Annotazione', t: 'textarea', obbl: true }],
    onSalva: (x) => salva({ annotazioni: [...(a.annotazioni || []), { data: oggi(), testo: x.testo, utente: nomeAmm }] }, 'Annotazione al verbale'),
  }));
  const aggInv = async (sid, k, v) => { const invioVerbale = { ...(a.invioVerbale || {}) }; invioVerbale[sid] = { ...(invioVerbale[sid] || {}), [k]: v }; await salva({ invioVerbale }); ridisegna(); };
  $main.querySelectorAll('[data-vmezzo]').forEach((s) => (s.onchange = () => aggInv(s.dataset.vmezzo, 'mezzo', s.value)));
  $main.querySelectorAll('[data-vdata]').forEach((s) => (s.onchange = () => aggInv(s.dataset.vdata, 'data', s.value)));
  $main.querySelectorAll('[data-vsogg]').forEach((l) => l.addEventListener('click', async () => {
    const mezzo = l.dataset.canale === 'pec' ? 'pec' : l.dataset.canale === 'email' ? 'email' : null;
    if (!mezzo) return;
    const cur = await db.leggi('assemblee', a.id);
    await db.salva('assemblee', { ...cur, invioVerbale: { ...(cur.invioVerbale || {}), [l.dataset.vsogg]: { mezzo, data: oggi() } } });
  }));
}

// Stampa un testo semplice su A4 (finestra di stampa → Salva come PDF).
export function stampaTesto(titolo, testo) {
  const box = document.createElement('div');
  box.className = 'solo-stampa-testo';
  box.innerHTML = `<pre>${esc(testo)}</pre>`;
  document.body.appendChild(box);
  document.body.classList.add('stampa-testo');
  const fine = () => { box.remove(); document.body.classList.remove('stampa-testo'); window.removeEventListener('afterprint', fine); };
  window.addEventListener('afterprint', fine);
  document.title = titolo;
  setTimeout(() => window.print(), 100);
  setTimeout(() => { document.title = 'Super condominio'; }, 2000);
}

// ---------- Registro dei verbali ----------
export async function vistaRegistroVerbali(c) {
  const ass = (await db.tutti('assemblee', 'condominioId', c.id)).filter((a) => a.numeroVerbale).sort((a, b) => +a.numeroVerbale - +b.numeroVerbale);
  $main.innerHTML = `<a class="indietro nascondi-stampa" href="#/assemblee">‹ Assemblee</a>
    <div class="intestazione-rend"><h2>Registro dei verbali delle assemblee</h2><p>${esc(c.denominazione)} – art. 1130 n. 7 c.c.</p>
      <button class="btn piccolo nascondi-stampa" id="rv-stampa">📄 Stampa / PDF</button></div>
    ${ass.map((a) => `<section class="card rend"><h3>Verbale n. ${esc(a.numeroVerbale)} – assemblea ${a.tipo} del ${dataIT(a.seduta?.data || dataDi(a.conv2))}</h3>
      <p class="tenue">Trascritto il ${dataIT(a.trascrittoIl)}</p><pre class="testo-verbale">${esc(a.verbale)}</pre>
      ${(a.annotazioni || []).map((n) => `<p><b>Annotazione del ${dataIT(n.data)}:</b> ${esc(n.testo)}</p>`).join('')}</section>`).join('') || '<div class="card">Nessun verbale trascritto.</div>'}`;
  document.getElementById('rv-stampa').onclick = () => window.print();
}
