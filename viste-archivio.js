// Archivio documenti del condominio (art. 1130 n. 8 e 1130-bis c.c.: conservazione 10 anni)
// e passaggio di consegne (art. 1129 c. 8 c.c.): verbale di consegna e pacchetto dati del solo condominio.

import * as db from './db.js';
import { esc, dataIT, oggi, euroDaCent } from './util.js';
import { saldiConti, nettoDaPagare } from './contabilita.js';
import { caricaQuote } from './viste-quote.js';
import { calcolaFondi, datiAmministratore } from './viste-documenti.js';
import { stampaTesto } from './viste-assemblee.js';
import { cifra } from './sicurezza.js';
import { stato, $main, toast, conferma, apriModulo, nomeUnita, ridisegna, campoRicerca, collegaRicerca } from './ui.js';

export const CATEGORIE_DOC = ['Regolamento e tabelle', 'Verbali e delibere', 'Contratti', 'Polizze assicurative', 'Certificazioni e verifiche impianti',
  'Documenti tecnici e catastali', 'Fatture e giustificativi', 'Corrispondenza', 'Pratiche legali', 'Bonus edilizi', 'Privacy', 'Altro'];
const MAX_MB = 10;
const piu10anni = (d) => `${+d.slice(0, 4) + 10}${d.slice(4)}`;
const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export async function vistaArchivio(c) {
  const docs = (await db.tutti('documenti', 'condominioId', c.id)).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  const tot = docs.reduce((s, d) => s + (d.dimensione || 0), 0);
  const scaduti = docs.filter((d) => d.conservaFino && d.conservaFino < oggi());
  const perCat = {};
  for (const d of docs) (perCat[d.categoria || 'Altro'] ||= []).push(d);
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <p class="tenue">Documenti della gestione e dello stato tecnico-amministrativo dell'edificio. Le scritture e i giustificativi si conservano per 10 anni (art. 1130-bis c.c.).
      ${docs.length} documenti, ${kb(tot)}: restano su questo dispositivo e finiscono nel file di backup.</p>
    ${scaduti.length ? `<div class="card avviso giallo">${scaduti.length} documenti hanno superato il periodo di conservazione e possono essere scartati.</div>` : ''}
    <label class="btn primario pieno">+ Aggiungi documento (PDF, foto, file)<input type="file" id="ar-file" hidden></label>
    ${campoRicerca('archivio', 'Cerca titolo, categoria, note…')}
    <div id="ar-lista">${CATEGORIE_DOC.filter((k) => perCat[k]).map((k) => `<h3 class="titolo-sez">${esc(k)} (${perCat[k].length})</h3>
      <div class="lista">${perCat[k].map((d) => `<button class="voce apribile" data-doc="${d.id}" data-testo="${esc([d.titolo, d.categoria, d.note, d.nomeFile].join(' ').toLowerCase())}">
        <b>${esc(d.titolo)}</b><small>${dataIT(d.data)} · ${esc(d.nomeFile || '')} · ${kb(d.dimensione || 0)}</small>
        <small class="${d.conservaFino && d.conservaFino < oggi() ? 'rosso-t' : 'tenue'}">Conservare fino al ${dataIT(d.conservaFino)}</small><span class="freccia">›</span></button>`).join('')}</div>`).join('') || '<p class="tenue">Archivio vuoto.</p>'}</div>`;
  collegaRicerca($main, 'archivio', (q) => $main.querySelectorAll('[data-doc]').forEach((v) => (v.hidden = q && !v.dataset.testo.includes(q))));
  document.getElementById('ar-file').onchange = (e) => nuovoDocumento(c, e.target.files[0]).finally(() => (e.target.value = ''));
  $main.querySelectorAll('[data-doc]').forEach((b) => (b.onclick = () => schedaDocumento(c, docs.find((d) => d.id === b.dataset.doc))));
}

function leggiFile(file) {
  return new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(file); });
}

async function nuovoDocumento(c, file) {
  if (!file) return;
  if (file.size > MAX_MB * 1048576) { toast(`File troppo grande: massimo ${MAX_MB} MB`, 'ko'); return; }
  if (file.size > 2 * 1048576 && !(await conferma({ titolo: 'File pesante', testo: `Il file pesa ${kb(file.size)}: occupa spazio sul dispositivo e rende più pesante il backup. Continuare?`, ok: 'Continua' }))) return;
  const dataUrl = await leggiFile(file);
  const d = oggi();
  apriModulo({
    titolo: 'Nuovo documento', record: { titolo: file.name.replace(/\.[^.]+$/, ''), categoria: 'Altro', data: d, conservaFino: piu10anni(d) },
    extraTesta: `<p class="tenue">${esc(file.name)} · ${kb(file.size)}</p>`,
    schema: [
      { k: 'titolo', l: 'Titolo', t: 'text', obbl: true }, { k: 'categoria', l: 'Categoria', t: 'select', opzioni: CATEGORIE_DOC },
      { k: 'data', l: 'Data del documento', t: 'date', obbl: true }, { k: 'conservaFino', l: 'Conservare fino al', t: 'date', aiuto: 'Proposta: 10 anni dalla data del documento.' },
      { k: 'note', l: 'Note', t: 'textarea' },
    ],
    onSalva: (x) => db.salva('documenti', { ...x, conservaFino: x.conservaFino || piu10anni(x.data), condominioId: c.id, nomeFile: file.name, mime: file.type, dimensione: file.size, dataUrl }, `Documento: ${x.titolo}`),
  });
}

function apriFile(d) {
  const [testa, dati] = d.dataUrl.split(',');
  const bin = atob(dati);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([u8], { type: d.mime || testa.slice(5, testa.indexOf(';')) }));
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.download = d.nomeFile || d.titolo;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function schedaDocumento(c, d) {
  apriModulo({
    titolo: 'Documento', record: d,
    extraTesta: `<div class="card piccola"><b>${esc(d.nomeFile || '')}</b> · ${kb(d.dimensione || 0)}<br><button type="button" class="btn piccolo primario" id="ar-apri">Apri / scarica</button></div>`,
    schema: [
      { k: 'titolo', l: 'Titolo', t: 'text', obbl: true }, { k: 'categoria', l: 'Categoria', t: 'select', opzioni: CATEGORIE_DOC },
      { k: 'data', l: 'Data del documento', t: 'date', obbl: true }, { k: 'conservaFino', l: 'Conservare fino al', t: 'date' }, { k: 'note', l: 'Note', t: 'textarea' },
    ],
    onSalva: (x) => db.salva('documenti', x),
    onElimina: async () => {
      const ok = await conferma({
        titolo: 'Eliminare il documento?',
        testo: d.conservaFino && d.conservaFino >= oggi() ? `Attenzione: va conservato fino al ${dataIT(d.conservaFino)} (art. 1130-bis c.c.).` : 'Il periodo di conservazione è terminato.',
        ok: 'Elimina', pericolo: true,
      });
      if (!ok) return false;
      await db.elimina('documenti', d.id, 'Scarto documento'); toast('Documento eliminato'); return true;
    },
  });
  setTimeout(() => document.getElementById('ar-apri')?.addEventListener('click', () => apriFile(d)), 50);
}

// ---------- Passaggio di consegne ----------
// Pacchetto con i soli dati di un condominio (stesso formato del backup: chi subentra lo importa con "Unisci").
export async function pacchettoCondominio(c) {
  const tutto = await db.esportaTutto();
  const D = tutto.dati;
  const unita = D.unita.filter((u) => u.condominioId === c.id);
  const idU = new Set(unita.map((u) => u.id));
  const titolarita = D.titolarita.filter((t) => idU.has(t.unitaId));
  const idS = new Set(titolarita.map((t) => t.soggettoId));
  const perCond = (a) => (D[a] || []).filter((r) => r.condominioId === c.id);
  const spese = perCond('spese');
  const idF = new Set(spese.map((s) => s.fornitoreId).filter(Boolean));
  const dati = {
    condomini: [c], unita, titolarita, soggetti: D.soggetti.filter((s) => idS.has(s.id)), fornitori: D.fornitori.filter((f) => idF.has(f.id)),
    tabelle: perCond('tabelle'), voci: perCond('voci'), spese, pagamenti: perCond('pagamenti'), movimenti: perCond('movimenti'), allegati: perCond('allegati'),
    piani: perCond('piani'), rate: perCond('rate'), incassi: perCond('incassi'), solleciti: perCond('solleciti'), bilanci: perCond('bilanci'),
    assemblee: perCond('assemblee'), fondi: perCond('fondi'), documenti: perCond('documenti'), impostazioni: [],
  };
  const ids = new Set(Object.values(dati).flat().map((r) => r.id).filter(Boolean));
  dati.registro = D.registro.filter((r) => r.recordId && ids.has(r.recordId));
  return { ...tutto, pacchetto: c.denominazione, dati };
}

export async function vistaConsegne(c) {
  const q = await caricaQuote(c);
  const a = await datiAmministratore();
  const al = stato.consegneData || oggi();
  const [assemblee, documenti] = await Promise.all([db.tutti('assemblee', 'condominioId', c.id), db.tutti('documenti', 'condominioId', c.id)]);
  const saldi = saldiConti(q.movimenti.filter((m) => m.data <= al), q.pagamenti.filter((p) => p.data <= al), q.incassi.filter((i) => i.data <= al));
  const debiti = q.spese.filter((s) => !s.annullata && (s.dataBilancio || s.data) <= al).map((s) => ({ s, res: nettoDaPagare(s) - q.pagamenti.filter((p) => p.spesaId === s.id && p.data <= al).reduce((t, p) => t + p.importo, 0) })).filter((x) => x.res > 0);
  const morosi = q.elenco.filter((x) => x.sit.scaduto > 0);
  const ritOperate = q.spese.filter((s) => !s.annullata).reduce((t, s) => t + (s.ritenuta || 0), 0);
  const f24 = q.movimenti.filter((m) => m.tipo === 'f24').reduce((t, m) => t + m.importo, 0);
  const fondi = calcolaFondi(q, al);
  const perCat = {};
  for (const d of documenti) perCat[d.categoria || 'Altro'] = (perCat[d.categoria || 'Altro'] || 0) + 1;
  const verbali = assemblee.filter((x) => x.numeroVerbale).length;
  const contratti = q.fornitori.filter((f) => f.contratto && (!f.scadenzaContratto || f.scadenzaContratto >= al));
  const testo = `${c.denominazione}
${[c.indirizzo, c.cap, c.comune].filter(Boolean).join(' ')}${c.codiceFiscale ? ' – C.F. ' + c.codiceFiscale : ''}

VERBALE DI PASSAGGIO DI CONSEGNE (art. 1129, comma 8, c.c.)

In data ${dataIT(al)} l'amministratore uscente ${a.nome || '__________'} consegna al nuovo amministratore ${stato.consegneSubentrante || '__________'} la documentazione del condominio e i dati seguenti.

1. REGISTRI (art. 1130 nn. 6 e 7 c.c.)
- Registro di anagrafe condominiale: ${q.unita.length} unità, ${new Set(q.titolarita.map((t) => t.soggettoId)).size} soggetti
- Registro dei verbali delle assemblee: ${verbali} verbali trascritti
- Registro di contabilità: movimenti dal ${dataIT([...q.incassi, ...q.pagamenti].map((x) => x.data).sort()[0] || al)} al ${dataIT(al)}
- Tabelle millesimali: ${q.tabelle.map((t) => t.nome).join(', ') || 'nessuna'}

2. SITUAZIONE CONTABILE AL ${dataIT(al)}
- Saldo cassa contanti: ${euroDaCent(saldi.cassa)}
- Saldo contabile conto condominiale${c.iban ? ' (IBAN ' + c.iban + ')' : ''}: ${euroDaCent(saldi.conto)}
- Debiti verso fornitori: ${euroDaCent(debiti.reduce((t, x) => t + x.res, 0))}${debiti.length ? '\n' + debiti.map((x) => `  · ${x.s.descrizione} – ${euroDaCent(x.res)}`).join('\n') : ''}
- Anticipi dell'amministratore da rimborsare: ${euroDaCent(saldi.anticipi)}
- Crediti verso condòmini morosi: ${euroDaCent(morosi.reduce((t, x) => t + x.sit.scaduto, 0))}${morosi.length ? '\n' + morosi.map((x) => `  · ${nomeUnita(x.unita)} – ${euroDaCent(x.sit.scaduto)}${x.solleciti.length ? ' (solleciti inviati: ' + x.solleciti.length + ')' : ''}`).join('\n') : ''}
${fondi.map((x) => `- Fondo speciale "${x.f.nome}": disponibile ${euroDaCent(x.saldo)}`).join('\n') || '- Nessun fondo speciale'}

3. POSIZIONE FISCALE
- Ritenute d'acconto operate: ${euroDaCent(ritOperate)}; versate con F24: ${euroDaCent(f24)}; da verificare/versare: ${euroDaCent(ritOperate - f24)}
- Da verificare: Certificazioni Uniche e modello 770 dell'anno, comunicazione delle spese detraibili, variazione del rappresentante (modello AA5/6).

4. CONTRATTI IN CORSO
${contratti.map((f) => `- ${f.ragioneSociale}: ${f.contratto}${f.scadenzaContratto ? ' (scadenza ' + dataIT(f.scadenzaContratto) + ')' : ''}`).join('\n') || '- Nessuno registrato'}

5. DOCUMENTI CONSEGNATI
${Object.entries(perCat).map(([k, n]) => `- ${k}: ${n}`).join('\n') || '- Nessun documento in archivio'}
- Pacchetto dati informatico del condominio (file "Super condominio")
- Altro (chiavi, codici, credenziali): ______________________________

6. PRATICHE E QUESTIONI PENDENTI
- ______________________________

L'amministratore uscente ____________________     Il nuovo amministratore ____________________`;

  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <p class="tenue">Alla cessazione dell'incarico l'amministratore consegna tutta la documentazione ed esegue le attività urgenti (art. 1129 c. 8).</p>
    <div class="card"><div class="due"><label>Data della consegna<input type="date" id="pc-data" value="${al}"></label>
      <label>Nuovo amministratore<input id="pc-sub" value="${esc(stato.consegneSubentrante || '')}"></label></div></div>
    <div class="card"><h3>Verbale di consegna</h3><pre class="testo-msg">${esc(testo)}</pre>
      <button class="btn pieno" id="pc-stampa">📄 Stampa / PDF</button></div>
    <div class="card"><h3>Pacchetto dati del condominio</h3>
      <p class="tenue">Contiene solo i dati di questo condominio. Chi subentra lo carica nella sua app con Backup → "Unisci dati". Puoi proteggerlo con una password.</p>
      <label class="campo check"><input type="checkbox" id="pc-cifra"> <span>Proteggi con password</span></label>
      <button class="btn primario pieno" id="pc-esporta">Crea il pacchetto</button></div>`;
  const $ = (s) => $main.querySelector(s);
  $('#pc-data').onchange = (e) => { stato.consegneData = e.target.value; ridisegna(); };
  $('#pc-sub').onchange = (e) => { stato.consegneSubentrante = e.target.value; ridisegna(); };
  $('#pc-stampa').onclick = () => stampaTesto(`Verbale di consegna – ${c.denominazione}`, testo);
  $('#pc-esporta').onclick = async () => {
    let obj = await pacchettoCondominio(c);
    if ($('#pc-cifra').checked) {
      const pw = await chiediPassword(true);
      if (!pw) return;
      obj = await cifra(obj, pw);
    }
    const nome = `Consegne ${c.denominazione} ${al}`.replace(/[^\p{L}\p{N} ._-]/gu, '');
    const file = new File([JSON.stringify(obj)], nome + '.json', { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file); link.download = file.name;
    document.body.appendChild(link); link.click(); link.remove();
    await db.annota('backup', `Pacchetto consegne: ${file.name}`);
    toast('Pacchetto creato');
  };
}

// Chiede una password (due volte se nuova). Restituisce la password o null.
export async function chiediPassword(nuova) {
  const ok = await conferma({
    titolo: nuova ? 'Password del file' : 'File protetto da password',
    testo: nuova ? 'Scegli una password di almeno 8 caratteri. Senza password il file non si può aprire: conservala con cura.' : 'Inserisci la password usata per creare il file.',
    htmlExtra: `<label class="campo"><span>Password</span><input type="password" id="pw1" autocomplete="new-password"></label>${nuova ? '<label class="campo"><span>Ripeti la password</span><input type="password" id="pw2" autocomplete="new-password"></label>' : ''}`,
    ok: 'Conferma',
  });
  if (!ok) return null;
  const p1 = conferma.valori?.pw1 || '', p2 = conferma.valori?.pw2 || '';
  if (nuova && p1.length < 8) { toast('La password deve avere almeno 8 caratteri', 'ko'); return null; }
  if (nuova && p1 !== p2) { toast('Le due password non coincidono', 'ko'); return null; }
  return p1 || null;
}
