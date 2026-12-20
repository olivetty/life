# life

**Patru minți la o masă. O întrebare. O concluzie.**

[Demo live](https://olivetty.github.io/life/) · [Cum funcționează](#cum-funcționează) · [Rulează](#rulează) · [Teste](#teste)

![life: patru minți la o masă](docs/banner.svg)

Patru oameni simpli stau la o masă rotundă și dezbat o întrebare în română. Fiecare are alt temperament, iar moderatorul deschide ședința, numește dezacordul real și încheie cu o concluzie. Îi vezi într-o cameră 3D curată, cu bule de dialog deasupra capului și transcrierea întreagă într-un panou alăturat.

Poți urmări o conversație înregistrată fără nicio cheie sau poți porni una live pe subiectul tău. Replicile live vin de la DeepSeek Flash, cu un buget de 160 de tokeni pe răspuns. Ordinea, rolurile și prompturile sunt ținute de un kernel de ședință scris în Rust și compilat în WebAssembly.

## Cele patru minți

| Nume | Rol | Ce face |
| --- | --- | --- |
| Vera | Sceptica | cere dovezi, caută presupunerile ascunse și întreabă cine răspunde |
| Milo | Constructorul | transformă ideile în mecanisme, prototipuri și compromisuri |
| Sana | Umanista | întreabă cine câștigă, cine plătește și ce se pierde |
| Orin | Moderatorul | ține discuția pe întrebare și încheie cu o concluzie |

Discuția înregistrată are ca subiect: **„Ar trebui ca agenții AI să poată lua loc la masă?”** Are trei runde și 13 replici. Poți porni alta, cu alt subiect, din fila **Live**.

## Cum funcționează

```text
main thread                         wasm kernel                       dialogue worker
Three.js, bule, butoane   <--prompt--  roluri, ordine, buget   --chat-->  DeepSeek Flash
transcriere, cheie        --reply-->   prompturi, 160 tokeni     <--text--  un singur call
```

- **Kernelul WASM** (`wasm/`) ține cele patru roluri, programul ședinței, transcriptul, bugetul și construiește mesajele pentru model. Nu cheamă modelul. Un apel `next_turn` dă vorbitorul, cererea JSON și metadatele; după răspuns, `add_message` adaugă replica în istoric.
- **Scena 3D** (`web/src/scene.js`) este construită din primitive Three.js: o masă rotundă, scaune, o cameră caldă și patru oameni simpli, cu cap, păr, ochi și brațe sprijinite pe masă. Numele și bulele sunt noduri DOM lipite de punctele din scenă cu `CSS2DRenderer`.
- **Main thread-ul** (`web/src/main.js`) redă conversația înregistrată, conduce sesiunea live, umple transcrierea și ține dialogul pentru cheie. Nu calculează prompturi și nu ține modelul.
- **Workerul de dialog** (`web/src/dialogue.worker.js`) face un singur request la rând. În dezvoltare locală trece prin proxy-ul Vite, care ține cheia. Pe un host static vorbește direct cu `api.deepseek.com`, folosind cheia introdusă în pagină.

### Bugetul și prompturile

Kernelul cere `max_tokens: 160` pentru fiecare replică și trimite `thinking: {"type":"disabled"}`. Astfel bugetul este pentru textul vizibil, nu pentru raționamentul intern al modelului. Fiecare replică are în prompt subiectul, lista de la masă, conversația de până acum, instrucțiunea pentru momentul ședinței și limita de tokeni. Cei patru trebuie să vorbească doar în română.

Conversația înregistrată din `web/src/data/demo-transcript-ro.json` a fost produsă de același kernel, cu DeepSeek Flash, prin `tools/record.mjs`. Ea se poate reda fără cheie și fără rețea.

### Cheia

- **Dezvoltare locală**: pornește Vite cu `DEEPSEEK_API_KEY` în environment. Un middleware mic din `vite.config.js` ține cheia și forwardează `/api/chat`. Browserul nu vede cheia.
- **GitHub Pages**: nu există server. Pagina cere cheia DeepSeek în tab, o ține în `sessionStorage` și o trimite doar la `api.deepseek.com`. API-ul permite cereri din browser cu CORS.
- **Fără cheie**: se poate urmări conversația înregistrată. Filă Live cere o cheie pentru a porni.

Cheia nu este în repo. Nu pune într-o pagină o cheie pe care nu o poți roti; dialogul este o comoditate pentru demo, nu o graniță de securitate.

## Rulează

Ai nevoie de Node 24, pnpm și Rust cu ținta `wasm32-unknown-unknown`. `rust-toolchain.toml` fixează toolchain-ul stable și ținta.

```bash
pnpm install
pnpm build:kernel               # construiește wasm/src -> web/public/kernel.wasm
DEEPSEEK_API_KEY=sk-... pnpm dev
```

Deschide `http://127.0.0.1:5173`. Fără cheie în environment, pagina merge în continuare: redă conversația înregistrată, iar la Live îți cere cheia în dialog.

Build de producție:

```bash
pnpm build                      # kernel wasm + Vite în dist/
pnpm preview
```

## Teste

```bash
pnpm test                                      # construiește kernel.wasm și rulează testele Node
cargo test --manifest-path wasm/Cargo.toml     # testele Rust ale kernelului
```

Testele acoperă programul ședinței (deschidere, runde, replica moderatorului, închidere), rolurile din manifest, promptul cu bugetul de 160 de tokeni, escaparea JSON și erorile. Testele Node rulează pe wasm-ul exact pe care îl încarcă pagina.

Experimentul Game of Life are testele lui separate: `pnpm test:life` și `cargo test --manifest-path sim-wasm/Cargo.toml`.

## Structura

```text
wasm/                  kernelul de ședință (Rust, cdylib)
  src/meeting.rs       roluri, program, transcript, prompturi
  src/abi.rs           interfața către wasm
web/src/
  main.js              redare, sesiune live, transcriere, dialog cheie
  scene.js             camera 3D, masa, cele patru personaje, bule
  personas.js          culori, ten, păr, locuri la masă
  kernel-core.js       încărcarea kernelului în browser și Node
  dialogue.worker.js   un request la DeepSeek Flash
  data/demo-transcript-ro.json   conversația înregistrată
web/index.html         panoul, transcrierea, dialogul cheie
tools/
  build-wasm.mjs       cargo build + copiere kernel.wasm
  test-kernel.mjs      teste Node pe wasm
  record.mjs           generează o conversație înregistrată
docs/banner.svg
.github/workflows/pages.yml
```

### Istoric

Prima variantă a proiectului a fost un Game of Life colorat, cu patru boți pe o grilă și un pas în WebAssembly. Fișierele ei sunt păstrate în `archive/game-of-life/` și în `sim-wasm/`; pagina principală nu le mai încarcă. Varianta engleză veche a mesei rotunde este în `archive/roundtable-en/`. Git păstrează tot.

## Limitări

- Personajele sunt construite din forme simple, cu animații mici. Nu sunt modele sculptate.
- Replicile live sunt generate; pot conține greșeli sau formulări neîndemânatice.
- Live are nevoie de o cheie DeepSeek. Fără cheie rămâne conversația înregistrată.
- Nu există cont, salvare sau istoric între vizite.
- Bugetul de 160 de tokeni este pentru răspuns; prompturile sunt facturate separat de API.

## Pași următori

- Un provider local WebLLM/WebGPU ca alternativă fără cheie.
- Gestică mai clară și o cameră care urmărește vorbitorul.
- Memorie separată pentru fiecare personaj.
- Export al transcrierii și subiecte salvate.
- Voci în browser, opțional.

## Credite

- [Three.js](https://threejs.org/) pentru scenă.
- [DeepSeek](https://www.deepseek.com/) pentru Flash API.
- Instrument Serif, Instrument Sans și IBM Plex Mono prin [Fontsource](https://fontsource.org/).
- John Conway pentru Game of Life, experimentul din prima variantă.

## Licență

MIT. Vezi [LICENSE](LICENSE).
