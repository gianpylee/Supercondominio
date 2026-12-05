// Condominio di prova con dati inventati (codici fiscali, P.IVA e IBAN sono fittizi,
// con cifre di controllo valide solo per far funzionare le verifiche).

import { salva, salvaInsieme, tutti } from './db.js';
import { uid } from './util.js';
import { ritenutaDa, ripartisci, pesiTabella, dividiInRate, generaScadenze } from './contabilita.js';
import { creaVociStandard } from './viste-contabili.js';

const N = 'Dati di prova';

export async function caricaDatiProva() {
  const c = await salva('condomini', {
    denominazione: 'Condominio Via Roma 10',
    indirizzo: 'Via Roma 10', cap: '00100', comune: 'Comune di Esempio', provincia: 'EE',
    codiceFiscale: '97123456788',
    iban: 'IT33X9999901600000000123456', banca: 'Banca di Prova – Filiale 1',
    catasto: { comune: 'Comune di Esempio', sezione: '', foglio: '12', particella: '345' },
    dataNomina: '2026-01-15', scadenzaMandato: '2027-01-15',
    note: 'Condominio di esempio per i test.',
  }, N);

  const unitaDef = [
    ['A', 'T', '1', 'A/2', '1', 78], ['A', 'T', '2', 'A/2', '2', 65], ['A', '1', '3', 'A/2', '3', 90], ['A', '1', '4', 'A/2', '4', 72],
    ['B', 'T', '1', 'C/1', '5', 55], ['B', '1', '2', 'A/2', '6', 85], ['B', '1', '3', 'A/2', '7', 70], ['B', '2', '4', 'A/2', '8', 95],
  ];
  const u = {};
  for (const [scala, piano, interno, categoria, sub, mq] of unitaDef) {
    const r = await salva('unita', {
      condominioId: c.id, scala, piano, interno, categoria,
      catasto: { foglio: '12', particella: '345', subalterno: sub }, superficie: mq,
      descrizione: categoria === 'C/1' ? 'Negozio' : 'Appartamento', note: '',
    }, N);
    u[scala + interno] = r.id;
  }

  const sogDef = {
    rossi: ['Rossi', 'Mario', 'RSSMRA65A01X000A'], bianchi: ['Bianchi', 'Laura', 'BNCLRA70B41X000F'],
    verdi: ['Verdi', 'Giuseppe', 'VRDGPP58C12X000L'], russo: ['Russo', 'Anna', 'RSSNNA80D45X000J'],
    ferrari: ['Ferrari', 'Luca', 'FRRLCU75E10X000C'], esposito: ['Esposito', 'Giulia', 'SPSGLI82H50X000W'],
    romano: ['Romano', 'Paolo', 'RMNPLA60L15X000N'], colombo: ['Colombo', 'Sara', 'CLMSRA88M60X000H'],
    ricci: ['Ricci', 'Marco', 'RCCMRC90P20X000L'], marino: ['Marino', 'Elena', 'MRNLNE92R55X000I'],
    greco: ['Greco', 'Franco', 'GRCFNC40S10X000I'], bruno: ['Bruno', 'Chiara', 'BRNCHR68T50X000L'],
  };
  const s = {};
  let n = 0;
  for (const [k, [cognome, nome, cf]] of Object.entries(sogDef)) {
    n++;
    const digitale = n % 3 !== 0;
    const r = await salva('soggetti', {
      tipo: 'fisica', cognome, nome, ragioneSociale: '', codiceFiscale: cf, partitaIva: '',
      residenza: `Via Esempio ${n}, 00100 Comune di Esempio`,
      telefono: `333 000 00${String(n).padStart(2, '0')}`, email: `${k}@esempio.it`,
      pec: n % 4 === 0 ? `${k}@pec.esempio.it` : '',
      consensoDigitale: digitale, dataConsenso: digitale ? '2026-02-01' : '', note: '',
    }, N);
    s[k] = r.id;
  }

  const tit = [
    ['A1', 'rossi', 'proprietario', 10000, '2010-05-01', ''],
    ['A2', 'bianchi', 'proprietario', 5000, '2015-09-10', ''],
    ['A2', 'verdi', 'proprietario', 5000, '2015-09-10', ''],
    ['A3', 'russo', 'proprietario', 10000, '2012-02-20', ''],
    ['A3', 'ricci', 'inquilino', null, '2025-03-01', ''],
    ['A4', 'ferrari', 'proprietario', 10000, '2018-07-01', ''],
    ['B1', 'esposito', 'proprietario', 10000, '2016-01-15', ''],
    ['B1', 'marino', 'inquilino', null, '2024-10-01', ''],
    ['B2', 'bruno', 'nudo proprietario', 10000, '2020-04-01', ''],
    ['B2', 'greco', 'usufruttuario', 10000, '2020-04-01', ''],
    ['B3', 'romano', 'proprietario', 10000, '2008-03-12', ''],
    ['B4', 'rossi', 'proprietario', 10000, '2014-01-01', '2024-06-30'],
    ['B4', 'colombo', 'proprietario', 10000, '2024-07-01', ''],
  ];
  for (const [un, so, ruolo, quota, dal, al] of tit) {
    await salva('titolarita', { unitaId: u[un], soggettoId: s[so], ruolo, quota, dal, al }, N);
  }

  const forn = [
    ['Pulizie Splendor Srl', '01234567897', 'impresa', 'ordinario', true, 400, 'Pulizia scale settimanale', '2027-12-31'],
    ['Ascensori Alto Snc', '02345678904', 'impresa', 'ordinario', true, 400, 'Manutenzione ascensore scala A e B', '2027-03-31'],
    ['Studio Tecnico Ing. Neri', '03456789019', 'professionista', 'ordinario', true, 2000, 'Incarico verifiche strutturali', ''],
    ['Energia Esempio Spa', '04567890126', 'utenza', 'ordinario', false, null, 'Fornitura luce parti comuni', ''],
    ['Acquedotto Esempio Spa', '05678901231', 'utenza', 'ordinario', false, null, 'Fornitura acqua', ''],
  ];
  for (const [rs, piva, tipo, regime, rit, aliq, contratto, scad] of forn) {
    await salva('fornitori', {
      ragioneSociale: rs, partitaIva: piva, codiceFiscale: piva, tipo, regimeFiscale: regime,
      soggettoRitenuta: rit, aliquotaRitenuta: aliq,
      indirizzo: 'Via dei Fornitori 1, 00100 Comune di Esempio', telefono: '06 0000000',
      email: 'info@' + rs.split(' ')[0].toLowerCase() + '.it', pec: '', iban: 'IT77X9999901600000000654321',
      contratto, scadenzaContratto: scad, note: '',
    }, N);
  }
  await caricaProvaFase2(c);
  await caricaProvaFase3(c);
  return c;
}

// Fase 2: tabelle millesimali, voci, spese, pagamenti e movimenti del condominio di prova.
export async function caricaProvaFase2(c) {
  const unita = await tutti('unita', 'condominioId', c.id);
  const u = Object.fromEntries(unita.map((x) => [x.scala + x.interno, x.id]));
  const tab = (nome, valori) => ({
    id: uid(), condominioId: c.id, nome, criterio: 'millesimi', note: '',
    quote: Object.entries(valori).filter(([k]) => u[k]).map(([k, m]) => ({ unitaId: u[k], mill: m })),
  });
  const tabelle = [
    tab('Proprietà generale', { A1: 120500, A2: 98250, A3: 140000, A4: 112750, B1: 95000, B2: 135500, B3: 118000, B4: 180000 }),
    tab('Scala A', { A1: 230000, A2: 190000, A3: 315000, A4: 265000 }),
    tab('Scala B', { B1: 180000, B2: 260000, B3: 220000, B4: 340000 }),
    tab('Ascensore', { A3: 190000, A4: 160000, B2: 200000, B3: 180000, B4: 270000 }),
  ];
  await salvaInsieme(tabelle.map((record) => ({ archivio: 'tabelle', record })), N);
  await creaVociStandard(c, tabelle);
  const voci = await tutti('voci', 'condominioId', c.id);
  const V = (nome) => voci.find((v) => v.nome === nome);
  const forn = await tutti('fornitori');
  const F = (inizio) => forn.find((f) => f.ragioneSociale.startsWith(inizio));

  const ops = [];
  const spesa = (data, fornitore, voce, descrizione, { imponibile = null, iva = null, totale = null, scadenza = '', codiceAvviso = '' }, pagamenti = []) => {
    const f = fornitore ? F(fornitore) : null;
    const v = V(voce);
    const tot = totale ?? imponibile + (iva || 0);
    const rit = f?.soggettoRitenuta ? ritenutaDa(imponibile, f.aliquotaRitenuta) : 0;
    const id = uid();
    ops.push({ archivio: 'spese', record: {
      id, condominioId: c.id, data, fornitoreId: f?.id || '', voceId: v.id, tabellaId: '', descrizione, imponibile, iva, totale: tot,
      ritenuta: rit, aliquotaRitenuta: f?.soggettoRitenuta ? f.aliquotaRitenuta : null, gestione: v.tipo, scadenza, codiceAvviso, numeroDocumento: '', note: '',
    } });
    for (const [dataPag, importo, metodo, mezzo] of pagamenti) {
      ops.push({ archivio: 'pagamenti', record: { condominioId: c.id, spesaId: id, data: dataPag, importo: importo ?? tot - rit, metodo, mezzo, note: '' } });
    }
  };
  for (const [m, nomeMese] of [['01', 'gennaio'], ['02', 'febbraio'], ['03', 'marzo']]) {
    spesa(`2026-${m}-28`, 'Pulizie', 'Pulizia parti comuni', `Pulizia scale ${nomeMese} 2026`, { imponibile: 25000, iva: 5500 },
      [[`2026-${String(+m + 1).padStart(2, '0')}-10`, null, 'conto', 'Bonifico']]);
  }
  spesa('2026-06-20', 'Acquedotto', 'Acqua', 'Bolletta acqua 1° sem. 2026', { totale: 9510 }, [['2026-07-05', null, 'cassa', 'Contanti']]);
  spesa('2026-06-30', null, 'Spese bancarie e postali', 'Spese tenuta conto 1° sem.', { totale: 1250 }, [['2026-06-30', null, 'conto', 'Addebito diretto (SDD)']]);
  spesa('2026-09-05', 'Energia', 'Energia elettrica parti comuni', 'Bolletta luce lug–ago 2026', { totale: 12890 }, [['2026-09-28', null, 'anticipo', 'pagoPA / bollettino in posta']]);
  spesa('2026-07-15', 'Studio Tecnico', 'Lavori straordinari', 'Verifica strutturale balconi', { imponibile: 100000, iva: 22000 }, [['2026-08-01', null, 'conto', 'Bonifico']]);
  spesa('2026-07-31', 'Ascensori', 'Ascensore – manutenzione', 'Manutenzione ascensore 2° sem. 2026', { imponibile: 60000, iva: 13200, scadenza: '2026-09-30' },
    [['2026-09-25', 40000, 'conto', 'Bonifico']]);
  spesa('2026-10-20', 'Acquedotto', 'Acqua', 'Bolletta acqua lug–set 2026', { totale: 8745, scadenza: '2026-11-20', codiceAvviso: '302000000000874512' });
  spesa('2026-11-05', 'Energia', 'Energia elettrica parti comuni', 'Bolletta luce set–ott 2026', { totale: 14230, scadenza: '2026-12-10', codiceAvviso: '301000000012345678' });
  ops.push({ archivio: 'movimenti', record: { condominioId: c.id, tipo: 'saldoIniziale', da: 'esterno', a: 'conto', data: '2026-01-01', importo: 850000, descrizione: 'Saldo al 1° gennaio' } });
  ops.push({ archivio: 'movimenti', record: { condominioId: c.id, tipo: 'saldoIniziale', da: 'esterno', a: 'cassa', data: '2026-01-01', importo: 15000, descrizione: 'Contanti al 1° gennaio' } });
  await salvaInsieme(ops, N);
}

// Fase 3: piano rate 2026 in vigore (rate mensili), saldi pregressi e incassi con alcuni morosi.
export async function caricaProvaFase3(c) {
  const unita = await tutti('unita', 'condominioId', c.id);
  const u = Object.fromEntries(unita.map((x) => [x.scala + x.interno, x.id]));
  const tab = (await tutti('tabelle', 'condominioId', c.id)).find((t) => t.nome === 'Proprietà generale');
  if (!tab) await caricaProvaFase2(c);
  const tabella = tab || (await tutti('tabelle', 'condominioId', c.id)).find((t) => t.nome === 'Proprietà generale');
  const mesi = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  const scadenze = generaScadenze('2026-01-01', 12, 10);
  const pianoId = uid();
  const { quote } = ripartisci(600000, pesiTabella(tabella));
  const ops = [{ archivio: 'piani', record: {
    id: pianoId, condominioId: c.id, nome: 'Ordinario 2026', gestione: 'ordinaria', dal: '2026-01-01', al: '2026-12-31', nRate: 12, giorno: 10,
    metodo: 'quota', scadenze, quote: Object.fromEntries(quote), importi: {}, preventivo: [], generatoIl: new Date().toISOString(),
  } }];
  const rataDi = {};
  for (const [unitaId, annua] of quote) {
    const rr = dividiInRate(annua, 12);
    rataDi[unitaId] = rr;
    rr.forEach((importo, i) => ops.push({ archivio: 'rate', record: {
      condominioId: c.id, pianoId, unitaId, intestatario: 'proprietario', n: i + 1, scadenza: scadenze[i], importo,
      descrizione: `Ordinario 2026 – rata ${i + 1}/12 (${mesi[i]} 2026)`, descrizioneBreve: `${mesi[i]} 2026`,
    } }));
  }
  ops.push({ archivio: 'rate', record: { condominioId: c.id, pianoId: 'pregresso', unitaId: u.A4, intestatario: 'proprietario', n: 0, scadenza: '2025-12-31', importo: 15000, descrizione: 'Saldo pregresso (debito)', descrizioneBreve: 'saldo pregresso' } });
  ops.push({ archivio: 'rate', record: { condominioId: c.id, pianoId: 'pregresso', unitaId: u.B2, intestatario: 'proprietario', n: 0, scadenza: '2025-12-31', importo: -8000, descrizione: 'Saldo pregresso (credito)', descrizioneBreve: 'saldo pregresso' } });
  // Quante rate ha versato ciascuno (con bonifici trimestrali), più qualche caso particolare.
  const versate = { A1: 11, A2: 9, A3: 11, A4: 11, B1: 11, B2: 11, B3: 6, B4: 12 };
  let n = 0;
  for (const [k, nr] of Object.entries(versate)) {
    const rr = rataDi[u[k]];
    for (let i = 0; i < nr; i += 3) {
      const fino = Math.min(i + 3, nr);
      let importo = rr.slice(i, fino).reduce((s, v) => s + v, 0);
      if (k === 'B4' && fino === nr) importo += 5000; // 50 € in più: resta a credito
      const contanti = k === 'A1';
      n++;
      ops.push({ archivio: 'incassi', record: {
        condominioId: c.id, unitaId: u[k], intestatario: 'proprietario', soggettoId: null, data: scadenze[i].slice(0, 8) + '05', importo,
        metodo: contanti ? 'cassa' : 'conto', mezzo: contanti ? 'Contanti' : 'Bonifico', rataScelta: null, numeroRicevuta: `${n}/2026`, note: '',
      } });
    }
  }
  await salvaInsieme(ops, 'Dati di prova');
}
