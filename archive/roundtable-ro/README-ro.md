# life

**Patru minți la o masă. O întrebare. O concluzie.**

[Demo live](https://olivetty.github.io/life/) · [Cum funcționează](#cum-funcționează) · [Rulează](#rulează) · [Teste](#teste)

![life: patru minți la o masă](docs/banner.svg)

Patru oameni simpli stau la o masă rotundă și dezbat o întrebare în română. Fiecare are alt temperament, iar moderatorul deschide ședința, numește dezacordul real și încheie cu o concluzie. Îi vezi într-o cameră 3D curată, cu bule de dialog deasupra capului și transcrierea întreagă într-un panou alăturat.

Poți urmări o conversație înregistrată fără nicio cheie sau poți porni una live pe subiectul tău. Live are două motoare: DeepSeek Flash, prin API, în română, sau Gemma 3 1B local, în browser, pe WebGPU, în engleză. Fiecare personaj are o voce diferită, iar evenimentele surpriză schimbă mersul discuției. Ordinea, rolurile și bugetul sunt ținute de un kernel de ședință scris în Rust și compilat în WebAssembly.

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
main thread                         wasm kernel
Three.js, bule, butoane   <--prompt--  roluri, ordine, buget, 160 tokeni
transcriere, motor        --reply-->   prompturi, stare ședinței
        |
        +-- dialogue.worker.js  -> DeepSeek Flash (română, API sau BYOK)
        +-- webllm.worker.js    -> Gemma 3 1B (engleză, WebGPU, local)
```

- **Kernelul WASM** (`wasm/`) ține cele patru roluri, programul ședinței, transcriptul, bugetul și construiește mesajele pentru model. Nu cheamă modelul. Un apel `next_turn` dă vorbitorul, cererea JSON și metadatele; după răspuns, `add_message` adaugă replica în istoric.
- **Scena 3D** (`web/src/scene.js`) este construită din primitive Three.js: o masă rotundă, scaune, o cameră caldă și patru oameni simpli, cu cap, păr, ochi și brațe sprijinite pe masă. Numele și bulele sunt noduri DOM lipite de punctele din scenă cu `CSS2DRenderer`.
- **Main thread-ul** (`web/src/main.js`) redă conversația înregistrată, conduce sesiunea live, alege motorul, umple transcrierea, ține dialogul pentru cheie, arată vocile și trage evenimente surpriză. Pentru modul local rescrie promptul într-o formă scurtă, în engleză.
- **Workerul DeepSeek** (`web/src/dialogue.worker.js`) face un singur request la rând. În dezvoltare locală trece prin proxy-ul Vite, care ține cheia. Pe un host static vorbește direct cu `api.deepseek.com`, folosind cheia introdusă în pagină.
- **Workerul local** (`web/src/webllm.worker.js`) rulează WebLLM în afara firului principal. Un singur model Gemma 3 1B este încărcat o dată și joacă pe rând cele patru roluri, cu prompturi și istoric separate.

### Bugetul și prompturile

Kernelul cere `max_tokens: 160` pentru fiecare replică și trimite `thinking: {"type":"disabled"}`. Astfel bugetul este pentru textul vizibil, nu pentru raționamentul intern al modelului. Fiecare replică are în prompt subiectul, lista de la masă, conversația de până acum, instrucțiunea pentru momentul ședinței și limita de tokeni. Pentru DeepSeek, prompturile și replica sunt în română. Pentru Gemma 3 local, promptul este mai scurt și în engleză, iar replica iese în engleză. Plafonul este o limită, nu o țintă: modelul local a produs replici de 20-40 de tokeni când răspunsul scurt era suficient.

Conversația înregistrată din `web/src/data/demo-transcript-ro.json` a fost produsă de același kernel, cu DeepSeek Flash, prin `tools/record.mjs`. Ea se poate reda fără cheie și fără rețea.

### Vocea

Conversațiile pot fi citite cu **Web Speech API** (`speechSynthesis`), direct în browser. Nu istnie niciun serviciu TTS extern și nu se trimite textul undeva. Fiecare personaj primește altă voce când există destule voci, plus înălțime și viteză diferite. Limba vocii urmează motorul: română la înregistrare și DeepSeek, engleză la Gemma local. În Live vocea pornește automat; în înregistrare o pornești din butonul **Voce** din antetul transcrierii.

Vocile disponibile sunt cele ale browserului și ale sistemului. Dacă nu există o voce `ro-RO`, se folosește o voce disponibilă, iar pronunția românească poate fi imperfectă. Pe Chrome-ul de pe această mașină există doar voci englezești și câteva europene, fără română. Modul local Gemma 3 vorbește engleză, deci acolo vocile există.

### Imprevizibil

Bifa **Evenimente surpriză** este activă implicit în Live. La începutul fiecărei runde se trage alt eveniment: buget tăiat, jurnalist în sală, un vot de urgență, o ofertă suspectă pentru unul dintre participanți. Evenimentul apare ca un card în transcriere și este trimis în promptul tuturor vorbitorilor din runda respectivă. Nu se repetă în aceeași ședință. Butonul **Subiect surpriză** alege o temă nouă în limba motorului.

Evenimentele sunt alese cu `Math.random`; două ședințe cu același subiect nu arată la fel. Pentru cercetare ar trebui un seed, dar pentru demo surpriza este scopul.

### Cheia

- **Dezvoltare locală**: pornește Vite cu `DEEPSEEK_API_KEY` în environment. Un middleware mic din `vite.config.js` ține cheia și forwardează `/api/chat`. Browserul nu vede cheia.
- **GitHub Pages**: nu există server. Pagina cere cheia DeepSeek în dialog și o ține doar în memoria tabului curent. Nu o scrie în `sessionStorage` sau `localStorage`; se pierde la reîncărcare. O trimite doar la `api.deepseek.com`. Butonul **Șterge cheia** o scoate imediat din memorie.
- **Fără cheie**: se poate urmări conversația înregistrată. În Live, dacă browserul are WebGPU, poți folosi Gemma 3 local. Dacă nu, DeepSeek cere cheia în dialog.

Cheia nu este în repo. Nu pune într-o pagină o cheie pe care nu o poți roti; dialogul este o comoditate pentru demo, nu o graniță de securitate. Un script compromis sau o extensie poate citi cheia cât timp este în pagină. Pentru producție, cheia ar trebui să stea pe un server/proxy, iar browserul să nu o vadă. Dacă ai introdus o cheie reală înainte, revoc-o și fă una dedicată, cu limită de cost; versiunile vechi o păstrau în `sessionStorage`, iar pagina actuală șterge acea valoare veche la încărcare.

### Modul local (experimental)

- Modelul este **Gemma 3 1B**, în varianta `q4f16` din lista WebLLM/MLC, rulat cu WebLLM 0.2.89 în WebGPU. Este un singur model, nu patru copii; cele patru personalități primesc system prompturi și istorice diferite.
- La prima pornire se descarcă aproximativ 700 MB de imagini ale modelului, de la Hugging Face. Apoi browserul le ține în cache. Nu este nevoie de cheie.
- Modelul are 4K context. De aceea modul local trimite doar ultimele 8 replici, nu tot transcriptul. Kernelul rămâne responsabil de ordine și de roluri.
- Rolurile din scenă și din transcriere trec în engleză în modul local. Panoul rămâne în română. Este o alegere deliberată: Gemma 3 1B urmează mult mai bine instrucțiunile scurte în engleză și produce o română mult mai fragilă.
- Calitatea este sub DeepSeek Flash. Am încercat și Qwen3.5-2B, Qwen3.5-4B și Gemma 4 E2B. Qwen3.5-2B a produs română incoerentă în dezbatere; Qwen3.5-4B a fost mai coerent, dar cu greșeli; Gemma 4 E2B a scris coerent, apoi s-a repetat și a umplut bugetul. Gemma 3 1B a fost cel mai stabil în engleză.
- WebGPU este necesar. Fără el, opțiunea locală este dezactivată și rămân înregistrarea sau DeepSeek Flash cu cheie.
- Vocea urmează limba motorului. Nu există încă un selector separat de limbă sau de distribuție; personalitățile sunt cele patru fixe. Evenimentele surpriză nu sunt încă incluse în transcrierea înregistrată, doar în Live.

## Rulează

Ai nevoie de Node 24, pnpm și Rust cu ținta `wasm32-unknown-unknown`. `rust-toolchain.toml` fixează toolchain-ul stable și ținta.

```bash
pnpm install
pnpm build:kernel               # construiește wasm/src -> web/public/kernel.wasm
DEEPSEEK_API_KEY=sk-... pnpm dev
```

Deschide `http://127.0.0.1:5173`. Fără cheie în environment, pagina merge în continuare: redă conversația înregistrată, iar în Live poți folosi Gemma 3 local dacă ai WebGPU. Fără WebGPU, Live îți cere cheia DeepSeek în dialog.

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
  main.js              redare, sesiune live, transcriere, voci, evenimente, cheie
  scene.js             camera 3D, masa, cele patru personaje, bule
  personas.js          culori, ten, păr, locuri la masă
  kernel-core.js       încărcarea kernelului în browser și Node
  dialogue.worker.js   un request la DeepSeek Flash
  webllm.worker.js     handlerul WebLLM pentru Gemma 3 local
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
- Live cu DeepSeek are nevoie de o cheie. Modul local nu are nevoie de cheie, dar cere WebGPU și descarcă aproximativ 700 MB.
- Vocea depinde de vocile instalate în browser. Fără o voce românească, replica românească este citită cu o voce disponibilă, cu accent imperfect. În înregistrare, dacă nu apeși Pauză, replica următoare poate întrerupe vocea.
- Modul local Gemma 3 1B este experimental, vorbește engleză și are 4K context. Calitatea lui este sub DeepSeek Flash; modelele locale de 1-4B testate nu țin o dezbatere românească la același nivel.
- Nu există cont, salvare sau istoric între vizite.
- Bugetul de 160 de tokeni este pentru răspuns; prompturile sunt facturate separat de API. La modelul local, timpul de generare ține loc de cost, iar plafonul poate fi redus pe tipuri de replică.

## Pași următori

- Un model local mai mare (7-9B) și o comparație sistematică a calității în română.
- Separarea bugetelor pe tip de replică: vot scurt, argument, sinteză.
- Selector de limbă și distribuție configurabilă a celor patru roluri.
- Miză concretă, vot final și card de concluzie.
- Gestică mai clară și o cameră care urmărește vorbitorul.
- Memorie separată pentru fiecare personaj.
- Export al transcrierii și subiecte salvate.

## Credite

- [Three.js](https://threejs.org/) pentru scenă.
- [DeepSeek](https://www.deepseek.com/) pentru Flash API.
- [WebLLM](https://github.com/mlc-ai/web-llm) și MLC pentru inferența locală.
- [Gemma 3 1B](https://huggingface.co/google/gemma-3-1b-it) de la Google, folosit în modul local.
- Instrument Serif, Instrument Sans și IBM Plex Mono prin [Fontsource](https://fontsource.org/).
- John Conway pentru Game of Life, experimentul din prima variantă.

## Licență

MIT. Vezi [LICENSE](LICENSE).
