// Moduli di inserimento: descrizione dei campi, disegno, lettura e controlli.

import {
  esc, centDaTesto, controllaCodiceFiscale, controllaIBAN, controllaPartitaIVA, controllaEmail, formattaIBAN,
} from './util.js';

const CATEGORIE = ['A/1', 'A/2', 'A/3', 'A/4', 'A/5', 'A/6', 'A/7', 'A/8', 'A/9', 'A/10', 'A/11',
  'B/1', 'B/2', 'B/3', 'B/4', 'B/5', 'B/6', 'B/7', 'B/8', 'C/1', 'C/2', 'C/3', 'C/4', 'C/5', 'C/6', 'C/7',
  'D/1', 'D/2', 'D/3', 'D/4', 'D/5', 'D/6', 'D/7', 'D/8', 'D/9', 'D/10', 'E/1', 'E/9'];

export const RUOLI = ['proprietario', 'nudo proprietario', 'usufruttuario', 'inquilino'];

export const SCHEMI = {
  condomini: [
    { sezione: 'Stabile' },
    { k: 'denominazione', l: 'Denominazione', t: 'text', obbl: true },
    { k: 'indirizzo', l: 'Indirizzo', t: 'text' },
    { k: 'cap', l: 'CAP', t: 'text', inputmode: 'numeric', max: 5 },
    { k: 'comune', l: 'Comune', t: 'text' },
    { k: 'provincia', l: 'Provincia', t: 'text', max: 2, maiuscolo: true },
    { k: 'codiceFiscale', l: 'Codice fiscale', t: 'cf' },
    { sezione: 'Conto corrente condominiale' },
    { k: 'iban', l: 'IBAN', t: 'iban' },
    { k: 'banca', l: 'Banca / filiale', t: 'text' },
    { sezione: 'Dati catastali' },
    { k: 'catasto.comune', l: 'Comune catastale', t: 'text' },
    { k: 'catasto.sezione', l: 'Sezione', t: 'text' },
    { k: 'catasto.foglio', l: 'Foglio', t: 'text' },
    { k: 'catasto.particella', l: 'Particella', t: 'text' },
    { sezione: 'Esercizio e rate' },
    { k: 'meseInizioEsercizio', l: 'Mese di inizio dell\'esercizio', t: 'select', pred: 1,
      opzioni: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'].map((m, i) => [i + 1, m]) },
    { k: 'giornoScadenzaRate', l: 'Giorno di scadenza delle rate', t: 'int', pred: 10, aiuto: 'Proposto quando crei un piano rate (rate mensili di base).' },
    { k: 'sogliaCassa', l: 'Avvisami se in cassa ci sono più di (€)', t: 'euro', pred: 50000, aiuto: 'Metti 0 per non ricevere l\'avviso.' },
    { sezione: 'Registri (art. 1129 c. 2)' },
    { k: 'luogoRegistri', l: 'Dove sono custoditi i registri', t: 'text', aiuto: 'Es. Studio, Via Verdi 5, Milano' },
    { k: 'orariConsultazione', l: 'Giorni e orari di consultazione', t: 'text', aiuto: 'Es. martedì e giovedì 15–18 su appuntamento' },
    { sezione: 'Mandato' },
    { k: 'dataNomina', l: 'Data di nomina', t: 'date' },
    { k: 'scadenzaMandato', l: 'Scadenza mandato', t: 'date' },
    { k: 'note', l: 'Note', t: 'textarea' },
  ],
  unita: [
    { k: 'scala', l: 'Scala', t: 'text', maiuscolo: true },
    { k: 'piano', l: 'Piano', t: 'text', aiuto: 'Es. T, 1, 2, S1' },
    { k: 'interno', l: 'Interno', t: 'text', obbl: true },
    { k: 'categoria', l: 'Categoria catastale', t: 'select', opzioni: CATEGORIE, vuota: true },
    { k: 'descrizione', l: 'Descrizione', t: 'text', aiuto: 'Es. Appartamento, Negozio, Box' },
    { k: 'catasto.foglio', l: 'Foglio', t: 'text' },
    { k: 'catasto.particella', l: 'Particella', t: 'text' },
    { k: 'catasto.subalterno', l: 'Subalterno', t: 'text' },
    { k: 'superficie', l: 'Superficie (m²)', t: 'int' },
    { k: 'note', l: 'Note', t: 'textarea' },
  ],
  soggetti: [
    { k: 'tipo', l: 'Tipo', t: 'select', opzioni: [['fisica', 'Persona fisica'], ['giuridica', 'Società / ente']], pred: 'fisica' },
    { k: 'cognome', l: 'Cognome', t: 'text', obbl: true, se: (v) => v.tipo !== 'giuridica' },
    { k: 'nome', l: 'Nome', t: 'text', obbl: true, se: (v) => v.tipo !== 'giuridica' },
    { k: 'ragioneSociale', l: 'Ragione sociale', t: 'text', obbl: true, se: (v) => v.tipo === 'giuridica' },
    { k: 'codiceFiscale', l: 'Codice fiscale', t: 'cf' },
    { k: 'partitaIva', l: 'Partita IVA', t: 'piva', se: (v) => v.tipo === 'giuridica' },
    { k: 'residenza', l: 'Residenza o domicilio', t: 'text' },
    { sezione: 'Contatti (anagrafe condominiale, art. 1130 n. 6)' },
    { k: 'telefono', l: 'Telefono', t: 'tel' },
    { k: 'email', l: 'Email', t: 'email' },
    { k: 'pec', l: 'PEC', t: 'email' },
    { k: 'consensoDigitale', l: 'Consenso alle comunicazioni digitali', t: 'check' },
    { k: 'dataConsenso', l: 'Data del consenso', t: 'date', se: (v) => v.consensoDigitale },
    { k: 'note', l: 'Note', t: 'textarea' },
  ],
  titolarita: [
    { k: 'soggettoId', l: 'Soggetto', t: 'select', opzioni: [], obbl: true, vuota: true },
    { k: 'ruolo', l: 'Ruolo', t: 'select', opzioni: RUOLI, pred: 'proprietario' },
    { k: 'quota', l: 'Quota di possesso (%)', t: 'perc', se: (v) => v.ruolo !== 'inquilino', obbl: true, pred: 10000 },
    { k: 'dal', l: 'Dal', t: 'date' },
    { k: 'al', l: 'Al (vuoto = ancora in corso)', t: 'date' },
  ],
  fornitori: [
    { k: 'ragioneSociale', l: 'Ragione sociale / nome', t: 'text', obbl: true },
    { k: 'tipo', l: 'Tipo', t: 'select', opzioni: [['impresa', 'Impresa'], ['professionista', 'Professionista'], ['utenza', 'Utenza (luce, acqua, gas…)'], ['altro', 'Altro']], pred: 'impresa' },
    { k: 'partitaIva', l: 'Partita IVA', t: 'piva' },
    { k: 'codiceFiscale', l: 'Codice fiscale', t: 'cf' },
    { sezione: 'Fiscale' },
    { k: 'regimeFiscale', l: 'Regime fiscale', t: 'select', opzioni: [['ordinario', 'Ordinario'], ['forfettario', 'Forfettario'], ['altro', 'Altro']], pred: 'ordinario' },
    { k: 'soggettoRitenuta', l: 'Soggetto a ritenuta d\'acconto', t: 'check' },
    { k: 'aliquotaRitenuta', l: 'Aliquota ritenuta (%)', t: 'perc', obbl: true, se: (v) => v.soggettoRitenuta,
      aiuto: 'Di norma 4% per le imprese e 20% per i professionisti: verifica caso per caso.' },
    { sezione: 'Contatti e pagamenti' },
    { k: 'indirizzo', l: 'Indirizzo', t: 'text' },
    { k: 'telefono', l: 'Telefono', t: 'tel' },
    { k: 'email', l: 'Email', t: 'email' },
    { k: 'pec', l: 'PEC', t: 'email' },
    { k: 'iban', l: 'IBAN', t: 'iban' },
    { sezione: 'Contratto' },
    { k: 'contratto', l: 'Oggetto del contratto', t: 'textarea' },
    { k: 'scadenzaContratto', l: 'Scadenza contratto', t: 'date' },
    { k: 'note', l: 'Note', t: 'textarea' },
  ],
};

export const leggiPercorso = (obj, k) => k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), obj);
function scriviPercorso(obj, k, v) {
  const p = k.split('.');
  let o = obj;
  for (let i = 0; i < p.length - 1; i++) o = o[p[i]] = { ...(o[p[i]] || {}) };
  o[p[p.length - 1]] = v;
}

function valoreVisibile(c, v) {
  if (v == null) return '';
  if (c.t === 'perc' || c.t === 'euro') return (v / 100).toFixed(2).replace('.', ',');
  if (c.t === 'iban') return formattaIBAN(v);
  return v;
}

export function disegnaCampi(schema, record) {
  return schema.map((c) => {
    if (c.sezione) return `<h3 class="sez-form">${esc(c.sezione)}</h3>`;
    if (c.html) return c.html;
    let v = leggiPercorso(record, c.k);
    if (v === undefined && c.pred !== undefined) v = c.pred;
    const id = 'f_' + c.k.replace(/\./g, '_');
    const lab = `${esc(c.l)}${c.obbl ? ' *' : ''}`;
    const aiuto = c.aiuto ? `<small class="aiuto">${esc(c.aiuto)}</small>` : '';
    const attr = `id="${id}" name="${esc(c.k)}" data-tipo="${c.t}"`;
    let input;
    if (c.t === 'textarea') input = `<textarea ${attr} rows="3">${esc(v)}</textarea>`;
    else if (c.t === 'select') {
      const ops = (c.vuota ? [['', '—']] : []).concat(c.opzioni.map((o) => (Array.isArray(o) ? o : [o, o])));
      input = `<select ${attr}>${ops.map(([val, txt]) => `<option value="${esc(val)}" ${String(v ?? '') === String(val) ? 'selected' : ''}>${esc(txt)}</option>`).join('')}</select>`;
    } else if (c.t === 'check') {
      return `<label class="campo check" data-campo="${esc(c.k)}"><input type="checkbox" ${attr} ${v ? 'checked' : ''}> <span>${lab}</span></label>`;
    } else {
      const type = { date: 'date', email: 'email', tel: 'tel', datetime: 'datetime-local' }[c.t] || 'text';
      const im = c.inputmode || ({ int: 'numeric', perc: 'decimal', euro: 'decimal', piva: 'numeric' }[c.t] || '');
      const extra = `${im ? `inputmode="${im}"` : ''} ${c.max ? `maxlength="${c.max}"` : ''} ${['cf', 'iban'].includes(c.t) || c.maiuscolo ? 'autocapitalize="characters"' : ''}`;
      input = `<input type="${type}" ${attr} value="${esc(valoreVisibile(c, v))}" ${extra} autocomplete="off">`;
    }
    return `<label class="campo" data-campo="${esc(c.k)}"><span>${lab}</span>${input}${aiuto}<em class="errore" hidden></em></label>`;
  }).join('');
}

// Legge i valori dal modulo e li controlla. Restituisce { valori, errori: {campo: messaggio} }.
export function leggiCampi(schema, form, base = {}) {
  const valori = structuredClone(base);
  const errori = {};
  const grezzi = {};
  for (const c of schema) {
    if (c.sezione || c.html) continue;
    const el = form.querySelector(`[name="${CSS.escape(c.k)}"]`);
    grezzi[c.k] = c.t === 'check' ? el.checked : el.value.trim();
  }
  for (const c of schema) {
    if (c.sezione || c.html) continue;
    const g = grezzi[c.k];
    const visibile = !c.se || c.se(grezzi);
    let v;
    if (!visibile) v = c.t === 'check' ? false : (['perc', 'int', 'euro'].includes(c.t) ? null : '');
    else if (c.t === 'check') v = g;
    else if (c.t === 'int') {
      v = g === '' ? null : Number(g);
      if (g !== '' && !/^\d+$/.test(g)) errori[c.k] = 'Inserisci un numero intero';
    } else if (c.t === 'perc') {
      v = g === '' ? null : centDaTesto(g);
      if (g !== '' && (Number.isNaN(v) || v <= 0 || v > 10000)) errori[c.k] = 'Percentuale tra 0,01 e 100,00';
    } else if (c.t === 'euro') {
      v = g === '' ? null : centDaTesto(g);
      if (g !== '' && Number.isNaN(v)) errori[c.k] = 'Importo non valido (es. 1234,56)';
      else if (v != null && c.positivo && v <= 0) errori[c.k] = 'L\'importo deve essere maggiore di zero';
    } else if (c.t === 'cf') {
      v = g.toUpperCase();
      if (v && !controllaCodiceFiscale(v)) errori[c.k] = 'Codice fiscale non valido';
    } else if (c.t === 'piva') {
      v = g;
      if (v && !controllaPartitaIVA(v)) errori[c.k] = 'Partita IVA non valida';
    } else if (c.t === 'iban') {
      v = g.replace(/\s/g, '').toUpperCase();
      if (v && !controllaIBAN(v)) errori[c.k] = 'IBAN non valido';
    } else if (c.t === 'email') {
      v = g;
      if (v && !controllaEmail(v)) errori[c.k] = 'Indirizzo non valido';
    } else v = c.maiuscolo ? g.toUpperCase() : g;
    if (visibile && c.obbl && (v === '' || v == null)) errori[c.k] = 'Campo obbligatorio';
    scriviPercorso(valori, c.k, v);
  }
  return { valori, errori };
}

// Mostra/nasconde i campi condizionati e gli errori.
export function aggiornaVisibilita(schema, form) {
  const grezzi = {};
  for (const c of schema) {
    if (c.sezione || c.html) continue;
    const el = form.querySelector(`[name="${CSS.escape(c.k)}"]`);
    grezzi[c.k] = c.t === 'check' ? el.checked : el.value;
  }
  for (const c of schema) {
    if (c.sezione || c.html || !c.se) continue;
    const box = form.querySelector(`[data-campo="${CSS.escape(c.k)}"]`);
    box.hidden = !c.se(grezzi);
  }
}

export function mostraErrori(form, errori) {
  form.querySelectorAll('.errore').forEach((e) => { e.hidden = true; e.textContent = ''; });
  form.querySelectorAll('.campo').forEach((e) => e.classList.remove('ko'));
  let primo = null;
  for (const [k, msg] of Object.entries(errori)) {
    const box = form.querySelector(`[data-campo="${CSS.escape(k)}"]`);
    if (!box) continue;
    box.classList.add('ko');
    const e = box.querySelector('.errore');
    if (e) { e.textContent = msg; e.hidden = false; }
    primo ||= box;
  }
  primo?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
