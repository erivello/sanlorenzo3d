# Pipeline di acquisizione → splat (Mac M2)

```
captures/<video>.mp4
  └─ 01_extract_frames.sh → data/<scena>/input/*.jpg
  └─ 02_sfm.sh            → data/<scena>/colmap/{images,sparse/0}   (COLMAP)
  └─ 03_train.sh          → data/<scena>/train/*.ply                 (Brush)
  └─ 04_compress.sh       → apps/web/public/splats/<scena>.sog       (splat-transform)
```

## Setup una tantum

```bash
brew install ffmpeg colmap
```

**Brush** (training Gaussian Splatting in Metal), testato con la **0.3.0**:

```bash
V=0.3.0; F=brush-app-aarch64-apple-darwin.tar.xz
curl -LO https://github.com/ArthurBrussee/brush/releases/download/v$V/$F
curl -LO https://github.com/ArthurBrussee/brush/releases/download/v$V/$F.sha256
shasum -a 256 -c $F.sha256          # deve dire OK
mkdir -p ~/.local/opt/brush-$V ~/.local/bin && tar -xJf $F -C ~/.local/opt/brush-$V --strip-components 1
ln -sf ~/.local/opt/brush-$V/brush_app ~/.local/bin/brush   # ~/.local/bin deve essere nel PATH
brush --version
```

(oppure imposta `BRUSH=/percorso/brush`). `03_train.sh` passa gli argomenti extra così come sono
(`brush --help` per l'elenco); di suo limita gli splat a 2 milioni (`--max-splats` per cambiarlo).
`--with-viewer` apre una finestra per seguire il training dal vivo.

**Python per gli script** (`select_sharp.py` in `01_extract_frames.sh`, `clean_splat.py` in `04_compress.sh`):
un ambiente in `data/venv` (git-ignored), usato in automatico da `04_compress.sh`:

```bash
python3 -m venv data/venv && data/venv/bin/pip install numpy pillow
```

Per `01_extract_frames.sh` passalo con `PYTHON=data/venv/bin/python`. Senza numpy/Pillow i fotogrammi
vengono estratti senza selezione e lo splat compresso senza pulizia.

**Vocabolario COLMAP** per riconoscere luoghi rivisti (anche fra video diversi), letto da `02_sfm.sh`:

```bash
mkdir -p data/colmap && curl -L -o data/colmap/vocab_tree_faiss_flickr100K_words32K.bin \
  https://github.com/colmap/colmap/releases/download/3.11.1/vocab_tree_faiss_flickr100K_words32K.bin
```

La compressione usa `npx @playcanvas/splat-transform` (nessuna installazione, serve Node ≥ 18) e scrive
**SOG v2**: Spark 2.4 mostra i SOG v3 slavati e sfocati. Prima di comprimere `clean_splat.py` toglie gli
splat quasi invisibili, quelli enormi e semitrasparenti (la "nebbia" davanti alla camera) e quelli lontani
dalla zona ripresa (`CLEAN=0` per saltare).

**Fotogrammi lattiginosi** (lente sporca, controluce): il training trasforma il velo in nebbia 3D.
`dehaze.py` toglie il velo dai fotogrammi già allineati, poi si allena una scena nuova con le stesse pose:

```bash
data/venv/bin/python pipeline/dehaze.py data/<scena>/colmap/images /tmp/prova --preview <file>.jpg   # anteprima
mkdir -p data/<scena>d/colmap && cp -R data/<scena>/colmap/sparse data/<scena>d/colmap/
data/venv/bin/python pipeline/dehaze.py data/<scena>/colmap/images data/<scena>d/colmap/images
pipeline/03_train.sh <scena>d
```

Meglio comunque pulire la lente prima di riprendere.

Pulizia manuale dei "floaters" (opzionale ma consigliata): https://superspl.at/editor
— apri il `.ply` di training, elimina il rumore, esporta `.ply` e rilancia `04_compress.sh`.

## Come riprendere (Redmi Note 12 Pro)

- Video **4K 30fps**, modalità Pro: **esposizione, ISO, messa a fuoco e bilanciamento del bianco bloccati**.
- Cammina lentamente (≈ 1 passo ogni 2 s), niente rotazioni rapide sul posto.
- 3 giri a quote diverse (bassa, petto, braccia alzate); camera verso il centro, poi un giro verso le pareti.
- Dettagli (altare, pale, affreschi): passate ravvicinate dedicate, ad arco, sovrapposte con il giro generale.
- Evita controluce delle finestre; meglio giornata nuvolosa. Chiesa vuota, niente persone in movimento.
- Prima prova consigliata: **solo un altare laterale o la facciata**, 1–2 minuti di video.

## Esecuzione

```bash
pipeline/01_extract_frames.sh captures/altare.mp4 altare      # FPS=2, SHARP=3 (il più nitido ogni 3)
# più video della stessa scena: pipeline/01_extract_frames.sh captures/a.mp4 captures/b.mp4 altare
pipeline/02_sfm.sh altare                                     # MAPPER=global per il mapper globale (più veloce)
pipeline/03_train.sh altare                                   # lungo: lancialo e vai a prendere un caffè
pipeline/04_compress.sh altare
# in apps/web/.env.local aggiungi (non sovrascrivere il file: contiene le chiavi):
#   VITE_SPLAT_URL=/splats/altare.sog
#   VITE_INTERIOR_POSE=px,py,pz,tx,ty,tz   (vista di "Entra in chiesa": tasto P nel viewer stampa la posa)
#   VITE_INTERIOR_BOUNDS=…                 (la camera resta dentro: data/venv/bin/python pipeline/interior_bounds.py data/altare/colmap/sparse/0)
npm run dev
```

Controlli di qualità dopo `02_sfm.sh`: lo script stampa immagini registrate / estratte.
Sotto ~80% registrate → probabilmente il problema è il video (mosso, esposizione variabile, poca sovrapposizione).
