// Livello dati. Oggi salva nella memoria del telefono (IndexedDB);
// domani questo file verrà sostituito da una versione che parla con Supabase,
// senza toccare schermate e calcoli.

import { uid, oraISO } from './util.js';

const NOME_DB = 'super-condominio';
const VERSIONE_DB = 3;
export const VERSIONE_SCHEMA = 3;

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
};
// Archivi di cui nel registro si annota solo l'evento, non il contenuto (es. foto).
const SENZA_CONTENUTO_NEL_REGISTRO = new Set(['allegati']);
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
    req.onsuccess = () => ok(req.result);
    req.onerror = () => ko(req.error);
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
    dopo: SENZA_CONTENUTO_NEL_REGISTRO.has(archivio) ? { id: nuovo.id } : nuovo, nota,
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
  tx.objectStore('registro').put({ id: uid(), ts: oraISO(), utente, azione: 'elimina', archivio, recordId: id, prima, dopo: null, nota });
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
  for (const r of righe) if (r.azione !== 'backup' && r.azione !== 'ripristino' && (!max || r.ts > max)) max = r.ts;
  return max;
}

// ---------- Backup ----------
export async function esportaTutto() {
  const dati = {};
  for (const a of [...Object.keys(ARCHIVI), ...ARCHIVI_SISTEMA]) dati[a] = await tutti(a);
  return { app: 'Super condominio', versioneSchema: VERSIONE_SCHEMA, esportatoIl: oraISO(), dati };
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
  const nomi = [...Object.keys(ARCHIVI), ...ARCHIVI_SISTEMA];
  const tx = db.transaction(nomi, 'readwrite');
  for (const a of nomi) {
    const st = tx.objectStore(a);
    st.clear();
    for (const r of obj.dati[a] || []) st.put(r);
  }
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
