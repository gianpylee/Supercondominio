# Super condominio – fasi 1, 2 e 3 (v0.5.1)

Gestionale per amministratori di condominio, utilizzabile dal telefono (PWA).
In questa fase i dati restano solo sul telefono (IndexedDB) e si salvano con il backup a richiesta.

## Contenuto della fase 1
- Anagrafiche: condominio, unità, soggetti (con titolarità e storico), fornitori
- Controlli: codice fiscale, partita IVA, IBAN, email, quote di proprietà al 100%, doppioni
- Registro modifiche non cancellabile (chi, quando, valore prima e dopo)
- Backup a richiesta (condividi o salva) e ripristino con anteprima
- Avviso quando ci sono modifiche non salvate in un backup
- Condominio di prova "Condominio Via Roma 10" con dati inventati

## Contenuto della fase 2
- Tabelle millesimali (millesimi o parti uguali) con controllo a 1000,000
- Voci di bilancio da elenco standard modificabile, con tabella e quota inquilino (vuota = tutto al proprietario)
- Spese con imponibile, IVA, ritenuta d'acconto calcolata, scadenza, codice avviso pagoPA
- Pagamenti da conto condominiale, anticipo dell'amministratore o cassa; storno invece di cancellazione
- Registra al volo: foto, lettura QR pagoPA (offline) o del testo (serve internet), abbinamento alla spesa
- Conti: cassa, conto, anticipi da rimborsare; versamenti, prelievi, rimborsi, saldi iniziali
- Riparto per unità al centesimo (metodo dei resti maggiori) con differenza residua visibile

## Contenuto della fase 3
- Piani rate (mensili di base): A quota annua per unità, B importo di ogni rata, C calcolo da preventivo per voce
- Rate uguali con i centesimi di differenza sull'ultima rata
- Saldi pregressi (debito/credito di partenza) per unità
- Incasso al volo: il versamento copre prima la rata scaduta più vecchia; l'avanzo resta a credito
- Ricevuta numerata come messaggio WhatsApp o email
- Estratto conto per condòmino, elenco morosi, solleciti (1°, 2°, diffida) con storico

## Bilancio consuntivo (v0.5.1)
- Altro → Bilancio: per esercizio e gestione (ordinaria/straordinaria)
- Riepilogo finanziario, consuntivo per voce vs preventivo, stato di riparto, registro, nota sintetica, quadrature
- Spese e incassi entrano nell'esercizio della loro data reale, oppure della "data di bilancio" se compilata
- Rendiconto sintetico: entrate, uscite e saldi + scheda per condòmino (riparto per voce e saldi), stampabile e inviabile
- Prospetto condòmini × spese (per voce, apribili), versato e da versare, con o senza riporto
- Prima nota con saldo progressivo, entrate e uscite per categoria con %, quadratura con banca e cassa
- Conti: "Altra entrata" (interessi, rimborsi) e "Versamento F24" (uscita non ripartita)
- Esportazione PDF ed Excel per ogni sezione del bilancio, oppure di tutto insieme; Excel anche per il rendiconto sintetico
- Chiusura esercizio: conguaglio per unità = quota a consuntivo − rate emesse, riportato negli estratti conto

## Scambio dati tra telefono e PC (v0.5.1)
- Backup → "Invia i dati": crea il file (Condividi su Gmail dal telefono, Salva e allega dal PC)
- Backup → "Unisci dati da un altro dispositivo": aggiunge i nuovi, tiene la modifica più recente, propaga le eliminazioni
- Ricevute numerate con la lettera del dispositivo (es. 5/2026-T e 5/2026-P)
- "Ripristino d'emergenza" sostituisce tutto: solo per recuperare i dati

## Pubblicare su GitHub Pages
1. Crea su GitHub un nuovo repository, per esempio `super-condominio`.
2. Tocca "uploading an existing file", seleziona tutti i 22 file di questa cartella e premi "Commit changes".
3. Vai in Settings → Pages e scegli Branch `main`, cartella `/ (root)`, poi Save.
4. Dopo un paio di minuti l'app è su `https://TUO-UTENTE.github.io/super-condominio/`.

## Installarla su Android
Apri l'indirizzo con Chrome → menu ⋮ → "Aggiungi a schermata Home" (o "Installa app").

## Aggiornare l'app
Quando carichi file nuovi, cambia il numero `VERSIONE` in `sw.js`.
Il telefono mostrerà "Nuova versione disponibile – tocca per aggiornare". I dati non vengono toccati.

## Struttura (tutti i file nella stessa cartella)
- `index.html`, `app.css` – interfaccia
- `app.js` – avvio, home, anagrafiche, registro, backup
- `ui.js` – funzioni di interfaccia condivise
- `viste-contabili.js` – tabelle, voci, spese, pagamenti, conti, riparto, Registra al volo
- `contabilita.js` – calcoli (riparto, ritenuta, saldi, abbinamenti)
- `viste-bilancio.js` – bilancio consuntivo e chiusura esercizio
- `esporta.js`, `xlsx.mini.min.js` – esportazione Excel (libreria SheetJS, licenza Apache 2.0) e PDF
- `viste-quote.js` – piani rate, incassi, estratti conto, morosi e solleciti
- `scanner.js`, `jsqr.js` – lettura foto, QR code e testo
- `forms.js` – campi dei moduli e controlli
- `db.js` – salvataggio dati (sarà sostituito da Supabase in futuro)
- `util.js` – date, importi in centesimi, verifiche CF/P.IVA/IBAN
- `seed.js` – dati di prova
- `sw.js`, `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `maskable-512.png` – installazione e funzionamento offline
