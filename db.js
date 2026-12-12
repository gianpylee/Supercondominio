// Livello dati. Oggi salva nella memoria del telefono (IndexedDB);
// domani questo file verrà sostituito da una versione che parla con Supabase,
// senza toccare schermate e calcoli.

import { uid, oraISO } from './util.js';

const NOME_DB = 'super-condominio';
const VERSIONE_DB = 5;
export const VERSIONE_SCHEMA = 5;

// Archivi dati e loro indici.
export const ARCHIVI = {
  condomini: [],
  unita: ['condominioId'],
  soggetti: [],
  titolarita: ['unitaId', 'soggettoId'],
  fornitori: [],
  // fase 2
  tabelle: ['condominioId'],
  voci: ['condominioId'],
  spese: ['condominioId', 'fornitoreId'],
  pagamenti: ['condominioId', 'spesaId'],
  movimenti: ['condominioId'],
  allegati: ['condominioId'],
  // fase 3
  piani: ['condominioId'],
  rate: ['condominioId', 'pianoId', 'unitaId'],
  incassi: ['condominioId', 'unitaId'],
  solleciti: ['condominioId', 'unitaId'],
  // bilancio
  bilanci: ['condominioId'],
  // assemblee, fondi speciali, archivio documenti
  assemblee: ['condominioId'],
  fondi: ['condominioId'],
  documenti: ['condominioId'],
};
// Archivi di cui nel registro si annota solo l'evento, non il contenuto (es. foto).
const SENZA_CONTENUTO_NEL_REGISTRO = new Set(['allegati', 'documenti']);
const ARCHIVI_SISTEMA = ['registro', 'impostazioni'];

let dbPromessa = null;

function apri() {
  if (dbPromessa) return dbPromessa;
  dbPromessa = new Promise((ok, ko) => {
    const req = indexedDB.open(NOME_DB, VERSIONE_DB);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [nome, indici] of Object.entries(ARCHIVI)) {
        if (!db.objectStoreNames.contains(nome)) {
          const st = db.createObjectStore(nome, { keyPath: 'id' });
          indici.forEach((i) => st.createIndex(i, i));
        }
      }
      if (!db.objectStoreNames.contains('registro')) {
        const r = db.createObjectStore('registro', { keyPath: 'id' });
        r.createIndex('ts', 'ts');
      }
      if (!db.objectStoreNames.contains('impostazioni')) db.createObjectStore('impostazioni', { keyPath: 'chiave' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Se una versione più nuova dell'app (es. in un'altra finestra) deve aggiornare i dati, chiudo e ricarico.
      db.onversionchange = () => { db.close(); location.reload(); };
      ok(db);
    };
    req.onerror = () => ko(req.error);
    req.onblocked = () => {
      const m = document.getElementById('main');
      if (m) m.innerHTML = '<div class="card avviso giallo">Aggiornamento dei dati in corso: chiudi le altre finestre di Super condominio aperte (anche l\'app installata) e ricarica questa pagina.</div>';
    };
  });
  return dbPromessa;
}

const promessa = (req) => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });
const fine = (tx) => new Promise((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error || new Error('Operazione annullata')); });

// Chiede al telefono di non cancellare i dati per liberare spazio.
export async function chiediMemoriaPermanente() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch (_) { /* non supportato */ }
  return false;
}

export async function tutti(archivio, indice, valore) {
  const db = await apri();
  const st = db.transaction(archivio).objectStore(archivio);
  return promessa(indice ? st.index(indice).getAll(valore) : st.getAll());
}

export async function leggi(archivio, id) {
  const db = await apri();
  return promessa(db.transaction(archivio).objectStore(archivio).get(id));
}

async function utenteCorrente(db) {
  const r = await promessa(db.transaction('impostazioni').objectStore('impostazioni').get('utente'));
  return r?.valore || 'Amministratore';
}

// Crea o modifica un record e scrive nella stessa operazione la riga del registro modifiche.
export async function salva(archivio, record, nota = '') {
  const db = await apri();
  const utente = await utenteCorrente(db);
  const tx = db.transaction([archivio, 'registro'], 'readwrite');
  const st = tx.objectStore(archivio);
  const ora = oraISO();
  const nuovo = { ...record };
  let prima = null;
  if (nuovo.id) prima = (await promessa(st.get(nuovo.id))) || null;
  else nuovo.id = uid();
  nuovo.creatoIl = prima?.creatoIl || ora;
  nuovo.modificatoIl = ora;
  st.put(nuovo);
  tx.objectStore('registro').put({
    id: uid(), ts: ora, utente, azione: prima ? 'modifica' : 'crea', archivio, recordId: nuovo.id,
    prima: SENZA_CONTENUTO_NEL_REGISTRO.has(archivio) ? null : prima,
    dopo: SENZA_CONTENUTO_NEL_REGISTRO.has(archivio) ? { id: nuovo.id, titolo: nuovo.titolo || '' } : nuovo, nota,
  });
  await fine(tx);
  return nuovo;
}

export async function elimina(archivio, id, nota = '') {
  const db = await apri();
  const utente = await utenteCorrente(db);
  const tx = db.transaction([archivio, 'registro'], 'readwrite');
  const st = tx.objectStore(archivio);
  const prima = await promessa(st.get(id));
  if (!prima) { tx.abort(); throw new Error('Record non trovato'); }
  st.delete(id);
  tx.objectStore('registro').put({ id: uid(), ts: oraISO(), utente, azione: 'elimina', archivio, recordId: id,
    prima: SENZA_CONTENUTO_NEL_REGISTRO.has(archivio) ? { id, titolo: prima.titolo || '' } : prima, dopo: null, nota });
  await fine(tx);
}

// Annota nel registro un evento senza dati (es. backup, ripristino).
export async function annota(azione, nota) {
  const db = await apri();
  const utente = await utenteCorrente(db);
  const tx = db.transaction('registro', 'readwrite');
  tx.objectStore('registro').put({ id: uid(), ts: oraISO(), utente, azione, archivio: null, recordId: null, prima: null, dopo: null, nota });
  await fine(tx);
}

export async function registro() {
  const righe = await tutti('registro');
  return righe.sort((a, b) => (a.ts < b.ts ? 1 : -1));
}

// Impostazioni semplici chiave/valore (non entrano nel registro).
export async function leggiImpostazione(chiave, predefinito = null) {
  const db = await apri();
  const r = await promessa(db.transaction('impostazioni').objectStore('impostazioni').get(chiave));
  return r ? r.valore : predefinito;
}
export async function scriviImpostazione(chiave, valore) {
  const db = await apri();
  const tx = db.transaction('impostazioni', 'readwrite');
  tx.objectStore('impostazioni').put({ chiave, valore });
  await fine(tx);
}

// Data dell'ultima modifica ai dati (esclusi gli eventi di backup).
export async function ultimaModificaDati() {
  const righe = await tutti('registro');
  let max = null;
  for (const r of righe) if (!['backup', 'ripristino'].includes(r.azione) && (!max || r.ts > max)) max = r.ts;
  return max;
}

// ---------- Backup ----------
export async function esportaTutto() {
  const dati = {};
  for (const a of [...Object.keys(ARCHIVI), ...ARCHIVI_SISTEMA]) dati[a] = await tutti(a);
  return { app: 'Super condominio', versioneSchema: VERSIONE_SCHEMA, esportatoIl: oraISO(), dispositivo: await leggiImpostazione('dispositivo', ''), dati };
}

export function verificaBackup(obj) {
  const errori = [];
  if (!obj || obj.app !== 'Super condominio') errori.push('Il file non è un backup di Super condominio.');
  else {
    if (obj.versioneSchema > VERSIONE_SCHEMA) errori.push('Il backup è stato creato da una versione più recente dell\'app.');
    // Le sezioni nate in versioni successive possono mancare nei backup più vecchi.
    const base = ['condomini', 'unita', 'soggetti', 'titolarita', 'fornitori', ...ARCHIVI_SISTEMA];
    for (const a of base) if (!Array.isArray(obj.dati?.[a])) errori.push(`Manca la sezione "${a}".`);
  }
  return errori;
}

// Sostituisce tutti i dati con quelli del backup, in un'unica operazione: o va tutto o niente.
export async function sostituisciTutto(obj) {
  const db = await apri();
  const lettera = await leggiImpostazione('dispositivo', null); // la lettera resta quella di questo dispositivo
  const nomi = [...Object.keys(ARCHIVI), ...ARCHIVI_SISTEMA];
  const tx = db.transaction(nomi, 'readwrite');
  for (const a of nomi) {
    const st = tx.objectStore(a);
    st.clear();
    for (const r of obj.dati[a] || []) if (!(a === 'impostazioni' && r.chiave === 'dispositivo')) st.put(r);
  }
  if (lettera) tx.objectStore('impostazioni').put({ chiave: 'dispositivo', valore: lettera });
  await fine(tx);
}

// Salva più record in un'unica operazione (o tutti o nessuno), ognuno con la sua riga di registro.
// operazioni: [{ archivio, record }] oppure [{ archivio, elimina: id }]
export async function salvaInsieme(operazioni, nota = '') {
  const db = await apri();
  const utente = await utenteCorrente(db);
  const nomi = [...new Set(operazioni.map((o) => o.archivio)), 'registro'];
  const tx = db.transaction(nomi, 'readwrite');
  const ora = oraISO();
  const risultati = [];
  for (const { archivio, record, elimina: daEliminare } of operazioni) {
    const st = tx.objectStore(archivio);
    if (daEliminare) {
      const prima = await promessa(st.get(daEliminare));
      if (!prima) continue;
      st.delete(daEliminare);
      tx.objectStore('registro').put({ id: uid(), ts: ora, utente, azione: 'elimina', archivio, recordId: daEliminare, prima, dopo: null, nota });
      continue;
    }
    const nuovo = { ...record };
    let prima = null;
    if (nuovo.id) prima = (await promessa(st.get(nuovo.id))) || null;
    else nuovo.id = uid();
    nuovo.creatoIl = prima?.creatoIl || ora;
    nuovo.modificatoIl = ora;
    st.put(nuovo);
    const leggero = SENZA_CONTENUTO_NEL_REGISTRO.has(archivio);
    tx.objectStore('registro').put({
      id: uid(), ts: ora, utente, azione: prima ? 'modifica' : 'crea', archivio, recordId: nuovo.id,
      prima: leggero ? null : prima, dopo: leggero ? { id: nuovo.id } : nuovo, nota,
    });
    risultati.push(nuovo);
  }
  await fine(tx);
  return risultati;
}

// =============== Unione dati tra dispositivi ===============
// Confronta un backup di un altro dispositivo con i dati di questo, record per record.
// Regole: i record nuovi si aggiungono; se un record esiste su entrambi vince la modifica più recente;
// un record eliminato su un dispositivo (dal registro modifiche) viene eliminato anche sull'altro;
// registro e foto si uniscono senza doppioni; le impostazioni restano quelle di ogni dispositivo.
export async function preparaUnione(obj) {
  // Riferimento per riconoscere i conflitti: l'ultima unione, oppure (la prima volta) l'ultimo invio dei dati da qui.
  const ultimaUnione = (await leggiImpostazione('ultimaUnione', null)) || (await leggiImpostazione('ultimoBackup', null));
  const regLocale = await tutti('registro');
  const regRemoto = obj.dati.registro || [];
  const idReg = new Set(regLocale.map((r) => r.id));
  const registroNuovi = regRemoto.filter((r) => !idReg.has(r.id));
  // Ultima eliminazione nota per ogni record, da entrambi i registri.
  const elim = new Map();
  for (const r of [...regLocale, ...regRemoto]) {
    if (r.azione === 'elimina' && r.recordId && (!elim.has(r.recordId) || r.ts > elim.get(r.recordId))) elim.set(r.recordId, r.ts);
  }
  const piano = { archivi: {}, registroNuovi, conflitti: [], conteggi: { nuovi: 0, aggiornati: 0, eliminati: 0, ignorati: 0 } };
  const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const a of Object.keys(ARCHIVI)) {
    const locali = new Map((await tutti(a)).map((r) => [r.id, r]));
    const remoti = obj.dati[a] || [];
    const idRemoti = new Set(remoti.map((r) => r.id));
    const op = { aggiungi: [], aggiorna: [], elimina: [] };
    for (const r of remoti) {
      const l = locali.get(r.id);
      const tsElim = elim.get(r.id);
      if (!l) {
        if (tsElim && tsElim >= (r.modificatoIl || '')) { piano.conteggi.ignorati++; continue; }
        op.aggiungi.push(r); piano.conteggi.nuovi++; continue;
      }
      if (uguali(l, r)) continue;
      if ((r.modificatoIl || '') > (l.modificatoIl || '')) {
        op.aggiorna.push(r); piano.conteggi.aggiornati++;
        if (ultimaUnione && (l.modificatoIl || '') > ultimaUnione) piano.conflitti.push({ archivio: a, vince: 'altro dispositivo', locale: l, remoto: r });
      } else if (ultimaUnione && (r.modificatoIl || '') > ultimaUnione) {
        piano.conflitti.push({ archivio: a, vince: 'questo dispositivo', locale: l, remoto: r });
      }
    }
    for (const [id, l] of locali) {
      if (idRemoti.has(id)) continue;
      const tsElim = elim.get(id);
      if (tsElim && tsElim >= (l.modificatoIl || '')) { op.elimina.push(id); piano.conteggi.eliminati++; }
    }
    piano.archivi[a] = op;
  }
  return piano;
}

export async function applicaUnione(piano, nota, silenziosa = false) {
  const db = await apri();
  const utente = await utenteCorrente(db);
  const nomi = [...Object.keys(piano.archivi), 'registro', 'impostazioni'];
  const tx = db.transaction(nomi, 'readwrite');
  for (const [a, op] of Object.entries(piano.archivi)) {
    const st = tx.objectStore(a);
    for (const r of [...op.aggiungi, ...op.aggiorna]) st.put(r);
    for (const id of op.elimina) st.delete(id);
  }
  const reg = tx.objectStore('registro');
  for (const r of piano.registroNuovi) reg.put(r);
  const ora = oraISO();
  if (!silenziosa) reg.put({ id: uid(), ts: ora, utente, azione: 'unione', archivio: null, recordId: null, prima: null, dopo: null, nota });
  tx.objectStore('impostazioni').put({ chiave: 'ultimaUnione', valore: ora });
  await fine(tx);
}

// Lettera del dispositivo, usata nel numero delle ricevute (es. 5/2026-T).
export async function letteraDispositivo() {
  let l = await leggiImpostazione('dispositivo', null);
  if (!l) {
    l = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'T' : 'P';
    await scriviImpostazione('dispositivo', l);
  }
  return l;
}
