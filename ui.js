// Funzioni di interfaccia condivise tra le schermate.
import * as db from './db.js';
import { esc, oggi, percIT } from './util.js';
import { disegnaCampi, leggiCampi, aggiornaVisibilita, mostraErrori } from './forms.js';

// La funzione che ridisegna la schermata corrente viene registrata da app.js.
let _ridisegna = async () => {};
export const impostaRidisegna = (f) => { _ridisegna = f; };
export const ridisegna = () => _ridisegna();

export const stato = { condominioId: null, ricerca: {} };
export const $main = document.getElementById('main');
export const $titolo = document.getElementById('titolo-condominio');

// =============== Utilità di interfaccia ===============

export function toast(msg, tipo = 'ok') {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const t = document.createElement('div');
  t.className = `toast ${tipo}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('via'), 2600);
  setTimeout(() => t.remove(), 3100);
}

// Finestra di conferma (sostituisce window.confirm).
export function conferma({ titolo, testo, ok = 'Conferma', pericolo = false, htmlExtra = '' }) {
  return new Promise((risolvi) => {
    const d = document.createElement('div');
    d.className = 'velo';
    d.innerHTML = `<div class="dialogo" role="dialog" aria-modal="true">
      <h3>${esc(titolo)}</h3><p>${esc(testo)}</p>${htmlExtra}
      <div class="azioni"><button class="btn" data-r="0">Annulla</button>
      <button class="btn ${pericolo ? 'rosso' : 'primario'}" data-r="1">${esc(ok)}</button></div></div>`;
    d.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]');
      if (r) {
        // I valori di eventuali campi nel dialogo restano leggibili in conferma.valori.
        conferma.valori = Object.fromEntries([...d.querySelectorAll('input, select, textarea')].map((i) => [i.id, i.value]));
        d.remove(); risolvi(r.dataset.r === '1');
      }
    });
    document.body.appendChild(d);
  });
}

// Modulo a tutto schermo per creare/modificare un record.
export function apriModulo({ titolo, schema, record = {}, controlli, onSalva, onElimina, extraTesta = '', alCambio }) {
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
  form.addEventListener('change', (e) => { aggiornaVisibilita(schema, form); if (alCambio) alCambio(form, e); });
  form.addEventListener('submit', (e) => { e.preventDefault(); salva(); });
  const chiudi = () => { s.remove(); document.body.classList.remove('bloccato'); };
  async function salva() {
    const { valori, errori } = leggiCampi(schema, form, record);
    Object.assign(errori, controlli ? await controlli(valori) : {});
    if (Object.keys(errori).length) { mostraErrori(form, errori); toast('Controlla i campi evidenziati', 'ko'); return; }
    try { await onSalva(valori); chiudi(); toast('Salvato'); await ridisegna(); }
    catch (err) { toast(err.message || 'Errore nel salvataggio', 'ko'); }
  }
  s.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'annulla') chiudi();
    else if (a === 'salva') salva();
    else if (a === 'elimina') {
      try { if (await onElimina()) { chiudi(); await ridisegna(); } }
      catch (err) { toast(err.message, 'ko'); }
    }
  });
  document.body.appendChild(s);
  document.body.classList.add('bloccato');
  return { foglio: s, chiudi };
}

export const nomeSoggetto = (s) => (s ? (s.tipo === 'giuridica' ? s.ragioneSociale : `${s.cognome} ${s.nome}`) : '(soggetto eliminato)');
// Etichetta dell'unità: prima il piano, poi l'interno (es. "Scala A · Piano 1 · Int. 3").
export const nomeUnita = (u) => (u ? `${u.scala ? 'Scala ' + u.scala + ' · ' : ''}${u.piano ? 'Piano ' + u.piano + ' · ' : ''}Int. ${u.interno}` : '(unità eliminata)');
export const attiva = (t) => (!t.dal || t.dal <= oggi()) && (!t.al || t.al >= oggi());
export const ordinaUnita = (a, b) => (a.scala || '').localeCompare(b.scala || '') || (a.interno || '').localeCompare(b.interno || '', 'it', { numeric: true });

// Controllo quote: proprietà (piena + nuda) e usufrutto devono fare 100% ciascuno.
export function controlloQuote(titolaritaAttive) {
  const somma = (ruoli) => titolaritaAttive.filter((t) => ruoli.includes(t.ruolo)).reduce((s, t) => s + (t.quota || 0), 0);
  const prop = somma(['proprietario', 'nudo proprietario']);
  const usu = somma(['usufruttuario']);
  const msg = [];
  if (prop === 0) msg.push('Nessun proprietario registrato');
  else if (prop !== 10000) msg.push(`Quote di proprietà: ${percIT(prop)} (devono fare 100,00 %)`);
  if (usu > 0 && usu !== 10000) msg.push(`Quote di usufrutto: ${percIT(usu)} (devono fare 100,00 %)`);
  return msg;
}

export async function condominioCorrente() {
  const tutti = await db.tutti('condomini');
  if (!tutti.length) { stato.condominioId = null; return null; }
  if (!stato.condominioId) stato.condominioId = await db.leggiImpostazione('condominioCorrente');
  let c = tutti.find((x) => x.id === stato.condominioId);
  if (!c) { c = tutti.sort((a, b) => a.denominazione.localeCompare(b.denominazione))[0]; await scegliCondominio(c.id); }
  return c;
}
export async function scegliCondominio(id) {
  stato.condominioId = id;
  await db.scriviImpostazione('condominioCorrente', id);
}

// Stato del backup: c'è qualcosa non ancora salvato?
export async function statoBackup() {
  const ultimo = await db.leggiImpostazione('ultimoBackup');
  const modifica = await db.ultimaModificaDati();
  const mancante = !!modifica && (!ultimo || modifica > ultimo);
  return { ultimo, modifica, mancante };
}


export function righeDati(coppie) {
  return `<dl class="dati">${coppie.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
}

export function campoRicerca(chiave, segnaposto) {
  return `<input type="search" class="ricerca" data-ricerca="${chiave}" placeholder="${esc(segnaposto)}" value="${esc(stato.ricerca[chiave] || '')}">`;
}

export function collegaRicerca($c, chiave, filtra) {
  const i = $c.querySelector(`[data-ricerca="${chiave}"]`);
  i.oninput = () => { stato.ricerca[chiave] = i.value; filtra(i.value.toLowerCase().trim()); };
  filtra((stato.ricerca[chiave] || '').toLowerCase().trim());
}
