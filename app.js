// Super condominio – fase 1 (anagrafiche, registro, backup) e fase 2 (tabelle, voci, spese, pagamenti, conti, riparto, Registra al volo).

import * as db from './db.js';
import { esc, dataIT, dataOraIT, giorniTra, oggi, percIT, formattaIBAN } from './util.js';
import { SCHEMI, RUOLI, disegnaCampi, leggiCampi, aggiornaVisibilita, mostraErrori, leggiPercorso } from './forms.js';
import { caricaDatiProva } from './seed.js';
import {
  vistaTabelle, vistaVoci, vistaSpese, vistaSpesa, vistaConti, vistaRiparto, vistaRegistra, riepilogoHome,
  avvisiSaldi, nomiVersante,
} from './viste-contabili.js';
import { vistaPiani, vistaPiano, vistaCondomini, vistaEstratto, vistaMorosi, riepilogoQuote } from './viste-quote.js';
import { vistaBilancio, vistaRendiconto } from './viste-bilancio.js';
import { vistaAssemblee, vistaAssemblea, vistaRegistroVerbali } from './viste-assemblee.js';
import { vistaAmministratore, vistaDocumentiAmm, vistaFondi } from './viste-documenti.js';
import { vistaArchivio, vistaConsegne, chiediPassword } from './viste-archivio.js';
import { cifra, decifra, impronta, nuovoSale } from './sicurezza.js';
import { euroDaCent } from './util.js';
import {
  stato, $main, $titolo, toast, conferma, apriModulo, nomeSoggetto, nomeUnita, attiva, ordinaUnita, controlloQuote,
  condominioCorrente, scegliCondominio, statoBackup, righeDati, campoRicerca, collegaRicerca, impostaRidisegna, rendiInterattive,
} from './ui.js';

export const VERSIONE_APP = '0.6.7';

// =============== Router ===============

const rotte = [
  [/^#\/?$/, vistaHome, 'home'],
  [/^#\/home$/, vistaHome, 'home'],
  [/^#\/anagrafiche(?:\/(\w+))?$/, vistaAnagrafiche, 'altro'],
  [/^#\/unita\/([\w-]+)$/, vistaUnita, 'altro'],
  [/^#\/soggetto\/([\w-]+)$/, vistaSoggetto, 'altro'],
  [/^#\/registro$/, vistaRegistro, 'altro'],
  [/^#\/backup$/, vistaBackup, 'altro'],
  [/^#\/altro$/, vistaAltro, 'altro'],
  // fase 2
  [/^#\/spese$/, conCondominio(vistaSpese), 'spese'],
  [/^#\/spesa\/([\w-]+)$/, conCondominio(vistaSpesa), 'spese'],
  [/^#\/registra$/, conCondominio(vistaRegistra), 'registra'],
  [/^#\/conti$/, conCondominio(vistaConti), 'conti'],
  [/^#\/conti\/(versa)$/, conCondominio(vistaConti), 'conti'],
  [/^#\/tabelle$/, conCondominio(vistaTabelle), 'altro'],
  [/^#\/voci$/, conCondominio(vistaVoci), 'altro'],
  [/^#\/riparto$/, conCondominio(vistaRiparto), 'altro'],
  // fase 3
  [/^#\/piani$/, conCondominio(vistaPiani), 'altro'],
  [/^#\/piano\/([\w-]+)$/, conCondominio(vistaPiano), 'altro'],
  [/^#\/condomini$/, conCondominio(vistaCondomini), 'altro'],
  [/^#\/estratto\/([\w-]+)\/(\w+)$/, conCondominio(vistaEstratto), 'altro'],
  [/^#\/morosi$/, conCondominio(vistaMorosi), 'altro'],
  [/^#\/bilancio$/, conCondominio(vistaBilancio), 'altro'],
  [/^#\/rendiconto$/, conCondominio(vistaRendiconto), 'altro'],
  // assemblee, documenti, archivio
  [/^#\/assemblee$/, conCondominio(vistaAssemblee), 'altro'],
  [/^#\/assemblea\/([\w-]+)$/, conCondominio(vistaAssemblea), 'altro'],
  [/^#\/registro-verbali$/, conCondominio(vistaRegistroVerbali), 'altro'],
  [/^#\/amministratore$/, vistaAmministratore, 'altro'],
  [/^#\/documenti$/, conCondominio(vistaDocumentiAmm), 'altro'],
  [/^#\/fondi$/, conCondominio(vistaFondi), 'altro'],
  [/^#\/archivio$/, conCondominio(vistaArchivio), 'altro'],
  [/^#\/consegne$/, conCondominio(vistaConsegne), 'altro'],
];

// Le schermate contabili richiedono un condominio selezionato.
function conCondominio(vista) {
  return (c, ...arg) => (c ? vista(c, ...arg)
    : ($main.innerHTML = '<div class="card">Prima crea o carica un condominio dalla Home.</div><a class="btn pieno" href="#/">Vai alla Home</a>'));
}

async function vistaAltro() {
  const sb = await statoBackup();
  const voci = [
    ['#/anagrafiche/condominio', '🏢', 'Anagrafiche', 'Condominio, unità, soggetti, fornitori'],
    ['#/bilancio', '📊', 'Bilancio consuntivo', 'Rendiconto, stato di riparto, conguagli, chiusura esercizio'],
    ['#/condomini', '👥', 'Condòmini ed estratti conto', 'Saldo, rate, versamenti, promemoria'],
    ['#/morosi', '⚠', 'Morosi e solleciti', 'Chi è in ritardo e da quanto'],
    ['#/piani', '📅', 'Piani rate e preventivo', 'Quote in vigore o calcolate dal preventivo'],
    ['#/assemblee', '🗳', 'Assemblee', 'Convocazione, presenze, quorum, voti, verbale'],
    ['#/registro-verbali', '📖', 'Registro dei verbali', 'Verbali trascritti e numerati'],
    ['#/fondi', '🏗', 'Fondi speciali', 'Fondo lavori straordinari (art. 1135)'],
    ['#/documenti', '✉', 'Documenti dell\'amministratore', 'Comunicazione dati, cartello, preventivo compenso'],
    ['#/archivio', '🗄', 'Archivio documenti', 'Contratti, polizze, certificazioni, conservazione 10 anni'],
    ['#/consegne', '🔑', 'Passaggio di consegne', 'Verbale di consegna e pacchetto dati'],
    ['#/amministratore', '👤', 'Scheda amministratore', 'Dati, polizza RC, formazione'],
    ['#/tabelle', '▦', 'Tabelle millesimali', 'Millesimi e parti uguali'],
    ['#/voci', '≡', 'Voci di bilancio', 'Con tabella di riparto e quota inquilino'],
    ['#/riparto', '÷', 'Riparto spese', 'Quanto spetta a ogni unità nel periodo'],
    ['#/registro', '⟲', 'Registro modifiche', 'Chi ha fatto cosa e quando'],
    ['#/backup', '⇩', 'Backup e impostazioni', sb.mancante ? 'Ci sono modifiche non salvate nel backup' : 'Backup aggiornato'],
  ];
  $main.innerHTML = `<div class="lista">${voci.map(([h, ico, t, sub]) => `<a class="voce menu" href="${h}">
    <b><span class="ico-menu">${ico}</span>${t}</b><small class="${h === '#/backup' && sb.mancante ? 'rosso-t' : ''}">${sub}</small></a>`).join('')}</div>`;
}

async function disegna() {
  const h = location.hash || '#/';
  const r = rotte.find(([re]) => re.test(h)) || rotte[0];
  const m = h.match(r[0]) || [];
  document.querySelectorAll('nav.basso a').forEach((a) => a.classList.toggle('attivo', a.dataset.tab === r[2]));
  // Nome della pagina in alto, sopra il nome del condominio.
  const NOMI_PAGINE = { home: 'Home', spese: 'Spese', registra: stato.modoRegistra === 'incasso' ? 'Incassa una quota' : 'Registra', conti: 'Conti', altro: 'Altro' };
  const pagina = { '#/registro': 'Registro modifiche', '#/backup': 'Backup e impostazioni', '#/tabelle': 'Tabelle millesimali', '#/voci': 'Voci di bilancio',
    '#/riparto': 'Riparto spese', '#/piani': 'Piani rate', '#/condomini': 'Condòmini', '#/morosi': 'Morosi e solleciti', '#/bilancio': 'Bilancio', '#/rendiconto': 'Rendiconto sintetico',
    '#/assemblee': 'Assemblee', '#/registro-verbali': 'Registro dei verbali', '#/amministratore': 'Scheda amministratore', '#/documenti': 'Documenti amministratore',
    '#/fondi': 'Fondi speciali', '#/archivio': 'Archivio documenti', '#/consegne': 'Passaggio di consegne' }[h]
    || (h.startsWith('#/anagrafiche') || h.startsWith('#/unita') || h.startsWith('#/soggetto') ? 'Anagrafiche'
      : h.startsWith('#/spesa/') ? 'Spesa' : h.startsWith('#/estratto') ? 'Estratto conto' : h.startsWith('#/piano/') ? 'Piano rate' : h.startsWith('#/assemblea/') ? 'Assemblea' : NOMI_PAGINE[r[2]]);
  document.getElementById('titolo-pagina').textContent = pagina;
  const c = await condominioCorrente();
  $titolo.textContent = c ? c.denominazione : 'Super condominio';
  const sb = await statoBackup();
  document.querySelector('nav.basso a[data-tab="altro"]').classList.toggle('pallino', sb.mancante);
  try { await r[1](c, ...m.slice(1)); rendiInterattive($main); }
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
  const rc = await riepilogoHome(c);
  avvisi.push(...rc.avvisi);
  const rq = await riepilogoQuote(c);
  if (rq.nMorosi) avvisi.unshift(['rosso', `${rq.nMorosi} posizioni morose per ${euroDaCent(rq.morosita)}.`, '#/morosi', 'Vedi']);
  avvisi.unshift(...avvisiSaldi(c, rc.saldi)); // conto in rosso, cassa negativa o troppo piena: sempre in cima
  if (rc.saldi.anticipi > 0) avvisi.push(['giallo', `Anticipi da rimborsarti: ${euroDaCent(rc.saldi.anticipi)}.`, '#/conti', 'Conti']);
  if (!rq.nPiani) avvisi.push(['giallo', 'Nessun piano rate: registra le quote in vigore.', '#/piani', 'Crea']);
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
      <div class="riga-titolo"><h2>${esc(c.denominazione)}</h2><button class="btn piccolo" id="h-cambia">⇄ Cambia condominio</button></div>
      <p class="tenue">${esc([c.indirizzo, c.cap, c.comune].filter(Boolean).join(', '))}</p>
      <div class="numeri">
        <a href="#/anagrafiche/unita"><b>${unita.length}</b><span>unità</span></a>
        <a href="#/anagrafiche/soggetti"><b>${soggettiC.size}</b><span>soggetti</span></a>
        <a href="#/anagrafiche/fornitori"><b>${fornitori.length}</b><span>fornitori</span></a>
      </div>
    </div>
    <div class="due-btn"><a class="btn primario grande" href="#/registra" data-modo-home="pagamento">⚡ Paga una spesa</a>
      <a class="btn primario grande" href="#/registra" data-modo-home="incasso">💶 Incassa una quota</a></div>
    <div class="numeri riepilogo-conti quattro">
      <a href="#/conti" data-filtro-conti="cassa" class="${rc.saldi.cassa < 0 ? 'negativo' : ''}"><b class="${rc.saldi.cassa < 0 ? 'rosso-t' : ''}">${euroDaCent(rc.saldi.cassa)}</b><span>in cassa</span></a>
      <a href="#/conti" data-filtro-conti="conto" class="${rc.saldi.conto < 0 ? 'negativo' : ''}"><b class="${rc.saldi.conto < 0 ? 'rosso-t' : ''}">${euroDaCent(rc.saldi.conto)}</b><span>sul conto</span></a>
      <a href="#/spese"><b>${euroDaCent(rc.daPagare)}</b><span>da pagare (${rc.nAperte})</span></a>
      <a href="#/morosi"><b class="${rq.morosita ? 'rosso-t' : ''}">${euroDaCent(rq.morosita)}</b><span>morosità</span></a>
    </div>
    <h3 class="titolo-sez">Avvisi</h3>
    ${avvisi.length ? avvisi.map(([col, txt, link, etichetta]) => `
      <div class="card avviso ${col}"><span>${esc(txt)}</span>${link ? `<a class="btn piccolo" href="${link}">${etichetta}</a>` : ''}</div>`).join('')
      : '<div class="card avviso verde">Tutto in ordine.</div>'}
  `;
  document.getElementById('h-cambia').onclick = sceltaCondominio;
  $main.querySelectorAll('[data-filtro-conti]').forEach((a) => (a.onclick = () => { stato.filtroConti = a.dataset.filtroConti; }));
  $main.querySelectorAll('[data-modo-home]').forEach((a) => (a.onclick = () => { stato.modoRegistra = a.dataset.modoHome; stato.incassoConto = null; }));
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

// Elenco dei condomini per passare da uno all'altro (dalla Home o toccando il nome in alto).
async function sceltaCondominio() {
  const tutti = (await db.tutti('condomini')).sort((a, b) => a.denominazione.localeCompare(b.denominazione));
  const corrente = (await condominioCorrente())?.id;
  const v = document.createElement('div');
  v.className = 'velo';
  v.innerHTML = `<div class="dialogo"><h3>Scegli il condominio</h3>
    ${tutti.length > 6 ? '<input type="search" class="filtro-tab" id="sc-filtro" placeholder="Cerca…">' : ''}
    <div class="lista scelta-cond">${tutti.map((x) => `<button class="voce ${x.id === corrente ? 'scelta' : ''}" data-sc="${x.id}" data-testo="${esc((x.denominazione + ' ' + (x.indirizzo || '') + ' ' + (x.comune || '')).toLowerCase())}">
      <b>${esc(x.denominazione)}</b><small>${esc([x.indirizzo, x.comune].filter(Boolean).join(', '))}</small>${x.id === corrente ? '<span class="etichetta">in uso</span>' : ''}</button>`).join('')}</div>
    <div class="azioni"><button class="btn" data-sc-nuovo>+ Nuovo condominio</button><button class="btn primario" data-sc-chiudi>Chiudi</button></div></div>`;
  v.addEventListener('click', async (e) => {
    if (e.target === v || e.target.closest('[data-sc-chiudi]')) { v.remove(); return; }
    if (e.target.closest('[data-sc-nuovo]')) { v.remove(); modificaCondominio({}); return; }
    const b = e.target.closest('[data-sc]');
    if (!b) return;
    v.remove();
    if (b.dataset.sc !== corrente) { await scegliCondominio(b.dataset.sc); toast(`Ora lavori su ${tutti.find((x) => x.id === b.dataset.sc).denominazione}`); }
    location.hash = '#/'; disegna();
  });
  v.querySelector('#sc-filtro')?.addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase().trim();
    v.querySelectorAll('[data-sc]').forEach((b) => (b.hidden = q && !b.dataset.testo.includes(q)));
  });
  document.body.appendChild(v);
}
document.getElementById('titolo-condominio').addEventListener('click', async () => { if ((await db.tutti('condomini')).length) sceltaCondominio(); });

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

const NOMI_ARCHIVI = {
  condomini: 'Condominio', unita: 'Unità', soggetti: 'Soggetto', titolarita: 'Titolarità', fornitori: 'Fornitore',
  tabelle: 'Tabella millesimale', voci: 'Voce di bilancio', spese: 'Spesa', pagamenti: 'Pagamento', movimenti: 'Movimento', allegati: 'Foto',
  piani: 'Piano rate', rate: 'Rata', incassi: 'Incasso', solleciti: 'Sollecito', bilanci: 'Bilancio',
};
const NOMI_AZIONI = { crea: 'Creato', modifica: 'Modificato', elimina: 'Eliminato', backup: 'Backup', ripristino: 'Ripristino', unione: 'Unione dati' };
const ETICHETTE = Object.fromEntries(Object.entries(SCHEMI).map(([a, sch]) => [a, Object.fromEntries(sch.filter((x) => x.k).map((x) => [x.k, x.l]))]));
const NASCOSTI = new Set(['id', 'creatoIl', 'modificatoIl', 'condominioId', 'unitaId', 'spesaId', 'allegatoId', 'voceId', 'tabellaId', 'fornitoreId', 'stornoDi', 'stornatoDa', 'pianoId', 'rataScelta', 'soggettoId']);
Object.assign(ETICHETTE, {
  spese: { data: 'Data', descrizione: 'Descrizione', imponibile: 'Imponibile', iva: 'IVA', totale: 'Totale', ritenuta: 'Ritenuta', aliquotaRitenuta: 'Aliquota ritenuta',
    gestione: 'Gestione', scadenza: 'Scadenza', codiceAvviso: 'Codice avviso', numeroDocumento: 'Numero', note: 'Note', annullata: 'Annullata', motivoAnnullamento: 'Motivo' },
  pagamenti: { data: 'Data', importo: 'Importo', metodo: 'Con quali soldi', mezzo: 'Come', note: 'Note' },
  movimenti: { data: 'Data', importo: 'Importo', tipo: 'Tipo', da: 'Da', a: 'A', descrizione: 'Descrizione' },
  voci: { nome: 'Nome', tipo: 'Gestione', percInquilino: 'Quota inquilino', attiva: 'In uso' },
  tabelle: { nome: 'Nome', criterio: 'Criterio', quote: 'Quote', note: 'Note' },
});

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
  if (Array.isArray(v)) return `elenco di ${v.length} righe`;
  if (k === 'quota' || k === 'aliquotaRitenuta' || k === 'percInquilino') return percIT(v);
  if (['totale', 'imponibile', 'iva', 'ritenuta', 'importo'].includes(k)) return euroDaCent(v);
  if (k.startsWith('quote.')) return euroDaCent(v);
  if (k === 'dataUrl') return '(foto)';
  if (k === 'soggettoId') return nomeSoggetto(sog[v]);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return dataIT(v);
  return String(v);
}

async function vistaRegistro() {
  const [righe, soggetti, unita, titolarita] = await Promise.all([db.registro(), db.tutti('soggetti'), db.tutti('unita'), db.tutti('titolarita')]);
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
    if (r.archivio === 'tabelle' || r.archivio === 'voci') return x.nome;
    if (r.archivio === 'spese') return `${x.descrizione} · ${euroDaCent(x.totale)}`;
    if (r.archivio === 'pagamenti') return `${euroDaCent(x.importo)} · ${x.metodo}`;
    if (r.archivio === 'movimenti') return `${x.tipo} · ${euroDaCent(x.importo)}`;
    if (r.archivio === 'allegati') return 'Foto ricevuta';
    if (r.archivio === 'piani') return x.nome;
    if (r.archivio === 'bilanci') return `Esercizio ${x.nome} (${x.gestione})${x.chiuso ? ' – chiuso' : ''}`;
    if (r.archivio === 'rate') return `${x.descrizione || ''} · ${nomeUnita(un[x.unitaId])} · ${euroDaCent(x.importo)}`;
    if (r.archivio === 'incassi') { const n = nomiVersante({ titolarita }, x, sog); return `${x.numeroRicevuta ? 'Ric. ' + x.numeroRicevuta + ' · ' : ''}${n ? n + ' · ' : ''}${nomeUnita(un[x.unitaId])} · ${euroDaCent(x.importo)}`; }
    if (r.archivio === 'solleciti') return `${x.livello} · ${nomeUnita(un[x.unitaId])}`;
    if (r.archivio === 'assemblee') return `Assemblea ${x.tipo || ''}${x.numeroVerbale ? ' · verbale n. ' + x.numeroVerbale : ''}${x.stato ? ' · ' + x.stato : ''}`;
    if (r.archivio === 'fondi') return `Fondo ${x.nome} · ${euroDaCent(x.importo || 0)}`;
    if (r.archivio === 'documenti') return `Documento: ${x.titolo || r.nota || ''}`;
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

function nomeFileBackup(ext, lettera = '') {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `super-condominio-${lettera ? lettera + '-' : ''}${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
}

// Prepara il file. Android non sempre accetta di condividere file .json: in quel caso si usa .txt (stesso contenuto).
function preparaFile(obj) {
  const testo = JSON.stringify(obj, null, 1);
  const json = new File([testo], nomeFileBackup('json', obj.dispositivo), { type: 'application/json' });
  if (navigator.canShare?.({ files: [json] })) return { file: json, condivisibile: true };
  const txt = new File([testo], nomeFileBackup('txt', obj.dispositivo), { type: 'text/plain' });
  if (navigator.canShare?.({ files: [txt] })) return { file: txt, condivisibile: true };
  return { file: json, condivisibile: false };
}

async function esportaBackup(modo) {
  const obj = await db.esportaTutto();
  let daScrivere = obj;
  if (await db.leggiImpostazione('backupCifrato', false)) {
    const pw = await chiediPassword(true);
    if (!pw) { toast('Backup annullato', 'ko'); return; }
    daScrivere = await cifra(obj, pw);
  }
  const { file } = preparaFile(daScrivere);
  if (modo === 'condividi') {
    try { await navigator.share({ files: [file], title: 'Dati Super condominio', text: 'Dati di Super condominio: sull\'altro dispositivo apri Backup → Unisci dati e scegli questo file.' }); }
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
  const lettera = await db.letteraDispositivo();
  const [sb, utente, protetta, prova, ultimaUnione, cifrato, pin] = await Promise.all([
    statoBackup(), db.leggiImpostazione('utente', 'Amministratore'),
    navigator.storage?.persisted ? navigator.storage.persisted() : Promise.resolve(false),
    db.esportaTutto(), db.leggiImpostazione('ultimaUnione', null), db.leggiImpostazione('backupCifrato', false), db.leggiImpostazione('pin', null),
  ]);
  const condivisibile = !!navigator.share && preparaFile(prova).condivisibile;
  const conta = Object.fromEntries(Object.entries(prova.dati).map(([k, v]) => [k, v.length]));
  const dove = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'nel telefono' : 'nel computer';
  $main.innerHTML = `
    <div class="card ${sb.mancante ? 'avviso rosso' : 'avviso verde'} colonna">
      <b>${sb.mancante ? 'Ci sono modifiche non salvate nel backup' : 'Backup aggiornato'}</b>
      <span>Ultimo backup: ${sb.ultimo ? dataOraIT(sb.ultimo) : 'mai'}</span>
      <span>Ultima modifica ai dati: ${sb.modifica ? dataOraIT(sb.modifica) : '—'}</span>
      <span>Ultima unione con l'altro dispositivo: ${ultimaUnione ? dataOraIT(ultimaUnione) : 'mai'}</span>
    </div>
    <div class="card">
      <h3>1 · Invia i dati</h3>
      <p class="tenue">Crea il file con tutti i dati (${conta.condomini} condomini, ${conta.spese || 0} spese, ${conta.incassi || 0} incassi, ${conta.allegati || 0} foto…). Vale come backup e per passare i dati all'altro dispositivo.</p>
      ${condivisibile ? '<button class="btn primario pieno" id="b-cond">Condividi (Gmail, Drive, WhatsApp…)</button>' : ''}
      <button class="btn ${condivisibile ? '' : 'primario'} pieno" id="b-scarica">Salva ${dove} (Download)</button>
      ${condivisibile ? '' : '<p class="tenue">Poi allega il file scaricato a una email.</p>'}
    </div>
    <div class="card">
      <h3>2 · Unisci dati da un altro dispositivo</h3>
      <p class="tenue">Aggiunge e aggiorna i dati con quelli del file, senza perdere quello che hai registrato qui. Prima ti mostro cosa cambia.</p>
      <label class="btn primario pieno">Scegli il file ricevuto<input type="file" id="f-unisci" accept=".json,.txt,application/json,text/plain" hidden></label>
    </div>
    <div class="card">
      <h3>Ripristino d'emergenza</h3>
      <p class="tenue">Sostituisce <b>tutti</b> i dati di questo dispositivo con quelli del file. Usalo solo per recuperare i dati, per esempio con un telefono nuovo.</p>
      <label class="btn pieno">Ripristina da un file<input type="file" id="f-rip" accept=".json,.txt,application/json,text/plain" hidden></label>
    </div>
    <div class="card">
      <h3>Impostazioni</h3>
      <label class="campo"><span>Nome di chi usa l'app (compare nel registro modifiche e firma ricevute e solleciti)</span>
        <input type="text" id="i-utente" value="${esc(utente)}"></label>
      <label class="campo"><span>Lettera di questo dispositivo (nel numero delle ricevute, es. 5/2026-${esc(lettera)})</span>
        <input type="text" id="i-lettera" maxlength="1" value="${esc(lettera)}" autocapitalize="characters"></label>
      <p class="tenue">Telefono e PC devono avere lettere diverse (di solito T e P).</p>
      <p class="tenue">Memoria protetta dal sistema: <b>${protetta ? 'sì' : 'no'}</b>${protetta ? '' : ' — installa l\'app per aumentare la protezione.'}</p>
      <p class="tenue">Versione app ${VERSIONE_APP} · dati versione ${db.VERSIONE_SCHEMA}</p>
    </div>
    <div class="card">
      <h3>Sicurezza (facoltativa)</h3>
      <label class="campo check"><input type="checkbox" id="i-cifra" ${cifrato ? 'checked' : ''}> <span>Proteggi i file di backup con una password</span></label>
      <p class="tenue">Il file inviato via email non è leggibile senza password (cifratura AES-256). Se la perdi, il file non si può più aprire.</p>
      <label class="campo check"><input type="checkbox" id="i-pin" ${pin ? 'checked' : ''}> <span>Blocca l'app con un PIN</span></label>
      <p class="tenue">Il PIN si chiede all'apertura e dopo 5 minuti in sottofondo. Protegge da sguardi indiscreti ma i dati sul dispositivo non sono cifrati: usa anche il blocco schermo del telefono. Se dimentichi il PIN puoi solo reinstallare e ripristinare un backup.</p>
    </div>`;
  document.getElementById('b-cond')?.addEventListener('click', () => esportaBackup('condividi').catch((e) => toast(e.message, 'ko')));
  document.getElementById('b-scarica').onclick = () => esportaBackup('scarica').catch((e) => toast(e.message, 'ko'));
  const iu = document.getElementById('i-utente');
  iu.onchange = async () => { await db.scriviImpostazione('utente', iu.value.trim() || 'Amministratore'); toast('Nome salvato'); };
  const il = document.getElementById('i-lettera');
  il.onchange = async () => {
    const v = il.value.trim().toUpperCase();
    if (!/^[A-Z]$/.test(v)) { toast('Usa una sola lettera, es. T o P', 'ko'); il.value = lettera; return; }
    await db.scriviImpostazione('dispositivo', v); toast('Lettera salvata'); disegna();
  };
  document.getElementById('i-cifra').onchange = async (e) => {
    await db.scriviImpostazione('backupCifrato', e.target.checked);
    toast(e.target.checked ? 'I prossimi backup chiederanno una password' : 'Backup senza password');
  };
  document.getElementById('i-pin').onchange = async (e) => {
    if (e.target.checked) {
      const ok = await conferma({ titolo: 'Imposta il PIN', testo: 'Da 4 a 8 cifre.',
        htmlExtra: '<label class="campo"><span>PIN</span><input type="password" inputmode="numeric" id="pin1"></label><label class="campo"><span>Ripeti il PIN</span><input type="password" inputmode="numeric" id="pin2"></label>', ok: 'Imposta' });
      const p1 = conferma.valori?.pin1 || '', p2 = conferma.valori?.pin2 || '';
      if (!ok || !/^\d{4,8}$/.test(p1) || p1 !== p2) { if (ok) toast(p1 !== p2 ? 'I due PIN non coincidono' : 'Il PIN deve avere da 4 a 8 cifre', 'ko'); e.target.checked = false; return; }
      const sale = nuovoSale();
      await db.scriviImpostazione('pin', { sale, impronta: await impronta(p1, sale) });
      await db.annota('impostazioni', 'PIN di blocco attivato');
      toast('PIN attivato');
    } else {
      if (!(await chiediPin('Per togliere il blocco inserisci il PIN attuale'))) { e.target.checked = true; return; }
      await db.scriviImpostazione('pin', null);
      await db.annota('impostazioni', 'PIN di blocco disattivato');
      toast('PIN disattivato');
    }
  };
  document.getElementById('f-unisci').onchange = (e) => unisci(e.target.files[0]).finally(() => (e.target.value = ''));
  document.getElementById('f-rip').onchange = (e) => ripristina(e.target.files[0]).finally(() => (e.target.value = ''));
}

const NOMI_ARCH_UNIONE = {
  condomini: 'condominio', unita: 'unità', soggetti: 'soggetto', titolarita: 'titolarità', fornitori: 'fornitore', tabelle: 'tabella',
  voci: 'voce', spese: 'spesa', pagamenti: 'pagamento', movimenti: 'movimento', allegati: 'foto', piani: 'piano rate', rate: 'rata',
  incassi: 'incasso', solleciti: 'sollecito', bilanci: 'bilancio', assemblee: 'assemblea', fondi: 'fondo', documenti: 'documento',
};
const descrUnione = (a, r) => r.denominazione || r.descrizione || r.nome || r.titolo || r.ragioneSociale || (r.cognome ? `${r.cognome} ${r.nome}` : '')
  || (r.numeroRicevuta ? 'ricevuta ' + r.numeroRicevuta : '') || (r.importo != null ? euroDaCent(r.importo) : '') || a;

// Legge un file di backup; se è protetto chiede la password.
async function leggiFileBackup(file) {
  let obj;
  try { obj = JSON.parse(await file.text()); } catch { toast('Il file non è leggibile come backup', 'ko'); return null; }
  if (obj?.cifrato) {
    const pw = await chiediPassword(false);
    if (!pw) return null;
    try { obj = await decifra(obj, pw); } catch (e) { toast(e.message, 'ko'); return null; }
  }
  return obj;
}

async function unisci(file) {
  if (!file) return;
  const obj = await leggiFileBackup(file);
  if (!obj) return;
  const errori = db.verificaBackup(obj);
  if (errori.length) { toast(errori[0], 'ko'); return; }
  const mia = await db.letteraDispositivo();
  if (obj.dispositivo && obj.dispositivo === mia) {
    const ok = await conferma({ titolo: 'File dello stesso dispositivo?', testo: `Il file è stato creato da un dispositivo con la lettera ${mia}, la stessa di questo. Se è l'altro dispositivo, cambia la lettera su uno dei due prima di registrare nuovi incassi. Continuo con l'unione?`, ok: 'Continua' });
    if (!ok) return;
  }
  const piano = await db.preparaUnione(obj);
  const c = piano.conteggi;
  if (!c.nuovi && !c.aggiornati && !c.eliminati) {
    // Nessun dato diverso: al massimo si allinea il registro modifiche, senza chiedere nulla.
    if (piano.registroNuovi.length) await db.applicaUnione(piano, '', true);
    toast('I dati sono già allineati: niente da unire');
    return;
  }
  const conflitti = piano.conflitti.slice(0, 15).map((x) => `<li>${esc(NOMI_ARCH_UNIONE[x.archivio] || x.archivio)}: ${esc(descrUnione(x.archivio, x.remoto))} – vince <b>${esc(x.vince)}</b> (modifica più recente)</li>`).join('');
  const ok = await conferma({
    titolo: 'Unire questi dati?',
    testo: `File del ${dataOraIT(obj.esportatoIl)}${obj.dispositivo ? ' dal dispositivo ' + obj.dispositivo : ''}.`,
    htmlExtra: `<ul class="riepilogo"><li>Nuovi: <b>${c.nuovi}</b></li><li>Aggiornati: <b>${c.aggiornati}</b></li><li>Eliminati: <b>${c.eliminati}</b></li>
      ${c.ignorati ? `<li>Non aggiunti perché eliminati qui: <b>${c.ignorati}</b></li>` : ''}</ul>
      ${piano.conflitti.length ? `<p><b>Modificati su entrambi i dispositivi (${piano.conflitti.length}):</b></p><ul class="riepilogo">${conflitti}</ul>` : '<p class="tenue">Nessun conflitto.</p>'}`,
    ok: 'Unisci',
  });
  if (!ok) return;
  await db.applicaUnione(piano, `Unione con file del ${dataOraIT(obj.esportatoIl)}${obj.dispositivo ? ' (' + obj.dispositivo + ')' : ''}: ${c.nuovi} nuovi, ${c.aggiornati} aggiornati, ${c.eliminati} eliminati`);
  // Controllo ricevute con lo stesso numero (possibili solo se due dispositivi hanno la stessa lettera).
  const incassi = await db.tutti('incassi');
  const visti = new Map(); const doppi = new Set();
  for (const i of incassi) {
    if (!i.numeroRicevuta || i.stornoDi) continue;
    const k = `${i.condominioId}|${i.numeroRicevuta}`;
    if (visti.has(k) && visti.get(k) !== i.id) doppi.add(i.numeroRicevuta); else visti.set(k, i.id);
  }
  stato.condominioId = null;
  toast(`Dati uniti: ${c.nuovi} nuovi, ${c.aggiornati} aggiornati, ${c.eliminati} eliminati`);
  await disegna();
  if (doppi.size) {
    await conferma({ titolo: 'Ricevute con lo stesso numero', testo: `Attenzione: ci sono ricevute con numero uguale: ${[...doppi].join(', ')}. Controlla che telefono e PC abbiano lettere diverse.`, ok: 'Ho capito' });
  }
}

async function ripristina(file) {
  if (!file) return;
  const obj = await leggiFileBackup(file);
  if (!obj) return;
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

// =============== Blocco con PIN ===============

async function chiediPin(messaggio) {
  const pin = await db.leggiImpostazione('pin', null);
  if (!pin) return true;
  const ok = await conferma({ titolo: 'PIN', testo: messaggio, htmlExtra: '<label class="campo"><span>PIN</span><input type="password" inputmode="numeric" id="pinv"></label>', ok: 'Conferma' });
  if (!ok) return false;
  if ((await impronta(conferma.valori?.pinv || '', pin.sale)) === pin.impronta) return true;
  toast('PIN errato', 'ko');
  return false;
}

let bloccata = false;
async function blocca() {
  const pin = await db.leggiImpostazione('pin', null);
  if (!pin || bloccata) return;
  bloccata = true;
  const v = document.createElement('div');
  v.className = 'blocco';
  v.innerHTML = `<div class="blocco-box"><div class="blocco-logo">🔒</div><h2>Super condominio</h2><p>Inserisci il PIN</p>
    <input type="password" inputmode="numeric" id="blocco-pin" autocomplete="off" maxlength="8"><p class="rosso-t" id="blocco-err"></p>
    <button class="btn primario pieno" id="blocco-ok">Sblocca</button></div>`;
  document.body.appendChild(v);
  const inp = v.querySelector('#blocco-pin');
  let tentativi = 0;
  const prova = async () => {
    if ((await impronta(inp.value, pin.sale)) === pin.impronta) { v.remove(); bloccata = false; return; }
    tentativi++; inp.value = '';
    v.querySelector('#blocco-err').textContent = tentativi >= 5 ? 'PIN errato. Attendi 30 secondi.' : 'PIN errato';
    if (tentativi >= 5) { inp.disabled = true; setTimeout(() => { inp.disabled = false; tentativi = 0; v.querySelector('#blocco-err').textContent = ''; inp.focus(); }, 30000); }
  };
  v.querySelector('#blocco-ok').onclick = prova;
  inp.onkeydown = (e) => { if (e.key === 'Enter') prova(); };
  setTimeout(() => inp.focus(), 50);
}
let nascostaDa = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) nascostaDa = Date.now();
  else if (nascostaDa && Date.now() - nascostaDa > 5 * 60 * 1000) blocca();
});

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
  impostaRidisegna(disegna);
  await blocca();
  await disegna();
}
avvio();
