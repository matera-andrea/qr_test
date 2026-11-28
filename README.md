# qr_test

Generatore locale di codici QR per accessi nel formato:

```text
PREFISSO + yyyyMMddHHmmss
```

Esempio: prefisso `30891` e ora locale `27/11/2026 22:16:47` producono il codice
`3089120261127221647`. Il QR contiene soltanto queste cifre: nessun separatore,
nessun fuso orario, nessun dato aggiuntivo.

qr_test è una web app statica e mobile-first, in italiano. Non ha backend, non
usa cookie, analytics o richieste di rete a runtime. Funziona da hosting statico
e, dopo il primo caricamento, anche offline come PWA installabile.

## Demo live

<https://matera-andrea.github.io/qr_test/> — pubblicata con GitHub Pages dal
branch `main` (root). Ogni push su `main` ricostruisce il sito; il service worker
può impiegare qualche minuto a propagare gli aggiornamenti perché GitHub Pages
serve `sw.js` con una cache breve.

## Come funziona il formato

- **Prefisso**: da 1 a 24 cifre, solo numeri. Gli zeri iniziali sono conservati
  (ad esempio `0891` resta `0891`). Il valore predefinito è `30891` e viene
  memorizzato in `localStorage`.
- **Timestamp**: data e ora **locali del dispositivo** nel formato
  `AAAAMMGGhhmmss` (anno a 4 cifre, mese, giorno, ore, minuti, secondi, sempre a
  due cifre). Non viene aggiunto alcun offset o suffisso di fuso orario.
- **Modalità Adesso**: il codice resta fermo per **10 secondi** (timestamp
  incluso), poi viene rigenerato con l'ora corrente. Il badge "In diretta" mostra
  il conto alla rovescia. L'azione **Fissa** congela l'istante visualizzato e
  passa alla modalità manuale.
- **Modalità Manuale**: data tramite selettore nativo e ora con campo mascherato
  `HH:MM:SS`, utile anche su iOS dove il selettore nativo delle ore spesso non
  mostra i secondi.

Il codice ha quindi una lunghezza variabile da 15 a 38 cifre (1–24 di prefisso
più 14 di timestamp).

## Funzioni

- Anteprima QR in tempo reale con prefisso evidenziato e timestamp leggibile.
- QR nero su bianco, correzione errori **M**, versione automatica, quiet zone di
  4 moduli e rendering ad alta risoluzione.
- Download **PNG 1200×1200** con sfondo bianco e nome file
  `qr_test-<prefisso>-<AAAAMMGG-HHmmss>.png`.
- Download **SVG 1200×1200** vettoriale con sfondo bianco.
- Copia del contenuto negli appunti, con fallback per contesti non sicuri.
- Condivisione nativa del PNG tramite Web Share API, mostrata solo quando il
  browser supporta davvero la condivisione di file.
- Tema chiaro/scuro con preferenza di sistema, toggle manuale persistente e
  nessun lampo di tema errato al caricamento.
- Wake Lock in modalità live (quando supportato) e pausa automatica del timer
  quando la scheda non è visibile.
- PWA installabile con manifest, icone e service worker con cache versionata.
- Nessuno storico e nessuna generazione in batch in questa versione.

## Avvio locale

Serve solo Python 3 (o qualsiasi server statico):

```bash
cd qr_test
python3 -m http.server 4173
```

Apri <http://localhost:4173>.

L'app funziona anche aprendo direttamente `index.html` da `file://`: gli script
sono classici (non moduli ES) e non ci sono fetch di risorse esterne. In quel
caso, però, service worker e installazione PWA non sono disponibili.

## Deploy statico

Pubblica la cartella così com'è su GitHub Pages, Netlify, Cloudflare Pages o un
server statico. Non c'è build da eseguire.

- Tutti i percorsi sono relativi, quindi il progetto funziona anche in una
  sottocartella (es. `https://utente.github.io/qr_test/`).
- Per il service worker e l'installazione PWA serve **HTTPS** (oppure
  `localhost`). Su `file://` l'app funziona, ma senza cache offline PWA.
- Se aggiorni i file, incrementa `CACHE_NAME` in `sw.js` per distribuire la nuova
  versione e rimuovere la cache precedente.

## Coolify

L'app è pronta per Coolify in due modi. Non servono variabili d'ambiente, volumi,
database o passaggi di build. In entrambi i casi Coolify mette l'app dietro il
suo proxy HTTPS: non pubblicare porte sull'host.

> Coolify esegue comunque i workload in container Docker. "Senza Dockerfile" qui
> significa che non devi scriverlo né gestirlo: il build pack Static genera
> l'immagine Nginx per te.

### A. Senza Dockerfile — build pack Static

È il percorso più semplice: Coolify impacchetta i file già presenti nel repository
in un'immagine Nginx.

1. Metti il progetto in un repository Git (vedi sotto).
2. In Coolify: **Project → Environment → + New → Application**, scegli il
   repository e il branch `main`.
3. Build pack: **Static**. Base Directory: `/` (i file sono nella radice).
4. Web server: **Nginx**, porta `80`.
5. In **Domains** aggiungi il dominio, ad esempio `https://qr.tuodominio.it`, e
   crea il record DNS A/AAAA verso il server Coolify. Puoi anche usare il dominio
   generato da Coolify.
6. **Deploy**. Apri il dominio e verifica QR, manifest e service worker.

Il service worker e il manifest stanno nella radice e funzionano con HTTPS. Se
dopo un aggiornamento il browser mostra ancora la versione vecchia, incrementa
`CACHE_NAME` in `sw.js` e fai un hard refresh. Per avere gli stessi header di
cache e sicurezza dell'immagine Docker, usa il percorso B.

### B. Con Dockerfile — build pack Dockerfile

Il repository include `Dockerfile` e `docker/nginx.conf`. Questa variante serve
`sw.js` con `Cache-Control: no-store`, il manifest col MIME corretto, header di
sicurezza/CSP, gzip e healthcheck.

1. Repository Git come sopra.
2. **+ New → Application** → repository; Build pack: **Dockerfile**.
3. Base Directory: `/`; Dockerfile: `/Dockerfile`; Ports Exposes: `80`.
4. **Domains**: `https://qr.tuodominio.it`; **Health Check Path**: `/`.
5. **Deploy**. Coolify costruisce l'immagine e la pubblica tramite il proxy.

### Mettere il progetto su Git

Se non è ancora in un repository:

```bash
git init -b main
git add .
git commit -m "qr_test"
git remote add origin git@github.com:TUO_UTENTE/qr_test.git
git push -u origin main
```

Per un repository privato configura in Coolify una deploy key o una GitHub App.

## Docker (test locale)

```bash
docker build -t qr_test .
docker run --rm --name qr_test -p 18080:80 qr_test
```

Apri <http://localhost:18080>. L'immagine usa Nginx, ha un healthcheck su `/`,
gzip, `Cache-Control: no-store` per `sw.js`, `no-cache` per gli altri file, MIME
`application/manifest+json` per il manifest e header CSP/security.

## Struttura

```text
.
├── index.html                  # shell dell'app, contenuti e icone SVG inline
├── css/
│   └── styles.css              # tema chiaro/scuro, layout responsive, componenti
├── js/
│   └── app.js                  # stato, mascherine, QR, export, PWA, accessibilità
├── vendor/
│   ├── qrcode-generator.js     # qrcode-generator 1.4.4 (Kazuhiko Arase)
│   └── LICENSE-qrcode-generator.txt
├── icons/
│   ├── favicon.svg
│   ├── icon-192.png
│   ├── icon-512.png
│   ├── icon-512-maskable.png
│   ├── apple-touch-icon.png
│   ├── icon.svg                # sorgente dell'icona
│   └── icon-maskable.svg       # sorgente dell'icona maskable
├── manifest.webmanifest
├── sw.js                       # precache dell'app shell e fallback offline
├── Dockerfile                  # immagine nginx per Coolify/Docker
├── docker/
│   └── nginx.conf              # cache, MIME, header di sicurezza, gzip
├── .dockerignore
└── README.md
```

## PWA e offline

Il service worker precarica l'app shell (HTML, CSS, JS, vendor, manifest e
icone). Le richieste GET same-origin sono servite cache-first. Se una navigazione
non è disponibile in cache e la rete non risponde, l'app viene reindirizzata alla
radice del suo scope (es. `/` o `/qr_test/`), così i percorsi relativi di CSS, JS e
icone restano validi. Se anche la shell manca, viene mostrato un messaggio di
offline. All'attivazione le cache con prefisso `qr_test-` diverse da quella
corrente vengono eliminate.

Dopo il primo caricamento completo su HTTP(S), una ricarica offline funziona. Se
stai modificando i file, fai attenzione alla cache del service worker: usa una
finestra in incognito, disregistra il worker o incrementa la versione della
cache. Nel percorso Docker, nginx serve `sw.js` con `no-store` e il manifest con
il MIME corretto; nel percorso Static di Coolify questo dipende dalla
configurazione Nginx generata.

## Crediti e licenza

La generazione QR usa
[`qrcode-generator` 1.4.4](https://github.com/kazuhikoarase/qrcode-generator) di
Kazuhiko Arase, distribuito con licenza MIT. Il testo della licenza è in
[`vendor/LICENSE-qrcode-generator.txt`](vendor/LICENSE-qrcode-generator.txt).

Il resto dell'app è codice vanilla HTML/CSS/JS senza dipendenze di runtime,
font esterni o librerie di icone.

## Avvertenza di sicurezza

qr_test **genera soltanto il formato** di un codice di accesso. Non autentica
l'accesso, non firma il contenuto e non garantisce che un sistema lo accetti.

Un timestamp leggibile e un prefisso non sono un meccanismo di sicurezza: chi
conosce il formato può generare lo stesso codice. Sistemi di accesso reali
devono verificare autenticità, validità temporale, autorizzazione e protezione
dal replay sul server. Usa questo strumento esclusivamente su sistemi tuoi o per
cui hai un'autorizzazione esplicita.
