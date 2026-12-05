// Super condominio – fase 1: anagrafiche, registro modifiche, backup.

import * as db from './db.js';
import { esc, dataIT, dataOraIT, giorniTra, oggi, percIT, formattaIBAN } from './util.js';
import { SCHEMI, RUOLI, disegnaCampi, leggiCampi, aggiornaVisibilita, mostraErrori, leggiPercorso } from './forms.js';
import { caricaDatiProva } from './seed.js';

export const VERSIONE_APP = '0.1.1';

const stato = { condominioId: null, ricerca: {} };
const $main = document.getElementById('main');
const $titolo = document.getElementById('titolo-condominio');

// =============== Utilità di interfaccia ===============

function toast(msg, tipo = 'ok') {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const t = document.createElement('div');
  t.className = `toast ${tipo}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('via'), 2600);
  setTimeout(() => t.remove(), 3100);
}

// Finestra di conferma (sostituisce window.confirm).
function conferma({ titolo, testo, ok = 'Conferma', pericolo = false, htmlExtra = '' }) {
  return new Promise((risolvi) => {
    const d = document.createElement('div');
    d.className = 'velo';
    d.innerHTML = `<div class="dialogo" role="dialog" aria-modal="true">
      <h3>${esc(titolo)}</h3><p>${esc(testo)}</p>${htmlExtra}
      <div class="azioni"><button class="btn" data-r="0">Annulla</button>
      <button class="btn ${pericolo ? 'rosso' : 'primario'}" data-r="1">${esc(ok)}</button></div></div>`;
    d.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]');
      if (r) { d.remove(); risolvi(r.dataset.r === '1'); }
    });
    document.body.appendChild(d);
  });
}

// Modulo a tutto schermo per creare/modificare un record.
function apriModulo({ titolo, schema, record = {}, controlli, onSalva, onElimina, extraTesta = '' }) {
  const s = document.createElement('div');
  s.className = 'foglio';
  s.innerHTML = `<header class="testa-foglio">
      <button class="btn-testo" data-a="annulla">Annulla</button><h2>${esc(titolo)}</h2>
      <button class="btn-testo forte" data-a="salva">Salva</button></header>
    <form class="corpo-foglio" novalidate>${extraTesta}${disegnaCampi(schema, record)}
      ${onElimina ? '<button type="button" class="btn rosso pieno" data-a="elimina">Elimina</button>' : ''}
      <div class="spazio"></div></form>`;
  const form = s.querySelector('form');
  aggiornaVisibilita(schema, form);
  form.addEventListener('change', () => aggiornaVisibilita(schema, form));
  form.addEventListener('submit', (e) => { e.preventDefault(); salva(); });
  const chiudi = () => { s.remove(); document.body.classList.remove('bloccato'); };
  async function salva() {
    const { valori, errori } = leggiCampi(schema, form, record);
    Object.assign(errori, controlli ? await controlli(valori) : {});
    if (Object.keys(errori).length) { mostraErrori(form, errori); toast('Controlla i campi evidenziati', 'ko'); return; }
    try { await onSalva(valori); chiudi(); toast('Salvato'); await disegna(); }
    catch (err) { toast(err.message || 'Errore nel salvataggio', 'ko'); }
  }
  s.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'annulla') chiudi();
    else if (a === 'salva') salva();
    else if (a === 'elimina') {
      try { if (await onElimina()) { chiudi(); await disegna(); } }
      catch (err) { toast(err.message, 'ko'); }
    }
  });
  document.body.appendChild(s);
  document.body.classList.add('bloccato');
  return { foglio: s, chiudi };
}

const nomeSoggetto = (s) => (s ? (s.tipo === 'giuridica' ? s.ragioneSociale : `${s.cognome} ${s.nome}`) : '(soggetto eliminato)');
const nomeUnita = (u) => (u ? `${u.scala ? 'Scala ' + u.scala + ' · ' : ''}Int. ${u.interno}${u.piano ? ' · P. ' + u.piano : ''}` : '(unità eliminata)');
const attiva = (t) => (!t.dal || t.dal <= oggi()) && (!t.al || t.al >= oggi());
const ordinaUnita = (a, b) => (a.scala || '').localeCompare(b.scala || '') || (a.interno || '').localeCompare(b.interno || '', 'it', { numeric: true });

// Controllo quote: proprietà (piena + nuda) e usufrutto devono fare 100% ciascuno.
function controlloQuote(titolaritaAttive) {
  const somma = (ruoli) => titolaritaAttive.filter((t) => ruoli.includes(t.ruolo)).reduce((s, t) => s + (t.quota || 0), 0);
  const prop = somma(['proprietario', 'nudo proprietario']);
  const usu = somma(['usufruttuario']);
  const msg = [];
  if (prop === 0) msg.push('Nessun proprietario registrato');
  else if (prop !== 10000) msg.push(`Quote di proprietà: ${percIT(prop)} (devono fare 100,00 %)`);
  if (usu > 0 && usu !== 10000) msg.push(`Quote di usufrutto: ${percIT(usu)} (devono fare 100,00 %)`);
  return msg;
}

async function condominioCorrente() {
  const tutti = await db.tutti('condomini');
  if (!tutti.length) { stato.condominioId = null; return null; }
  if (!stato.condominioId) stato.condominioId = await db.leggiImpostazione('condominioCorrente');
  let c = tutti.find((x) => x.id === stato.condominioId);
  if (!c) { c = tutti.sort((a, b) => a.denominazione.localeCompare(b.denominazione))[0]; await scegliCondominio(c.id); }
  return c;
}
async function scegliCondominio(id) {
  stato.condominioId = id;
  await db.scriviImpostazione('condominioCorrente', id);
}

// Stato del backup: c'è qualcosa non ancora salvato?
async function statoBackup() {
  const ultimo = await db.leggiImpostazione('ultimoBackup');
  const modifica = await db.ultimaModificaDati();
  const mancante = !!modifica && (!ultimo || modifica > ultimo);
  return { ultimo, modifica, mancante };
}

// =============== Router ===============

const rotte = [
  [/^#\/?$/, vistaHome, 'home'],
  [/^#\/home$/, vistaHome, 'home'],
  [/^#\/anagrafiche(?:\/(\w+))?$/, vistaAnagrafiche, 'anagrafiche'],
  [/^#\/unita\/([\w-]+)$/, vistaUnita, 'anagrafiche'],
  [/^#\/soggetto\/([\w-]+)$/, vistaSoggetto, 'anagrafiche'],
  [/^#\/registro$/, vistaRegistro, 'registro'],
  [/^#\/backup$/, vistaBackup, 'backup'],
];

async function disegna() {
  const h = location.hash || '#/';
  const r = rotte.find(([re]) => re.test(h)) || rotte[0];
  const m = h.match(r[0]) || [];
  document.querySelectorAll('nav.basso a').forEach((a) => a.classList.toggle('attivo', a.dataset.tab === r[2]));
  const c = await condominioCorrente();
  $titolo.textContent = c ? c.denominazione : 'Super condominio';
  const sb = await statoBackup();
  document.querySelector('nav.basso a[data-tab="backup"]').classList.toggle('pallino', sb.mancante);
  try { await r[1](c, ...m.slice(1)); }
  catch (err) { console.error(err); $main.innerHTML = `<div class="card avviso rosso">Errore: ${esc(err.message)}</div>`; }
}
window.addEventListener('hashchange', () => { disegna(); window.scrollTo(0, 0); });

// =============== HOME ===============

async function vistaHome(c) {
  if (!c) {
    $main.innerHTML = `<div class="card benvenuto">
      <h2>Benvenuto in Super condominio</h2>
      <p>I dati restano su questo telefono. Puoi partire da un condominio di prova con dati inventati, oppure inserire subito il tuo.</p>
      <button class="btn primario pieno" id="b-prova">Carica condominio di prova</button>
      <button class="btn pieno" id="b-nuovo">Crea un condominio vuoto</button>
      <button class="btn pieno" onclick="location.hash='#/backup'">Ripristina da un backup</button></div>`;
    document.getElementById('b-prova').onclick = async () => {
      const nuovo = await caricaDatiProva();
      await scegliCondominio(nuovo.id);
      toast('Condominio di prova caricato');
      disegna();
    };
    document.getElementById('b-nuovo').onclick = () => modificaCondominio({});
    return;
  }
  const [unita, tit, soggetti, fornitori, sb] = await Promise.all([
    db.tutti('unita', 'condominioId', c.id), db.tutti('titolarita'), db.tutti('soggetti'), db.tutti('fornitori'), statoBackup(),
  ]);
  const idsUnita = new Set(unita.map((u) => u.id));
  const titC = tit.filter((t) => idsUnita.has(t.unitaId) && attiva(t));
  const soggettiC = new Set(titC.map((t) => t.soggettoId));

  const avvisi = [];
  if (sb.mancante) {
    avvisi.push(['rosso', sb.ultimo
      ? `Ci sono modifiche non salvate nel backup (ultimo backup: ${dataOraIT(sb.ultimo)}).`
      : 'Non hai ancora fatto nessun backup.', '#/backup', 'Fai il backup']);
  }
  if (c.scadenzaMandato) {
    const g = giorniTra(oggi(), c.scadenzaMandato);
    if (g < 0) avvisi.push(['rosso', `Mandato scaduto il ${dataIT(c.scadenzaMandato)}.`]);
    else if (g <= 60) avvisi.push(['giallo', `Il mandato scade il ${dataIT(c.scadenzaMandato)} (tra ${g} giorni).`]);
  }
  for (const u of unita.sort(ordinaUnita)) {
    const m = controlloQuote(titC.filter((t) => t.unitaId === u.id));
    if (m.length) avvisi.push(['giallo', `${nomeUnita(u)}: ${m.join('; ')}.`, `#/unita/${u.id}`, 'Apri']);
  }
  for (const f of fornitori) {
    if (!f.scadenzaContratto) continue;
    const g = giorniTra(oggi(), f.scadenzaContratto);
    if (g < 0) avvisi.push(['rosso', `Contratto ${f.ragioneSociale} scaduto il ${dataIT(f.scadenzaContratto)}.`]);
    else if (g <= 60) avvisi.push(['giallo', `Contratto ${f.ragioneSociale} in scadenza il ${dataIT(f.scadenzaContratto)}.`]);
  }

  $main.innerHTML = `
    <div class="card">
      <div class="riga-titolo"><h2>${esc(c.denominazione)}</h2></div>
      <p class="tenue">${esc([c.indirizzo, c.cap, c.comune].filter(Boolean).join(', '))}</p>
      <div class="numeri">
        <a href="#/anagrafiche/unita"><b>${unita.length}</b><span>unità</span></a>
        <a href="#/anagrafiche/soggetti"><b>${soggettiC.size}</b><span>soggetti</span></a>
        <a href="#/anagrafiche/fornitori"><b>${fornitori.length}</b><span>fornitori</span></a>
      </div>
    </div>
    <div class="card disattivo">
      <h3>⚡ Registra al volo</h3>
      <p class="tenue">Spese e pagamenti dal telefono: arriva nella fase 2.</p>
    </div>
    <h3 class="titolo-sez">Avvisi</h3>
    ${avvisi.length ? avvisi.map(([col, txt, link, etichetta]) => `
      <div class="card avviso ${col}"><span>${esc(txt)}</span>${link ? `<a class="btn piccolo" href="${link}">${etichetta}</a>` : ''}</div>`).join('')
      : '<div class="card avviso verde">Tutto in ordine.</div>'}
  `;
}

// =============== ANAGRAFICHE ===============

const SCHEDE = [['condominio', 'Condominio'], ['unita', 'Unità'], ['soggetti', 'Soggetti'], ['fornitori', 'Fornitori']];

async function vistaAnagrafiche(c, scheda = 'condominio') {
  if (!c && scheda !== 'fornitori' && scheda !== 'soggetti') scheda = 'condominio';
  const testa = `<div class="schede">${SCHEDE.map(([k, l]) => `<a href="#/anagrafiche/${k}" class="${k === scheda ? 'attiva' : ''}">${l}</a>`).join('')}</div>`;
  $main.innerHTML = testa + '<div id="contenuto"></div>';
  const $c = document.getElementById('contenuto');
  if (scheda === 'condominio') return schedaCondominio($c, c);
  if (scheda === 'unita') return schedaUnita($c, c);
  if (scheda === 'soggetti') return schedaSoggetti($c, c);
  if (scheda === 'fornitori') return schedaFornitori($c);
}

function righeDati(coppie) {
  return `<dl class="dati">${coppie.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}

async function schedaCondominio($c, c) {
  const tutti = (await db.tutti('condomini')).sort((a, b) => a.denominazione.localeCompare(b.denominazione));
  if (!c) {
    $c.innerHTML = `<div class="card"><p>Nessun condominio. Torna alla Home per caricare quello di prova o creane uno.</p>
      <button class="btn primario pieno" id="b-nuovo">Nuovo condominio</button></div>`;
    document.getElementById('b-nuovo').onclick = () => modificaCondominio({});
    return;
  }
  const cat = c.catasto || {};
  $c.innerHTML = `
    <div class="card">
      <h2>${esc(c.denominazione)}</h2>
      ${righeDati([
        ['Indirizzo', [c.indirizzo, [c.cap, c.comune].filter(Boolean).join(' '), c.provincia && `(${c.provincia})`].filter(Boolean).join(', ')],
        ['Codice fiscale', c.codiceFiscale],
        ['IBAN', formattaIBAN(c.iban)], ['Banca', c.banca],
        ['Dati catastali', [cat.comune, cat.sezione && 'sez. ' + cat.sezione, cat.foglio && 'foglio ' + cat.foglio, cat.particella && 'part. ' + cat.particella].filter(Boolean).join(', ')],
        ['Nomina', dataIT(c.dataNomina)], ['Scadenza mandato', dataIT(c.scadenzaMandato)], ['Note', c.note],
      ])}
      <button class="btn primario pieno" id="b-mod">Modifica</button>
    </div>
    <h3 class="titolo-sez">Condomini gestiti (${tutti.length})</h3>
    <div class="lista">${tutti.map((x) => `<button class="voce ${x.id === c.id ? 'scelta' : ''}" data-id="${x.id}">
      <b>${esc(x.denominazione)}</b><small>${esc(x.indirizzo || '')}</small>${x.id === c.id ? '<span class="etichetta">in uso</span>' : ''}</button>`).join('')}</div>
    <button class="btn pieno" id="b-nuovo">+ Nuovo condominio</button>`;
  document.getElementById('b-mod').onclick = () => modificaCondominio(c);
  document.getElementById('b-nuovo').onclick = () => modificaCondominio({});
  $c.querySelectorAll('.voce').forEach((b) => (b.onclick = async () => {
    await scegliCondominio(b.dataset.id); toast('Condominio selezionato'); disegna();
  }));
}

function modificaCondominio(c) {
  apriModulo({
    titolo: c.id ? 'Modifica condominio' : 'Nuovo condominio',
    schema: SCHEMI.condomini, record: c,
    controlli: (v) => (v.dataNomina && v.scadenzaMandato && v.scadenzaMandato < v.dataNomina ? { scadenzaMandato: 'Deve essere successiva alla nomina' } : {}),
    onSalva: async (v) => { const r = await db.salva('condomini', v); if (!c.id) await scegliCondominio(r.id); },
    onElimina: c.id ? async () => {
      const u = await db.tutti('unita', 'condominioId', c.id);
      if (u.length) throw new Error(`Non si può eliminare: ci sono ${u.length} unità collegate.`);
      if (!(await conferma({ titolo: 'Eliminare il condominio?', testo: c.denominazione, ok: 'Elimina', pericolo: true }))) return false;
      await db.elimina('condomini', c.id); stato.condominioId = null; toast('Condominio eliminato'); return true;
    } : null,
  });
}

function campoRicerca(chiave, segnaposto) {
  return `<input type="search" class="ricerca" data-ricerca="${chiave}" placeholder="${esc(segnaposto)}" value="${esc(stato.ricerca[chiave] || '')}">`;
}
function collegaRicerca($c, chiave, filtra) {
  const i = $c.querySelector(`[data-ricerca="${chiave}"]`);
  i.oninput = () => { stato.ricerca[chiave] = i.value; filtra(i.value.toLowerCase().trim()); };
  filtra((stato.ricerca[chiave] || '').toLowerCase().trim());
}

async function schedaUnita($c, c) {
  const [unita, tit, soggetti] = await Promise.all([db.tutti('unita', 'condominioId', c.id), db.tutti('titolarita'), db.tutti('soggetti')]);
  const sog = Object.fromEntries(soggetti.map((s) => [s.id, s]));
  unita.sort(ordinaUnita);
  $c.innerHTML = `${campoRicerca('unita', 'Cerca scala, interno, nome…')}
    <div class="lista" id="l-unita">${unita.map((u) => {
      const t = tit.filter((x) => x.unitaId === u.id && attiva(x));
      const nomi = t.map((x) => `${nomeSoggetto(sog[x.soggettoId])}${x.ruolo === 'proprietario' ? '' : ' (' + x.ruolo + ')'}`).join(', ');
      const ko = controlloQuote(t).length;
      return `<a class="voce" href="#/unita/${u.id}" data-testo="${esc((nomeUnita(u) + ' ' + nomi + ' ' + (u.descrizione || '')).toLowerCase())}">
        <b>${esc(nomeUnita(u))} ${ko ? '<span class="etichetta gialla">quote</span>' : ''}</b>
        <small>${esc(u.descrizione || '')}${u.categoria ? ' · ' + esc(u.categoria) : ''}</small><small>${esc(nomi || 'Nessun titolare')}</small></a>`;
    }).join('') || '<p class="tenue">Nessuna unità.</p>'}</div>
    <button class="fab" id="b-nuova" aria-label="Nuova unità">+</button>`;
  collegaRicerca($c, 'unita', (q) => $c.querySelectorAll('#l-unita .voce').forEach((v) => (v.hidden = q && !v.dataset.testo.includes(q))));
  document.getElementById('b-nuova').onclick = () => modificaUnita(c, {});
}

function modificaUnita(c, u) {
  apriModulo({
    titolo: u.id ? 'Modifica unità' : 'Nuova unità', schema: SCHEMI.unita, record: u,
    controlli: async (v) => {
      const altre = (await db.tutti('unita', 'condominioId', c.id)).filter((x) => x.id !== u.id);
      const doppia = altre.find((x) => (x.scala || '') === (v.scala || '') && x.interno === v.interno);
      return doppia ? { interno: 'Esiste già un\'unità con stessa scala e interno' } : {};
    },
    onSalva: async (v) => { v.condominioId = c.id; const r = await db.salva('unita', v); if (!u.id) location.hash = `#/unita/${r.id}`; },
    onElimina: u.id ? async () => {
      const t = await db.tutti('titolarita', 'unitaId', u.id);
      if (t.length) throw new Error('Non si può eliminare: prima elimina i titolari collegati (anche quelli storici).');
      if (!(await conferma({ titolo: 'Eliminare l\'unità?', testo: nomeUnita(u), ok: 'Elimina', pericolo: true }))) return false;
      await db.elimina('unita', u.id); location.hash = '#/anagrafiche/unita'; toast('Unità eliminata'); return true;
    } : null,
  });
}

async function vistaUnita(c, id) {
  const u = await db.leggi('unita', id);
  if (!u) { $main.innerHTML = '<div class="card">Unità non trovata.</div>'; return; }
  const [tit, soggetti] = await Promise.all([db.tutti('titolarita', 'unitaId', id), db.tutti('soggetti')]);
  const sog = Object.fromEntries(soggetti.map((s) => [s.id, s]));
  const att = tit.filter(attiva).sort((a, b) => RUOLI.indexOf(a.ruolo) - RUOLI.indexOf(b.ruolo));
  const storico = tit.filter((t) => !attiva(t)).sort((a, b) => (b.al || b.dal || '').localeCompare(a.al || a.dal || ''));
  const msg = controlloQuote(att);
  const riga = (t) => `<button class="voce" data-tit="${t.id}">
      <b>${esc(nomeSoggetto(sog[t.soggettoId]))}</b>
      <small>${esc(t.ruolo)}${t.ruolo !== 'inquilino' ? ' · ' + percIT(t.quota) : ''}</small>
      <small>${t.dal ? 'dal ' + dataIT(t.dal) : ''}${t.al ? ' al ' + dataIT(t.al) : ''}</small></button>`;
  const cat = u.catasto || {};
  $main.innerHTML = `
    <a class="indietro" href="#/anagrafiche/unita">‹ Unità</a>
    <div class="card"><h2>${esc(nomeUnita(u))}</h2>
      ${righeDati([['Descrizione', u.descrizione], ['Categoria', u.categoria],
        ['Catasto', [cat.foglio && 'foglio ' + cat.foglio, cat.particella && 'part. ' + cat.particella, cat.subalterno && 'sub. ' + cat.subalterno].filter(Boolean).join(', ')],
        ['Superficie', u.superficie ? u.superficie + ' m²' : ''], ['Note', u.note]])}
      <button class="btn pieno" id="b-mod">Modifica unità</button></div>
    <h3 class="titolo-sez">Titolari attuali</h3>
    ${msg.length ? `<div class="card avviso giallo">${msg.map(esc).join('<br>')}</div>` : '<div class="card avviso verde">Quote corrette (100,00 %).</div>'}
    <div class="lista">${att.map(riga).join('') || '<p class="tenue">Nessun titolare attivo.</p>'}</div>
    <button class="btn primario pieno" id="b-tit">+ Aggiungi titolare o inquilino</button>
    ${storico.length ? `<h3 class="titolo-sez">Storico</h3><div class="lista">${storico.map(riga).join('')}</div>` : ''}`;
  document.getElementById('b-mod').onclick = () => modificaUnita(c, u);
  document.getElementById('b-tit').onclick = () => modificaTitolarita(u, {});
  $main.querySelectorAll('[data-tit]').forEach((b) => (b.onclick = () => modificaTitolarita(u, tit.find((t) => t.id === b.dataset.tit))));
}

async function modificaTitolarita(u, t) {
  const soggetti = (await db.tutti('soggetti')).sort((a, b) => nomeSoggetto(a).localeCompare(nomeSoggetto(b)));
  const schema = SCHEMI.titolarita.map((f) => (f.k === 'soggettoId'
    ? { ...f, opzioni: soggetti.map((s) => [s.id, `${nomeSoggetto(s)}${s.codiceFiscale ? ' – ' + s.codiceFiscale : ''}`]) } : f));
  const m = apriModulo({
    titolo: t.id ? 'Modifica titolarità' : 'Nuovo titolare', schema, record: t,
    extraTesta: '<button type="button" class="btn piccolo" data-nuovo-sog>+ Crea un nuovo soggetto</button>',
    controlli: (v) => (v.dal && v.al && v.al < v.dal ? { al: 'Deve essere successiva alla data di inizio' } : {}),
    onSalva: async (v) => { v.unitaId = u.id; if (v.ruolo === 'inquilino') v.quota = null; await db.salva('titolarita', v); },
    onElimina: t.id ? async () => {
      const ok = await conferma({
        titolo: 'Eliminare questa titolarità?',
        testo: 'Se il soggetto ha solo venduto o lasciato l\'immobile, è meglio compilare la data "Al": così resta nello storico.',
        ok: 'Elimina comunque', pericolo: true,
      });
      if (!ok) return false;
      await db.elimina('titolarita', t.id); toast('Eliminata'); return true;
    } : null,
  });
  m.foglio.querySelector('[data-nuovo-sog]').onclick = () => {
    m.chiudi();
    modificaSoggetto({}, async (nuovo) => modificaTitolarita(u, { ...t, soggettoId: nuovo.id }));
  };
}

async function schedaSoggetti($c, c) {
  const [soggetti, tit, unita] = await Promise.all([db.tutti('soggetti'), db.tutti('titolarita'), c ? db.tutti('unita', 'condominioId', c.id) : []]);
  const un = Object.fromEntries(unita.map((u) => [u.id, u]));
  soggetti.sort((a, b) => nomeSoggetto(a).localeCompare(nomeSoggetto(b)));
  $c.innerHTML = `${campoRicerca('soggetti', 'Cerca nome, codice fiscale, email…')}
    <label class="filtro"><input type="checkbox" id="solo-c" ${stato.soloCondominio !== false ? 'checked' : ''}> Solo soggetti di questo condominio</label>
    <div class="lista" id="l-sog">${soggetti.map((s) => {
      const mie = tit.filter((t) => t.soggettoId === s.id && attiva(t) && un[t.unitaId]);
      return `<a class="voce" href="#/soggetto/${s.id}" data-c="${mie.length ? 1 : 0}"
        data-testo="${esc([nomeSoggetto(s), s.codiceFiscale, s.email, s.pec, s.telefono].join(' ').toLowerCase())}">
        <b>${esc(nomeSoggetto(s))}</b><small>${esc(s.codiceFiscale || '')}</small>
        <small>${mie.map((t) => esc(nomeUnita(un[t.unitaId]) + ' (' + t.ruolo + ')')).join(' · ') || '—'}</small>
        ${s.consensoDigitale ? '' : '<span class="etichetta gialla">no consenso digitale</span>'}</a>`;
    }).join('') || '<p class="tenue">Nessun soggetto.</p>'}</div>
    <button class="fab" id="b-nuovo" aria-label="Nuovo soggetto">+</button>`;
  const filtra = () => {
    const q = (stato.ricerca.soggetti || '').toLowerCase().trim();
    const solo = document.getElementById('solo-c').checked;
    $c.querySelectorAll('#l-sog .voce').forEach((v) => (v.hidden = (q && !v.dataset.testo.includes(q)) || (solo && v.dataset.c === '0')));
  };
  collegaRicerca($c, 'soggetti', filtra);
  document.getElementById('solo-c').onchange = (e) => { stato.soloCondominio = e.target.checked; filtra(); };
  document.getElementById('b-nuovo').onclick = () => modificaSoggetto({});
}

function modificaSoggetto(s, dopoSalvataggio) {
  apriModulo({
    titolo: s.id ? 'Modifica soggetto' : 'Nuovo soggetto', schema: SCHEMI.soggetti, record: s,
    controlli: async (v) => {
      if (!v.codiceFiscale) return {};
      const doppio = (await db.tutti('soggetti')).find((x) => x.id !== s.id && x.codiceFiscale === v.codiceFiscale);
      return doppio ? { codiceFiscale: `Già presente: ${nomeSoggetto(doppio)}` } : {};
    },
    onSalva: async (v) => { const r = await db.salva('soggetti', v); if (dopoSalvataggio) setTimeout(() => dopoSalvataggio(r), 50); },
    onElimina: s.id ? async () => {
      const t = await db.tutti('titolarita', 'soggettoId', s.id);
      if (t.length) throw new Error('Non si può eliminare: il soggetto è collegato a delle unità (anche nello storico).');
      if (!(await conferma({ titolo: 'Eliminare il soggetto?', testo: nomeSoggetto(s), ok: 'Elimina', pericolo: true }))) return false;
      await db.elimina('soggetti', s.id); location.hash = '#/anagrafiche/soggetti'; toast('Soggetto eliminato'); return true;
    } : null,
  });
}

async function vistaSoggetto(c, id) {
  const s = await db.leggi('soggetti', id);
  if (!s) { $main.innerHTML = '<div class="card">Soggetto non trovato.</div>'; return; }
  const [tit, unita, condomini] = await Promise.all([db.tutti('titolarita', 'soggettoId', id), db.tutti('unita'), db.tutti('condomini')]);
  const un = Object.fromEntries(unita.map((u) => [u.id, u]));
  const co = Object.fromEntries(condomini.map((x) => [x.id, x]));
  tit.sort((a, b) => (attiva(b) - attiva(a)) || (b.dal || '').localeCompare(a.dal || ''));
  $main.innerHTML = `
    <a class="indietro" href="#/anagrafiche/soggetti">‹ Soggetti</a>
    <div class="card"><h2>${esc(nomeSoggetto(s))}</h2>
      ${righeDati([['Codice fiscale', s.codiceFiscale], ['Partita IVA', s.partitaIva], ['Residenza', s.residenza],
        ['Telefono', s.telefono], ['Email', s.email], ['PEC', s.pec],
        ['Comunicazioni digitali', s.consensoDigitale ? `Consenso dato${s.dataConsenso ? ' il ' + dataIT(s.dataConsenso) : ''}` : 'Nessun consenso'],
        ['Note', s.note]])}
      <div class="azioni-riga">
        ${s.telefono ? `<a class="btn piccolo" href="tel:${esc(s.telefono.replace(/\s/g, ''))}">Chiama</a>` : ''}
        ${s.email ? `<a class="btn piccolo" href="mailto:${esc(s.email)}">Email</a>` : ''}
      </div>
      <button class="btn pieno" id="b-mod">Modifica</button></div>
    <h3 class="titolo-sez">Unità collegate</h3>
    <div class="lista">${tit.map((t) => {
      const u = un[t.unitaId];
      return `<a class="voce ${attiva(t) ? '' : 'spenta'}" href="#/unita/${t.unitaId}">
        <b>${esc(nomeUnita(u))}</b><small>${esc(co[u?.condominioId]?.denominazione || '')}</small>
        <small>${esc(t.ruolo)}${t.ruolo !== 'inquilino' ? ' · ' + percIT(t.quota) : ''} · ${t.dal ? 'dal ' + dataIT(t.dal) : ''}${t.al ? ' al ' + dataIT(t.al) : ''}</small></a>`;
    }).join('') || '<p class="tenue">Nessuna unità.</p>'}</div>`;
  document.getElementById('b-mod').onclick = () => modificaSoggetto(s);
}

async function schedaFornitori($c) {
  const forn = (await db.tutti('fornitori')).sort((a, b) => a.ragioneSociale.localeCompare(b.ragioneSociale));
  $c.innerHTML = `${campoRicerca('fornitori', 'Cerca fornitore, P.IVA…')}
    <div class="lista" id="l-forn">${forn.map((f) => `<button class="voce" data-id="${f.id}"
      data-testo="${esc([f.ragioneSociale, f.partitaIva, f.contratto].join(' ').toLowerCase())}">
      <b>${esc(f.ragioneSociale)}</b><small>${esc(f.partitaIva ? 'P.IVA ' + f.partitaIva : '')}${f.soggettoRitenuta ? ' · ritenuta ' + percIT(f.aliquotaRitenuta) : ' · senza ritenuta'}</small>
      <small>${esc(f.contratto || '')}${f.scadenzaContratto ? ' · scade ' + dataIT(f.scadenzaContratto) : ''}</small></button>`).join('')
      || '<p class="tenue">Nessun fornitore.</p>'}</div>
    <button class="fab" id="b-nuovo" aria-label="Nuovo fornitore">+</button>`;
  collegaRicerca($c, 'fornitori', (q) => $c.querySelectorAll('#l-forn .voce').forEach((v) => (v.hidden = q && !v.dataset.testo.includes(q))));
  $c.querySelectorAll('[data-id]').forEach((b) => (b.onclick = () => modificaFornitore(forn.find((f) => f.id === b.dataset.id))));
  document.getElementById('b-nuovo').onclick = () => modificaFornitore({});
}

function modificaFornitore(f) {
  apriModulo({
    titolo: f.id ? 'Modifica fornitore' : 'Nuovo fornitore', schema: SCHEMI.fornitori, record: f,
    controlli: async (v) => {
      if (!v.partitaIva) return {};
      const doppio = (await db.tutti('fornitori')).find((x) => x.id !== f.id && x.partitaIva === v.partitaIva);
      return doppio ? { partitaIva: `Già presente: ${doppio.ragioneSociale}` } : {};
    },
    onSalva: (v) => db.salva('fornitori', v),
    onElimina: f.id ? async () => {
      if (!(await conferma({ titolo: 'Eliminare il fornitore?', testo: f.ragioneSociale, ok: 'Elimina', pericolo: true }))) return false;
      await db.elimina('fornitori', f.id); toast('Fornitore eliminato'); return true;
    } : null,
  });
}

// =============== REGISTRO MODIFICHE ===============

const NOMI_ARCHIVI = { condomini: 'Condominio', unita: 'Unità', soggetti: 'Soggetto', titolarita: 'Titolarità', fornitori: 'Fornitore' };
const NOMI_AZIONI = { crea: 'Creato', modifica: 'Modificato', elimina: 'Eliminato', backup: 'Backup', ripristino: 'Ripristino' };
const ETICHETTE = Object.fromEntries(Object.entries(SCHEMI).map(([a, sch]) => [a, Object.fromEntries(sch.filter((x) => x.k).map((x) => [x.k, x.l]))]));
const NASCOSTI = new Set(['id', 'creatoIl', 'modificatoIl', 'condominioId', 'unitaId']);

function appiattisci(o, pre = '', out = {}) {
  for (const [k, v] of Object.entries(o || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) appiattisci(v, pre + k + '.', out);
    else out[pre + k] = v;
  }
  return out;
}
function mostraValore(k, v, sog) {
  if (v === '' || v == null) return '—';
  if (v === true) return 'sì';
  if (v === false) return 'no';
  if (k === 'quota' || k === 'aliquotaRitenuta') return percIT(v);
  if (k === 'soggettoId') return nomeSoggetto(sog[v]);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return dataIT(v);
  return String(v);
}

async function vistaRegistro() {
  const [righe, soggetti, unita] = await Promise.all([db.registro(), db.tutti('soggetti'), db.tutti('unita')]);
  const sog = Object.fromEntries(soggetti.map((s) => [s.id, s]));
  const un = Object.fromEntries(unita.map((u) => [u.id, u]));
  const descr = (r) => {
    const x = r.dopo || r.prima;
    if (!x) return r.nota || '';
    if (r.archivio === 'condomini') return x.denominazione;
    if (r.archivio === 'unita') return nomeUnita(x);
    if (r.archivio === 'soggetti') return nomeSoggetto(x);
    if (r.archivio === 'fornitori') return x.ragioneSociale;
    if (r.archivio === 'titolarita') return `${nomeSoggetto(sog[x.soggettoId])} → ${nomeUnita(un[x.unitaId])}`;
    return '';
  };
  const limite = stato.limiteRegistro || 100;
  $main.innerHTML = `<p class="tenue">Ogni inserimento, modifica o eliminazione viene registrata qui e non si può cancellare. Tocca una riga per i dettagli.</p>
    <div class="lista" id="l-reg">${righe.slice(0, limite).map((r) => `<button class="voce reg" data-id="${r.id}">
      <b><span class="azione ${r.azione}">${NOMI_AZIONI[r.azione] || r.azione}</span> ${esc(NOMI_ARCHIVI[r.archivio] || '')}</b>
      <small>${esc(descr(r))}</small><small>${dataOraIT(r.ts)} · ${esc(r.utente)}${r.nota ? ' · ' + esc(r.nota) : ''}</small>
      <div class="dettaglio" hidden></div></button>`).join('') || '<p class="tenue">Ancora nessuna modifica.</p>'}</div>
    ${righe.length > limite ? `<button class="btn pieno" id="b-altri">Mostra altre (${righe.length - limite})</button>` : ''}`;
  document.getElementById('b-altri')?.addEventListener('click', () => { stato.limiteRegistro = limite + 100; vistaRegistro(); });
  $main.querySelectorAll('.reg').forEach((b) => (b.onclick = () => {
    const det = b.querySelector('.dettaglio');
    if (!det.hidden) { det.hidden = true; return; }
    const r = righe.find((x) => x.id === b.dataset.id);
    const pr = appiattisci(r.prima), dp = appiattisci(r.dopo);
    const chiavi = [...new Set([...Object.keys(pr), ...Object.keys(dp)])].filter((k) => !NASCOSTI.has(k));
    const lab = (k) => ETICHETTE[r.archivio]?.[k] || k;
    let html;
    if (r.azione === 'modifica') {
      const cambi = chiavi.filter((k) => JSON.stringify(pr[k] ?? '') !== JSON.stringify(dp[k] ?? ''));
      html = cambi.length ? cambi.map((k) => `<div><i>${esc(lab(k))}</i>: <s>${esc(mostraValore(k, pr[k], sog))}</s> → <b>${esc(mostraValore(k, dp[k], sog))}</b></div>`).join('') : '<div>Nessun campo cambiato.</div>';
    } else if (r.azione === 'crea' || r.azione === 'elimina') {
      const src = r.azione === 'crea' ? dp : pr;
      html = chiavi.filter((k) => src[k] !== '' && src[k] != null).map((k) => `<div><i>${esc(lab(k))}</i>: ${esc(mostraValore(k, src[k], sog))}</div>`).join('');
    } else html = `<div>${esc(r.nota || '')}</div>`;
    det.innerHTML = html;
    det.hidden = false;
  }));
}

// =============== BACKUP E IMPOSTAZIONI ===============

function nomeFileBackup(ext) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `super-condominio-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
}

// Prepara il file. Android non sempre accetta di condividere file .json: in quel caso si usa .txt (stesso contenuto).
function preparaFile(obj) {
  const testo = JSON.stringify(obj, null, 1);
  const json = new File([testo], nomeFileBackup('json'), { type: 'application/json' });
  if (navigator.canShare?.({ files: [json] })) return { file: json, condivisibile: true };
  const txt = new File([testo], nomeFileBackup('txt'), { type: 'text/plain' });
  if (navigator.canShare?.({ files: [txt] })) return { file: txt, condivisibile: true };
  return { file: json, condivisibile: false };
}

async function esportaBackup(modo) {
  const obj = await db.esportaTutto();
  const { file } = preparaFile(obj);
  if (modo === 'condividi') {
    try { await navigator.share({ files: [file], title: 'Backup Super condominio' }); }
    catch (err) { if (err.name === 'AbortError') { toast('Condivisione annullata: backup non registrato', 'ko'); return; } throw err; }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  await db.scriviImpostazione('ultimoBackup', obj.esportatoIl);
  await db.annota('backup', file.name);
  toast('Backup creato');
  disegna();
}

async function vistaBackup() {
  const [sb, utente, protetta, prova] = await Promise.all([
    statoBackup(), db.leggiImpostazione('utente', 'Amministratore'),
    navigator.storage?.persisted ? navigator.storage.persisted() : Promise.resolve(false),
    db.esportaTutto(),
  ]);
  const condivisibile = !!navigator.share && preparaFile(prova).condivisibile;
  const conta = Object.fromEntries(Object.entries(prova.dati).map(([k, v]) => [k, v.length]));
  $main.innerHTML = `
    <div class="card ${sb.mancante ? 'avviso rosso' : 'avviso verde'} colonna">
      <b>${sb.mancante ? 'Ci sono modifiche non salvate nel backup' : 'Backup aggiornato'}</b>
      <span>Ultimo backup: ${sb.ultimo ? dataOraIT(sb.ultimo) : 'mai'}</span>
      <span>Ultima modifica ai dati: ${sb.modifica ? dataOraIT(sb.modifica) : '—'}</span>
    </div>
    <div class="card">
      <h3>Esporta backup</h3>
      <p class="tenue">Il file contiene tutti i dati: ${conta.condomini} condomini, ${conta.unita} unità, ${conta.soggetti} soggetti, ${conta.fornitori} fornitori, ${conta.registro} righe di registro.</p>
      ${condivisibile ? '<button class="btn primario pieno" id="b-cond">Condividi (Drive, email, WhatsApp…)</button>' : ''}
      <button class="btn ${condivisibile ? '' : 'primario'} pieno" id="b-scarica">Salva nel telefono (Download)</button>
    </div>
    <div class="card">
      <h3>Ripristina da backup</h3>
      <p class="tenue">Sostituisce <b>tutti</b> i dati di questo telefono con quelli del file. Prima ti mostro cosa contiene.</p>
      <label class="btn pieno">Scegli il file di backup<input type="file" id="f-rip" accept=".json,.txt,application/json,text/plain" hidden></label>
    </div>
    <div class="card">
      <h3>Impostazioni</h3>
      <label class="campo"><span>Nome di chi usa l'app (compare nel registro modifiche)</span>
        <input type="text" id="i-utente" value="${esc(utente)}"></label>
      <p class="tenue">Memoria protetta dal sistema: <b>${protetta ? 'sì' : 'no'}</b>${protetta ? '' : ' — installa l\'app sulla schermata Home per aumentare la protezione.'}</p>
      <p class="tenue">Versione app ${VERSIONE_APP} · dati versione ${db.VERSIONE_SCHEMA}</p>
    </div>`;
  document.getElementById('b-cond')?.addEventListener('click', () => esportaBackup('condividi').catch((e) => toast(e.message, 'ko')));
  document.getElementById('b-scarica').onclick = () => esportaBackup('scarica').catch((e) => toast(e.message, 'ko'));
  const iu = document.getElementById('i-utente');
  iu.onchange = async () => { await db.scriviImpostazione('utente', iu.value.trim() || 'Amministratore'); toast('Nome salvato'); };
  document.getElementById('f-rip').onchange = (e) => ripristina(e.target.files[0]).finally(() => (e.target.value = ''));
}

async function ripristina(file) {
  if (!file) return;
  let obj;
  try { obj = JSON.parse(await file.text()); } catch { toast('Il file non è leggibile come backup', 'ko'); return; }
  const errori = db.verificaBackup(obj);
  if (errori.length) { toast(errori[0], 'ko'); return; }
  const d = obj.dati;
  const elenco = `<ul class="riepilogo">
    <li>Creato il <b>${dataOraIT(obj.esportatoIl)}</b></li>
    <li>Condomini: <b>${d.condomini.length}</b> ${d.condomini.map((c) => esc(c.denominazione)).join(', ')}</li>
    <li>Unità: <b>${d.unita.length}</b> · Soggetti: <b>${d.soggetti.length}</b> · Fornitori: <b>${d.fornitori.length}</b></li>
    <li>Righe di registro: <b>${d.registro.length}</b></li></ul>`;
  const sb = await statoBackup();
  const ok = await conferma({
    titolo: 'Ripristinare questo backup?',
    testo: sb.mancante ? 'Attenzione: sul telefono ci sono modifiche non salvate in nessun backup e andranno perse.' : 'I dati attuali verranno sostituiti.',
    htmlExtra: elenco, ok: 'Ripristina', pericolo: true,
  });
  if (!ok) return;
  await db.sostituisciTutto(obj);
  await db.scriviImpostazione('ultimoBackup', obj.esportatoIl);
  await db.annota('ripristino', `Ripristinato il backup del ${dataOraIT(obj.esportatoIl)} (${file.name})`);
  stato.condominioId = null;
  toast('Backup ripristinato');
  location.hash = '#/';
  disegna();
}

// =============== Avvio ===============

async function avvio() {
  db.chiediMemoriaPermanente();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      reg.addEventListener('updatefound', () => {
        const nuovo = reg.installing;
        nuovo?.addEventListener('statechange', () => {
          if (nuovo.state === 'installed' && navigator.serviceWorker.controller) {
            const b = document.createElement('button');
            b.className = 'aggiorna';
            b.textContent = 'Nuova versione disponibile – tocca per aggiornare';
            b.onclick = () => { nuovo.postMessage('attiva'); };
            document.body.appendChild(b);
          }
        });
      });
      // Ricarica solo quando si passa da una versione all'altra, non alla prima installazione.
      let ricaricato = !navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!ricaricato) { ricaricato = true; location.reload(); } });
    } catch (e) { console.warn('Service worker non registrato', e); }
  }
  await disegna();
}
avvio();
