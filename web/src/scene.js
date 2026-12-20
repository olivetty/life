// The roundtable: a small warm room, a round table, four simple people, and
// their speech bubbles. The names and roles come from the wasm kernel's manifest.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { PERSONAS, SEAT_RADIUS, seatPosition } from "./personas.js";

const TABLE_RADIUS = 1.7;
const TABLE_TOP = 0.85;
const CENTER = new THREE.Vector3(0, 1.05, -0.2);

function characterMaterial(color, roughness = 0.8) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
}

function limb(from, to, radius, material) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const length = dir.length();
  const body = Math.max(0.01, length - radius * 2);
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, body, 4, 8), material);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  mesh.castShadow = true;
  return mesh;
}

function softGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, "rgba(255, 229, 190, 0.95)");
  g.addColorStop(0.25, "rgba(255, 210, 160, 0.45)");
  g.addColorStop(0.6, "rgba(255, 190, 130, 0.12)");
  g.addColorStop(1, "rgba(255, 190, 130, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStage({ canvas, stageEl, manifest }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 80);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minPolarAngle = 0.55;
  controls.maxPolarAngle = 1.45;
  controls.minDistance = 6.5;
  controls.maxDistance = 18;
  controls.rotateSpeed = 0.5;
  controls.zoomSpeed = 0.7;
  controls.target.copy(CENTER);

  // Light: a warm room, a soft key from above, and a cool rim to separate the heads.
  scene.add(new THREE.HemisphereLight(0xffe2c4, 0x19120e, 0.95));

  const key = new THREE.SpotLight(0xffd7ad, 150, 28, Math.PI / 5.2, 0.75, 1.5);
  key.position.set(0.8, 8.2, 4.4);
  key.target.position.set(0, 0.8, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 22;
  key.shadow.bias = -0.0006;
  scene.add(key, key.target);

  const rim = new THREE.DirectionalLight(0x7d95ff, 1.15);
  rim.position.set(-5, 4.5, -5.5);
  scene.add(rim);

  const candle = new THREE.PointLight(0xffc27a, 7, 6, 2);
  candle.position.set(0, 1.25, 0);
  scene.add(candle);

  // Floor, rug, and a quiet glow behind the group.
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(14, 96),
    new THREE.MeshStandardMaterial({ color: 0x17110e, roughness: 0.96, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const rug = new THREE.Mesh(
    new THREE.CircleGeometry(3.8, 96),
    new THREE.MeshStandardMaterial({ color: 0x3a2820, roughness: 0.98, metalness: 0 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = 0.012;
  rug.receiveShadow = true;
  scene.add(rug);

  const rugRing = new THREE.Mesh(
    new THREE.RingGeometry(3.5, 3.68, 128),
    new THREE.MeshBasicMaterial({
      color: 0xd6b06a,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  rugRing.rotation.x = -Math.PI / 2;
  rugRing.position.y = 0.02;
  scene.add(rugRing);

  const backGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: softGlowTexture(),
      color: 0xffd9a4,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  backGlow.position.set(0, 2.9, -5.8);
  backGlow.scale.set(10, 10, 1);
  scene.add(backGlow);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(3.2, 0.022, 8, 128),
    new THREE.MeshBasicMaterial({
      color: 0xd6b06a,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  halo.position.set(0, 2.9, -5.7);
  scene.add(halo);

  // The table.
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2f22, roughness: 0.52, metalness: 0.16 });
  const darkWood = new THREE.MeshStandardMaterial({ color: 0x2c1c14, roughness: 0.7, metalness: 0.08 });

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.78, 32), darkWood);
  pedestal.position.y = 0.39;
  pedestal.castShadow = true;
  pedestal.receiveShadow = true;
  scene.add(pedestal);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.9, 0.07, 40), darkWood);
  base.position.y = 0.035;
  base.castShadow = true;
  base.receiveShadow = true;
  scene.add(base);

  const tabletop = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS, 0.1, 96), wood);
  tabletop.position.y = TABLE_TOP - 0.05;
  tabletop.castShadow = true;
  tabletop.receiveShadow = true;
  scene.add(tabletop);

  const inlay = new THREE.Mesh(
    new THREE.RingGeometry(TABLE_RADIUS - 0.22, TABLE_RADIUS - 0.16, 128),
    new THREE.MeshBasicMaterial({
      color: 0xe0b86b,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  inlay.rotation.x = -Math.PI / 2;
  inlay.position.y = TABLE_TOP + 0.004;
  scene.add(inlay);

  const centerPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.6, 0.62, 0.025, 48),
    new THREE.MeshStandardMaterial({ color: 0xcdbb9f, roughness: 0.82, metalness: 0.05 }),
  );
  centerPlate.position.y = TABLE_TOP + 0.017;
  centerPlate.receiveShadow = true;
  scene.add(centerPlate);

  const orb = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.17, 1),
    new THREE.MeshStandardMaterial({
      color: 0xffd9a3,
      emissive: 0xffb45f,
      emissiveIntensity: 1.7,
      roughness: 0.35,
      metalness: 0.25,
    }),
  );
  orb.position.y = TABLE_TOP + 0.23;
  scene.add(orb);

  // A cup at each place setting.
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xe4d8c4, roughness: 0.72, metalness: 0.05 });
  const cupGeo = new THREE.CylinderGeometry(0.07, 0.058, 0.1, 20);
  for (const persona of PERSONAS) {
    const seat = seatPosition(persona.angle);
    const cup = new THREE.Mesh(cupGeo, cupMat);
    const r = 1.32;
    const a = (persona.angle * Math.PI) / 180;
    cup.position.set(Math.sin(a) * r, TABLE_TOP + 0.07, Math.cos(a) * r);
    cup.castShadow = true;
    scene.add(cup);
  }

  // People.
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a1c17, roughness: 0.6 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x201713, roughness: 0.8 });
  const white = new THREE.MeshStandardMaterial({ color: 0xfff7e9, roughness: 0.6 });
  const people = [];

  PERSONAS.forEach((persona, index) => {
    const info = manifest?.[index] ?? { name: ["Vera", "Milo", "Sana", "Orin"][index], role: "" };
    const group = new THREE.Group();
    const seat = seatPosition(persona.angle);
    group.position.set(seat.x, 0, seat.z);
    // The local +Z axis points at the middle of the table.
    group.rotation.y = Math.atan2(-seat.x, -seat.z);
    scene.add(group);

    const skin = characterMaterial(persona.skin, 0.78);
    const clothes = characterMaterial(persona.clothing, 0.86);
    const trousers = characterMaterial(persona.trousers, 0.9);
    const hair = characterMaterial(persona.hair, 0.8);

    // Stool and a simple backrest.
    const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.39, 0.06, 28), darkWood);
    stool.position.y = 0.51;
    stool.castShadow = true;
    group.add(stool);
    const stoolPost = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.49, 16), darkWood);
    stoolPost.position.y = 0.245;
    stoolPost.castShadow = true;
    group.add(stoolPost);
    const backPost = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.07), darkWood);
    backPost.position.set(0, 1.0, -0.34);
    backPost.castShadow = true;
    group.add(backPost);
    for (const side of [-0.25, 0.25]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.52, 0.055), darkWood);
      arm.position.set(side, 0.73, -0.34);
      arm.castShadow = true;
      group.add(arm);
    }

    // Lower body, mostly hidden by the table.
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.23, 24, 16), trousers);
    hips.scale.set(1.35, 0.72, 1.0);
    hips.position.set(0, 0.61, 0.04);
    hips.castShadow = true;
    group.add(hips);

    for (const side of [-1, 1]) {
      group.add(
        limb(
          new THREE.Vector3(side * 0.12, 0.61, 0.08),
          new THREE.Vector3(side * 0.15, 0.57, 0.47),
          0.09,
          trousers,
        ),
      );
      group.add(
        limb(
          new THREE.Vector3(side * 0.15, 0.57, 0.47),
          new THREE.Vector3(side * 0.15, 0.06, 0.47),
          0.068,
          trousers,
        ),
      );
      const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), shoeMat);
      shoe.scale.set(1.0, 0.55, 1.6);
      shoe.position.set(side * 0.15, 0.055, 0.53);
      shoe.castShadow = true;
      group.add(shoe);
    }

    // Torso.
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.27, 6, 18), clothes);
    torso.position.y = 0.91;
    torso.castShadow = true;
    torso.receiveShadow = true;
    group.add(torso);

    // Arms rest on the table.
    for (const side of [-1, 1]) {
      group.add(
        limb(
          new THREE.Vector3(side * 0.19, 1.12, 0.02),
          new THREE.Vector3(side * 0.32, 0.91, 0.5),
          0.052,
          clothes,
        ),
      );
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), skin);
      hand.position.set(side * 0.32, 0.9, 0.52);
      hand.castShadow = true;
      group.add(hand);
    }

    // Neck and head.
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.14, 16), skin);
    neck.position.y = 1.27;
    neck.castShadow = true;
    group.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.39, 0);
    group.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 32, 24), skin);
    head.castShadow = true;
    head.receiveShadow = true;
    headGroup.add(head);

    // Hair cap above the eyes, plus a little back volume for the longer styles.
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.4),
      hair,
    );
    cap.position.y = 0.008;
    cap.castShadow = true;
    headGroup.add(cap);
    if (persona.style === "long") {
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 18), hair);
      back.scale.set(1.05, 1.15, 0.72);
      back.position.set(0, -0.1, -0.08);
      back.castShadow = true;
      headGroup.add(back);
    } else if (persona.style === "bob") {
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 18), hair);
      back.scale.set(1.12, 0.9, 0.72);
      back.position.set(0, -0.04, -0.07);
      back.castShadow = true;
      headGroup.add(back);
    }

    // Face: two eyes, brows, a nose, and a small smile.
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.023, 16, 12), dark);
      eye.position.set(side * 0.065, 0.032, 0.17);
      headGroup.add(eye);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.02), hair);
      brow.position.set(side * 0.065, 0.083, 0.16);
      brow.rotation.z = side * -0.12;
      headGroup.add(brow);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 12), skin);
    nose.position.set(0, -0.005, 0.185);
    nose.scale.set(0.85, 1.0, 1.0);
    headGroup.add(nose);
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.007, 6, 16, Math.PI), dark);
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.07, 0.172);
    headGroup.add(smile);

    // A subtle collar in the clothing color.
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 24), clothes);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.18;
    collar.castShadow = true;
    group.add(collar);

    // Label and bubble, pinned above the head.
    const el = document.createElement("div");
    el.className = "person-label";
    el.style.setProperty("--agent", persona.color);
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.hidden = true;
    const plate = document.createElement("div");
    plate.className = "plate";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = info.name;
    const role = document.createElement("span");
    role.className = "role";
    role.textContent = info.role;
    plate.append(name, role);
    el.append(bubble, plate);

    const label = new CSS2DObject(el);
    label.position.set(0, 1.98, 0);
    label.center.set(0.5, 1);
    group.add(label);

    const accent = new THREE.PointLight(persona.color, 3.5, 3.6, 2);
    accent.position.set(0, 1.25, 0.25);
    group.add(accent);

    people.push({
      id: index,
      persona,
      name: info.name,
      role: info.role,
      group,
      headGroup,
      torso,
      clothes,
      accent,
      labelEl: el,
      bubbleEl: bubble,
      wordSpans: null,
      roleEl: role,
      energy: 0,
      phase: index * 1.6,
    });
  });

  const labels = new CSS2DRenderer();
  labels.domElement.style.position = "absolute";
  labels.domElement.style.inset = "0";
  labels.domElement.style.pointerEvents = "none";
  labels.domElement.style.zIndex = "2";
  stageEl.appendChild(labels.domElement);

  let activeId = -1;

  function showBubble(id, text) {
    activeId = id;
    for (const person of people) {
      const active = person.id === id;
      person.bubbleEl.hidden = !active;
      person.labelEl.classList.toggle("speaking", active);
      if (active) {
        person.bubbleEl.textContent = text;
        person.wordSpans = null;
      }
    }
  }

  function clearBubbles() {
    activeId = -1;
    for (const person of people) {
      person.bubbleEl.hidden = true;
      person.labelEl.classList.remove("speaking");
      person.wordSpans = null;
    }
  }

  function setBubbleSegments(id, segments) {
    if (activeId !== id) return;
    const person = people.find((entry) => entry.id === id);
    if (!person) return;
    person.bubbleEl.replaceChildren();
    const spans = new Map();
    for (const segment of segments) {
      if (segment.wordIndex >= 0) {
        const span = document.createElement("span");
        span.className = "speech-word";
        span.dataset.wordIndex = String(segment.wordIndex);
        span.textContent = segment.text;
        spans.set(segment.wordIndex, span);
        person.bubbleEl.append(span);
      } else {
        person.bubbleEl.append(document.createTextNode(segment.text));
      }
    }
    person.wordSpans = spans;
  }

  function highlightBubbleWord(id, wordIndex) {
    const person = people.find((entry) => entry.id === id);
    if (!person?.wordSpans) return;
    for (const [index, span] of person.wordSpans) {
      span.classList.toggle("current", index === wordIndex);
    }
  }

  function setRoles(roles) {
    for (const person of people) {
      const next = roles?.[person.id];
      if (typeof next === "string") {
        person.role = next;
        person.roleEl.textContent = next;
      }
    }
  }

  let framed = false;

  function resize() {
    const width = stageEl.clientWidth;
    const height = stageEl.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    labels.setSize(width, height);
    camera.aspect = width / height;
    const narrow = camera.aspect < 0.85;
    camera.fov = narrow ? 50 : 38;
    camera.updateProjectionMatrix();

    const halfWidth = 4.2;
    const needed = Math.max(
      9.6,
      halfWidth / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect),
    );
    const offset = camera.position.clone().sub(controls.target);
    if (!framed) {
      offset.setFromSpherical(new THREE.Spherical(needed, THREE.MathUtils.degToRad(72), 0));
      camera.position.copy(controls.target).add(offset);
      framed = true;
    } else if (offset.length() < needed) {
      offset.setLength(needed);
      camera.position.copy(controls.target).add(offset);
    }
    controls.update();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(stageEl);
  resize();

  const clock = new THREE.Clock();

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const time = clock.elapsedTime;

    for (const person of people) {
      const target = person.id === activeId ? 1 : 0;
      person.energy += (target - person.energy) * Math.min(1, dt * 6);
      const e = person.energy;
      person.headGroup.rotation.x = -0.07 * e + Math.sin(time * 0.9 + person.phase) * 0.008;
      person.headGroup.rotation.y = Math.sin(time * 0.45 + person.phase) * 0.025;
      person.headGroup.position.y = 1.39 + Math.sin(time * 1.2 + person.phase) * 0.004;
      person.torso.scale.y = 1 + Math.sin(time * 1.1 + person.phase) * 0.004;
      person.accent.intensity = 3.5 + 17 * e;
    }

    orb.rotation.y += dt * 0.35;
    orb.position.y = TABLE_TOP + 0.23 + Math.sin(time * 1.4) * 0.02;
    candle.intensity = 6.5 + Math.sin(time * 2.1) * 0.7;

    controls.update();
    labels.render(scene, camera);
    renderer.render(scene, camera);
  });

  return {
    showBubble,
    clearBubbles,
    setRoles,
    setBubbleSegments,
    highlightBubbleWord,
  };
}
