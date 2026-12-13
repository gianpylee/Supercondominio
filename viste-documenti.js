// Documenti dell'amministratore (art. 1129 c. 2, 5, 14 c.c.), scheda amministratore (art. 71-bis disp. att., DM 140/2014)
// e fondi speciali per lavori straordinari (art. 1135 c. 1 n. 4 c.c.).

import * as db from './db.js';
import { esc, dataIT, oggi, euroDaCent, percIT } from './util.js';
import { percentualeDi, situazione } from './contabilita.js';
import { caricaQuote, bottoniInvio, collegaCopia } from './viste-quote.js';
import { stampaTesto } from './viste-assemblee.js';
import { $main, toast, conferma, apriModulo, nomeSoggetto, ridisegna } from './ui.js';

export async function datiAmministratore() {
  return (await db.leggiImpostazione('amministratore', null)) || {};
}

// ---------- Scheda amministratore ----------
export async function vistaAmministratore() {
  const a = await datiAmministratore();
  const anno = oggi().slice(0, 4);
  const ore = (a.formazione || []).filter((f) => String(f.anno) === anno).reduce((s, f) => s + (+f.ore || 0), 0);
  const polScad = a.polizzaScadenza && a.polizzaScadenza < oggi();
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <div class="card"><h2>${esc(a.nome || 'Amministratore')}</h2>
      <dl class="dati">${[['Codice fiscale', a.cf], ['Partita IVA', a.piva], ['Società', a.societa], ['Sede / domicilio', a.sede], ['Telefono', a.telefono], ['Email', a.email], ['PEC', a.pec],
        ['Polizza RC (art. 1129 c. 3)', a.polizzaCompagnia ? `${a.polizzaCompagnia} n. ${a.polizzaNumero || '—'}, massimale ${a.polizzaMassimale || '—'}, scadenza ${dataIT(a.polizzaScadenza)}` : '']]
        .filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <button class="btn pieno primario" id="am-mod">Modifica dati</button></div>
    ${polScad ? '<div class="card avviso rosso">La polizza RC risulta scaduta.</div>' : ''}
    <div class="card"><h3>Formazione periodica (DM 140/2014: almeno 15 ore all'anno)</h3>
      <p class="quadratura ${ore >= 15 ? 'ok' : 'ko'}">${anno}: ${ore} ore registrate${ore >= 15 ? ' ✓' : ` – ne mancano ${15 - ore}`}</p>
      <div class="lista">${(a.formazione || []).sort((x, y) => String(y.anno).localeCompare(String(x.anno))).map((f, i) => `<div class="voce"><b>${esc(f.anno)} · ${esc(f.ore)} ore</b><small>${esc(f.ente || '')} ${esc(f.titolo || '')}</small>
        <button class="btn piccolo rosso-t" data-elf="${i}">Togli</button></div>`).join('') || '<p class="tenue">Nessun corso registrato.</p>'}</div>
      <button class="btn pieno" id="am-corso">+ Aggiungi corso</button></div>`;
  document.getElementById('am-mod').onclick = () => apriModulo({
    titolo: 'Dati dell\'amministratore', record: a,
    schema: [
      { k: 'nome', l: 'Nome e cognome (o denominazione)', t: 'text', obbl: true }, { k: 'cf', l: 'Codice fiscale', t: 'cf' }, { k: 'piva', l: 'Partita IVA', t: 'piva' },
      { k: 'societa', l: 'Società (se l\'incarico è a una società)', t: 'text' }, { k: 'sede', l: 'Sede / domicilio', t: 'text' },
      { k: 'telefono', l: 'Telefono', t: 'tel' }, { k: 'email', l: 'Email', t: 'email' }, { k: 'pec', l: 'PEC', t: 'email' },
      { sezione: 'Polizza di responsabilità civile' }, { k: 'polizzaCompagnia', l: 'Compagnia', t: 'text' }, { k: 'polizzaNumero', l: 'Numero polizza', t: 'text' },
      { k: 'polizzaMassimale', l: 'Massimale', t: 'text' }, { k: 'polizzaScadenza', l: 'Scadenza', t: 'date' },
    ],
    onSalva: async (x) => { await db.scriviImpostazione('amministratore', x); if (x.nome) await db.scriviImpostazione('utente', x.nome); },
  });
  document.getElementById('am-corso').onclick = () => apriModulo({
    titolo: 'Corso di formazione', record: { anno },
    schema: [{ k: 'anno', l: 'Anno', t: 'text', obbl: true }, { k: 'ore', l: 'Ore', t: 'int', obbl: true }, { k: 'ente', l: 'Ente / responsabile scientifico', t: 'text' }, { k: 'titolo', l: 'Titolo', t: 'text' }],
    onSalva: (x) => db.scriviImpostazione('amministratore', { ...a, formazione: [...(a.formazione || []), x] }),
  });
  $main.querySelectorAll('[data-elf]').forEach((b) => (b.onclick = async () => {
    const f = [...(a.formazione || [])]; f.splice(+b.dataset.elf, 1);
    await db.scriviImpostazione('amministratore', { ...a, formazione: f }); ridisegna();
  }));
}

// ---------- Documenti per il condominio ----------
function testoComunicazione(c, a) {
  return `${c.denominazione}
${[c.indirizzo, c.cap, c.comune].filter(Boolean).join(' ')}${c.codiceFiscale ? ' – C.F. ' + c.codiceFiscale : ''}

COMUNICAZIONE DEI DATI DELL'AMMINISTRATORE (art. 1129, comma 2, c.c.)

Ai signori condòmini,
il sottoscritto amministratore comunica i propri dati:

- ${a.societa ? `Società: ${a.societa}\n- Legale rappresentante / amministratore: ` : 'Nome e cognome: '}${a.nome || '—'}
- Codice fiscale: ${a.cf || '—'}${a.piva ? `\n- Partita IVA: ${a.piva}` : ''}
- Sede / domicilio: ${a.sede || '—'}
- Telefono: ${a.telefono || '—'}
- Email: ${a.email || '—'}
- PEC: ${a.pec || '—'}${a.polizzaCompagnia ? `\n- Polizza RC: ${a.polizzaCompagnia} n. ${a.polizzaNumero || '—'}, massimale ${a.polizzaMassimale || '—'}` : ''}

I registri di cui all'art. 1130 nn. 6 e 7 c.c. (anagrafe condominiale, verbali delle assemblee, nomina e revoca dell'amministratore, contabilità) sono custoditi presso:
${c.luogoRegistri || a.sede || '—'}

Ogni interessato può prenderne visione e ottenerne copia firmata, previo rimborso della spesa, nei seguenti giorni e orari:
${c.orariConsultazione || '—'}

${dataIT(oggi())}
L'amministratore
${a.nome || ''}`;
}

function testoCartello(c, a) {
  return `${c.denominazione}

AMMINISTRATORE DEL CONDOMINIO
(art. 1129, comma 5, c.c.)

${a.societa ? a.societa + '\n' : ''}${a.nome || '—'}

Domicilio: ${a.sede || '—'}
Telefono: ${a.telefono || '—'}
Email: ${a.email || '—'}
PEC: ${a.pec || '—'}

Registri condominiali consultabili presso: ${c.luogoRegistri || a.sede || '—'}
Giorni e orari: ${c.orariConsultazione || '—'}`;
}

const TIPI_VOCE_COMPENSO = [['corpo', 'Annuo a corpo'], ['unita', 'Annuo per unità'], ['evento', 'A prestazione (per evento)'], ['perc', 'Percentuale sull\'importo dei lavori']];

function calcolaCompenso(p, nUnita) {
  let annuo = 0;
  for (const v of p.voci || []) {
    if (v.tipo === 'corpo') annuo += v.importo || 0;
    if (v.tipo === 'unita') annuo += (v.importo || 0) * nUnita;
  }
  const cassa = percentualeDi(annuo, p.cassa || 0);
  const iva = percentualeDi(annuo + cassa, p.iva || 0);
  return { annuo, cassa, iva, totale: annuo + cassa + iva };
}

function testoPreventivo(c, a, p, nUnita) {
  const t = calcolaCompenso(p, nUnita);
  const riga = (v) => {
    if (v.tipo === 'corpo') return `- ${v.descrizione}: ${euroDaCent(v.importo)} all'anno`;
    if (v.tipo === 'unita') return `- ${v.descrizione}: ${euroDaCent(v.importo)} per unità × ${nUnita} unità = ${euroDaCent(v.importo * nUnita)} all'anno`;
    if (v.tipo === 'evento') return `- ${v.descrizione}: ${euroDaCent(v.importo)} per ciascuna prestazione`;
    return `- ${v.descrizione}: ${percIT(v.importo)} dell'importo dei lavori`;
  };
  const gruppo = (tipi, tit) => { const r = (p.voci || []).filter((v) => tipi.includes(v.tipo)); return r.length ? `${tit}\n${r.map(riga).join('\n')}\n` : ''; };
  return `${c.denominazione}
${[c.indirizzo, c.cap, c.comune].filter(Boolean).join(' ')}

PREVENTIVO ANALITICO DEL COMPENSO DELL'AMMINISTRATORE
(art. 1129, comma 14, c.c. – da allegare alla delibera di nomina o rinnovo)

Amministratore: ${a.nome || '—'}${a.piva ? ' – P.IVA ' + a.piva : ''}${a.cf ? ' – C.F. ' + a.cf : ''}
Periodo: ${p.periodo || '—'}

${gruppo(['corpo', 'unita'], 'ATTIVITÀ ORDINARIA (compenso annuo)')}
Imponibile annuo attività ordinaria: ${euroDaCent(t.annuo)}${p.cassa ? `\nContributo cassa previdenziale ${percIT(p.cassa)}: ${euroDaCent(t.cassa)}` : ''}${p.iva ? `\nIVA ${percIT(p.iva)}: ${euroDaCent(t.iva)}` : ''}
TOTALE ANNUO ATTIVITÀ ORDINARIA: ${euroDaCent(t.totale)}

${gruppo(['evento', 'perc'], 'ATTIVITÀ STRAORDINARIE E ACCESSORIE (compensate a parte, oltre oneri di legge)')}
${p.note ? 'Note: ' + p.note + '\n' : ''}
Le attività non indicate non sono dovute. Il compenso è specificato analiticamente ai sensi dell'art. 1129, comma 14, c.c.

${dataIT(oggi())}
L'amministratore
${a.nome || ''}`;
}

export async function vistaDocumentiAmm(c) {
  const a = await datiAmministratore();
  const q = await caricaQuote(c);
  const p = c.preventivoCompenso || { periodo: '', voci: [], iva: 2200, cassa: 0, note: '' };
  const tot = calcolaCompenso(p, q.unita.length);
  const mancano = ['nome', 'cf', 'sede', 'telefono', 'pec'].filter((k) => !a[k]);
  const soggetti = [...new Map(q.elenco.flatMap((x) => x.persone).map((s) => [s.id, s])).values()];
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    ${mancano.length ? `<div class="card avviso giallo"><span>Completa i tuoi dati (${mancano.join(', ')}) nella scheda amministratore.</span><a class="btn piccolo" href="#/amministratore">Apri</a></div>` : ''}
    ${!c.luogoRegistri || !c.orariConsultazione ? `<div class="card avviso giallo"><span>Indica nella scheda del condominio dove sono i registri e gli orari di consultazione.</span><a class="btn piccolo" href="#/anagrafiche/condominio">Apri</a></div>` : ''}
    <div class="card"><h3>Comunicazione dei dati dell'amministratore (art. 1129 c. 2)</h3>
      <p class="tenue">Da inviare ai condòmini all'accettazione e a ogni rinnovo. Se manca, incompleta o inesatta è una grave irregolarità.</p>
      <button class="btn pieno" id="d-com">Vedi, invia o stampa</button></div>
    <div class="card"><h3>Cartello per l'androne (art. 1129 c. 5)</h3>
      <p class="tenue">Da affiggere all'ingresso o nel luogo di maggior uso comune.</p>
      <button class="btn pieno" id="d-cart">Stampa il cartello</button></div>
    <div class="card"><h3>Preventivo analitico del compenso (art. 1129 c. 14)</h3>
      <p class="tenue">Senza compenso specificato analiticamente la nomina è nulla. Totale annuo attività ordinaria: <b>${euroDaCent(tot.totale)}</b> (${q.unita.length} unità).</p>
      <div class="lista">${(p.voci || []).map((v, i) => `<button class="voce apribile" data-modv="${i}"><b>${esc(v.descrizione)}</b><span class="importo">${v.tipo === 'perc' ? percIT(v.importo) : euroDaCent(v.importo)}</span>
        <small>${esc(TIPI_VOCE_COMPENSO.find(([k]) => k === v.tipo)?.[1] || '')}${!v.importo ? ' · <span class="rosso-t">importo da inserire</span>' : ''}</small><span class="freccia">›</span></button>`).join('') || '<p class="tenue">Nessuna voce.</p>'}</div>
      <div class="azioni-riga"><button class="btn piccolo" id="d-voce">+ Voce</button><button class="btn piccolo" id="d-std">Voci tipo</button><button class="btn piccolo" id="d-param">Periodo, IVA, cassa</button>
        <button class="btn piccolo primario" id="d-prev">Vedi / stampa</button></div></div>`;
  const $ = (s) => $main.querySelector(s);
  const mostra = (titolo, testo, conInvio) => {
    const v = document.createElement('div');
    v.className = 'velo';
    v.innerHTML = `<div class="dialogo"><h3>${esc(titolo)}</h3><pre class="testo-msg">${esc(testo)}</pre>
      ${conInvio ? `<details><summary>Invia ai condòmini (${soggetti.length})</summary><div class="lista">${soggetti.map((s) => `<div class="voce"><b>${esc(nomeSoggetto(s))}</b>${bottoniInvio([s], `${c.denominazione} – ${titolo}`, testo)}</div>`).join('')}</div></details>` : ''}
      <div class="azioni"><button class="btn" id="st">📄 Stampa / PDF</button><button class="btn primario" data-chiudi>Chiudi</button></div></div>`;
    v.querySelector('[data-chiudi]').onclick = () => v.remove();
    v.querySelector('#st').onclick = () => stampaTesto(`${titolo} – ${c.denominazione}`, testo);
    collegaCopia(v);
    document.body.appendChild(v);
  };
  $('#d-com').onclick = () => mostra('Comunicazione dati amministratore', testoComunicazione(c, a), true);
  $('#d-cart').onclick = () => { document.body.classList.add('cartello'); stampaTesto(`Cartello amministratore – ${c.denominazione}`, testoCartello(c, a)); window.addEventListener('afterprint', () => document.body.classList.remove('cartello'), { once: true }); };
  $('#d-prev').onclick = () => mostra('Preventivo compenso amministratore', testoPreventivo(c, a, p, q.unita.length), false);
  const salvaP = (np) => db.salva('condomini', { ...c, preventivoCompenso: np }, 'Preventivo compenso');
  const voce = (i) => apriModulo({
    titolo: 'Voce del compenso', record: i == null ? { tipo: 'corpo' } : p.voci[i],
    schema: [{ k: 'descrizione', l: 'Descrizione', t: 'text', obbl: true }, { k: 'tipo', l: 'Tipo', t: 'select', opzioni: TIPI_VOCE_COMPENSO },
      { k: 'importo', l: 'Importo (€), oppure percentuale (%) se il tipo è a percentuale', t: 'euro', obbl: true, positivo: true }],
    onSalva: (x) => { const voci = [...(p.voci || [])]; if (i == null) voci.push(x); else voci[i] = x; return salvaP({ ...p, voci }); },
    onElimina: i == null ? null : async () => { const voci = [...p.voci]; voci.splice(i, 1); await salvaP({ ...p, voci }); return true; },
  });
  $('#d-voce').onclick = () => voce(null);
  $main.querySelectorAll('[data-modv]').forEach((b) => (b.onclick = () => voce(+b.dataset.modv)));
  $('#d-std').onclick = async () => {
    const std = [['Gestione ordinaria annua (contabilità, rendiconto, preventivo, assemblea ordinaria)', 'unita'], ['Assemblea straordinaria', 'evento'],
      ['Gestione lavori straordinari', 'perc'], ['Pratiche bonus edilizi e comunicazione spese detraibili', 'evento'], ['Certificazione Unica e modello 770', 'corpo'],
      ['Sollecito / diffida a condòmino moroso (a carico del moroso)', 'evento'], ['Passaggio di consegne', 'evento']];
    if (!(await conferma({ titolo: 'Aggiungere le voci tipo?', testo: 'Le aggiungo con importo da inserire: poi tocca ogni voce per scrivere l\'importo o toglierla.', ok: 'Aggiungi' }))) return;
    await salvaP({ ...p, voci: [...(p.voci || []), ...std.map(([descrizione, tipo]) => ({ descrizione, tipo, importo: 0 }))] }); ridisegna();
  };
  $('#d-param').onclick = () => apriModulo({
    titolo: 'Parametri del preventivo', record: p,
    schema: [{ k: 'periodo', l: 'Periodo (es. dal 01/01/2027 al 31/12/2027)', t: 'text' }, { k: 'cassa', l: 'Cassa previdenziale (%)', t: 'perc' }, { k: 'iva', l: 'IVA (%)', t: 'perc' }, { k: 'note', l: 'Note', t: 'textarea' }],
    onSalva: (x) => salvaP({ ...p, ...x }),
  });
}

// ---------- Fondi speciali (art. 1135 c. 1 n. 4) ----------
// Il fondo si alimenta con le rate dei piani collegati e si usa con i pagamenti delle spese collegate.
export function calcolaFondi(q, finoAl = '9999-12-31') {
  const out = [];
  for (const f of q.fondi || []) {
    const piani = new Set(q.piani.filter((p) => p.fondoId === f.id && !p.annullato).map((p) => p.id));
    const rate = q.rate.filter((r) => piani.has(r.pianoId));
    const emesso = rate.reduce((s, r) => s + r.importo, 0);
    let incassato = 0;
    for (const x of q.conti.values()) {
      const fino = x.incassi.filter((i) => i.data <= finoAl);
      const sit = situazione(x.rate, fino, finoAl);
      for (const i of fino) {
        for (const cp of sit.perFonte.get(i.id)?.coperte || []) if (rate.some((r) => r.id === cp.rataId)) incassato += cp.importo;
      }
    }
    const spese = q.spese.filter((s) => s.fondoId === f.id && !s.annullata);
    const speso = q.pagamenti.filter((p) => spese.some((s) => s.id === p.spesaId) && p.data <= finoAl).reduce((s, p) => s + p.importo, 0);
    out.push({ f, emesso, incassato, speso, saldo: incassato - speso, daRaccogliere: (f.importo || 0) - incassato, spese: spese.length });
  }
  return out;
}

export async function vistaFondi(c) {
  const q = await caricaQuote(c);
  const assemblee = (await db.tutti('assemblee', 'condominioId', c.id)).filter((a) => a.numeroVerbale);
  const calc = calcolaFondi(q);
  $main.innerHTML = `<a class="indietro" href="#/altro">‹ Altro</a>
    <p class="tenue">Per i lavori straordinari e le innovazioni l'assemblea deve costituire un fondo speciale pari all'importo dei lavori (art. 1135 c. 1 n. 4).
      Il fondo si alimenta con un piano rate straordinario collegato e si usa pagando le spese dei lavori collegate al fondo.</p>
    <div class="lista">${calc.map((x) => `<button class="voce" data-fondo="${x.f.id}"><b>${esc(x.f.nome)}</b><span class="importo">${euroDaCent(x.saldo)}</span>
      <small>Deliberato ${euroDaCent(x.f.importo || 0)} · rate emesse ${euroDaCent(x.emesso)} · incassato ${euroDaCent(x.incassato)} · speso ${euroDaCent(x.speso)}</small>
      <small>${x.daRaccogliere > 0 ? `Da raccogliere ancora ${euroDaCent(x.daRaccogliere)}` : 'Fondo interamente raccolto'}${x.emesso < (x.f.importo || 0) ? ' · <span class="rosso-t">rate emesse inferiori al deliberato</span>' : ''}</small></button>`).join('') || '<p class="tenue">Nessun fondo speciale.</p>'}</div>
    <button class="fab" id="f-nuovo" aria-label="Nuovo fondo">+</button>`;
  const modifica = (f) => apriModulo({
    titolo: f.id ? 'Fondo speciale' : 'Nuovo fondo speciale', record: f,
    schema: [
      { k: 'nome', l: 'Nome (es. Rifacimento facciata)', t: 'text', obbl: true },
      { k: 'assembleaId', l: 'Delibera (verbale)', t: 'select', vuota: true, opzioni: assemblee.map((a) => [a.id, `Verbale n. ${a.numeroVerbale} del ${dataIT(a.seduta?.data)}`]) },
      { k: 'delibera', l: 'Oppure estremi della delibera', t: 'text' },
      { k: 'importo', l: 'Importo dei lavori deliberati (€)', t: 'euro', obbl: true, positivo: true },
      { k: 'tabellaId', l: 'Tabella di riparto', t: 'select', opzioni: q.tabelle.map((t) => [t.id, t.nome]) },
      { k: 'note', l: 'Note (es. pagamenti a stato avanzamento lavori)', t: 'textarea' },
    ],
    onSalva: (x) => db.salva('fondi', { ...x, condominioId: c.id }),
    onElimina: f.id ? async () => {
      if (q.piani.some((p) => p.fondoId === f.id) || q.spese.some((s) => s.fondoId === f.id)) throw new Error('Il fondo ha piani rate o spese collegati.');
      if (!(await conferma({ titolo: 'Eliminare il fondo?', testo: f.nome, ok: 'Elimina', pericolo: true }))) return false;
      await db.elimina('fondi', f.id); return true;
    } : null,
  });
  document.getElementById('f-nuovo').onclick = () => modifica({});
  $main.querySelectorAll('[data-fondo]').forEach((b) => (b.onclick = () => modifica(q.fondi.find((f) => f.id === b.dataset.fondo))));
}

