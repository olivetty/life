// The room: a living board, four colored minds, and their bubbles.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { AGENTS, GRID } from "./agents.js";

const { cols: COLS, rows: ROWS, cell: CELL } = GRID;
const COUNT = COLS * ROWS;

function glowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.65)");
  g.addColorStop(0.6, "rgba(255,255,255,0.16)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function gridToWorld(gx, gy) {
  return [
    (gx - (COLS - 1) / 2) * CELL,
    (gy - (ROWS - 1) / 2) * CELL,
  ];
}

export function createLifeStage({ canvas, stageEl }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 8;
  controls.maxDistance = 40;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = 1.38;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.target.set(0, 0.4, 0);

  scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x07080c, 0.9));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
  sun.position.set(7, 15, 9);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x5b7cff, 0.8);
  fill.position.set(-9, 6, -8);
  scene.add(fill);

  // The board under the cells.
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(COLS * CELL + 0.7, ROWS * CELL + 0.7),
    new THREE.MeshStandardMaterial({ color: 0x05070c, roughness: 0.95, metalness: 0.05 }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.y = -0.03;
  scene.add(base);

  // One instanced mesh for every cell. Live cells rise, dead cells lie flat.
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.16,
  });
  const board = new THREE.InstancedMesh(geometry, material, COUNT);
  board.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  board.frustumCulled = false;
  scene.add(board);

  const dummy = new THREE.Object3D();
  const liveColors = AGENTS.map((a) => new THREE.Color(a.color));
  const deadColor = new THREE.Color("#0b0e15");
  let previousCells = null;
  let boardReady = false;

  function styleCell(index, state) {
    const x = index % COLS;
    const y = Math.floor(index / COLS);
    const wx = (x - (COLS - 1) / 2) * CELL;
    const wz = (y - (ROWS - 1) / 2) * CELL;
    const live = state !== 0;
    const height = live ? 0.52 : 0.035;
    dummy.position.set(wx, height / 2, wz);
    dummy.scale.set(CELL * 0.88, height, CELL * 0.88);
    dummy.updateMatrix();
    board.setMatrixAt(index, dummy.matrix);
    board.setColorAt(index, live ? liveColors[state - 1] : deadColor);
  }

  function updateGrid(source, force = false) {
    const cells = source instanceof Uint8Array ? source : new Uint8Array(source);
    if (cells.length !== COUNT) return;
    if (!boardReady || force || previousCells === null) {
      for (let i = 0; i < COUNT; i++) styleCell(i, cells[i]);
      boardReady = true;
    } else {
      for (let i = 0; i < COUNT; i++) {
        if (cells[i] !== previousCells[i]) styleCell(i, cells[i]);
      }
    }
    previousCells = cells;
    board.instanceMatrix.needsUpdate = true;
    if (board.instanceColor) board.instanceColor.needsUpdate = true;
  }

  const glow = glowTexture();
  const agents = AGENTS.map((meta, index) => {
    const color = new THREE.Color(meta.color);
    const group = new THREE.Group();
    group.position.set(0, 0, 0);
    scene.add(group);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.4, 0.018, 8, 56),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.4,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.045;
    group.add(ring);

    const float = new THREE.Group();
    float.position.y = 1.15;
    group.add(float);

    const shapes = [
      new THREE.OctahedronGeometry(0.34, 0),
      new THREE.IcosahedronGeometry(0.34, 0),
      new THREE.DodecahedronGeometry(0.32, 0),
      new THREE.TetrahedronGeometry(0.4, 0),
    ];
    const coreMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.65,
      roughness: 0.25,
      metalness: 0.35,
    });
    const core = new THREE.Mesh(shapes[index % shapes.length], coreMaterial);
    float.add(core);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color,
        transparent: true,
        opacity: 0.4,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.scale.setScalar(2.1);
    float.add(halo);

    const light = new THREE.PointLight(color, 30, 9, 2);
    light.position.y = 0.15;
    float.add(light);

    const el = document.createElement("div");
    el.className = "agent-label";
    el.style.setProperty("--agent", meta.color);
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.hidden = true;
    const plate = document.createElement("div");
    plate.className = "plate";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = meta.name;
    const role = document.createElement("span");
    role.className = "role";
    role.textContent = meta.role;
    plate.append(name, role);
    el.append(bubble, plate);

    const label = new CSS2DObject(el);
    label.position.set(0, 2.15, 0);
    label.center.set(0.5, 1);
    group.add(label);

    const homeX = (meta.home.x * (COLS - 1) - (COLS - 1) / 2) * CELL;
    const homeZ = (meta.home.y * (ROWS - 1) - (ROWS - 1) / 2) * CELL;
    group.position.set(homeX, 0, homeZ);

    return {
      id: meta.id,
      name: meta.name,
      group,
      float,
      core,
      coreMaterial,
      halo,
      light,
      ring,
      el,
      bubble,
      phase: index * 1.7,
      energy: 0,
      target: new THREE.Vector3(homeX, 0, homeZ),
    };
  });

  const agentById = new Map(agents.map((a) => [a.id, a]));
  let speakingId = -1;
  let bubbleTimer = 0;

  function hideBubble(agent) {
    agent.bubble.hidden = true;
    agent.el.classList.remove("speaking");
  }

  function say(id, text) {
    clearTimeout(bubbleTimer);
    if (speakingId >= 0) {
      const old = agentById.get(speakingId);
      if (old) hideBubble(old);
    }
    const agent = agentById.get(id);
    if (!agent) return;
    agent.bubble.textContent = text;
    agent.bubble.hidden = false;
    agent.el.classList.add("speaking");
    speakingId = id;
    bubbleTimer = window.setTimeout(() => {
      hideBubble(agent);
      if (speakingId === id) speakingId = -1;
    }, 4800);
  }

  function clearSpeech() {
    clearTimeout(bubbleTimer);
    for (const agent of agents) hideBubble(agent);
    speakingId = -1;
  }

  function updateAgents(list, snap = false) {
    for (const state of list) {
      const agent = agentById.get(state.id);
      if (!agent) continue;
      const [x, z] = gridToWorld(state.x, state.y);
      agent.target.set(x, 0, z);
      if (snap) {
        agent.group.position.x = x;
        agent.group.position.z = z;
      }
    }
  }

  const labels = new CSS2DRenderer();
  labels.domElement.style.position = "absolute";
  labels.domElement.style.inset = "0";
  labels.domElement.style.pointerEvents = "none";
  labels.domElement.style.zIndex = "2";
  stageEl.appendChild(labels.domElement);

  let framed = false;

  function resize() {
    const width = stageEl.clientWidth;
    const height = stageEl.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    labels.setSize(width, height);
    camera.aspect = width / height;
    const narrow = camera.aspect < 0.8;
    camera.fov = narrow ? 55 : 42;
    camera.updateProjectionMatrix();

    const halfWidth = 5.7;
    const needed = Math.max(
      13.6,
      halfWidth / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect),
    );
    const offset = camera.position.clone().sub(controls.target);
    if (!framed) {
      offset.setFromSpherical(new THREE.Spherical(needed, THREE.MathUtils.degToRad(53), 0));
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

    for (const agent of agents) {
      const k = 1 - Math.exp(-dt * 4.5);
      agent.group.position.x += (agent.target.x - agent.group.position.x) * k;
      agent.group.position.z += (agent.target.z - agent.group.position.z) * k;
      const speaking = speakingId === agent.id;
      const targetEnergy = speaking ? 1 : 0;
      agent.energy += (targetEnergy - agent.energy) * Math.min(1, dt * 6);
      agent.float.position.y = 1.15 + Math.sin(time * 1.1 + agent.phase) * 0.06;
      agent.core.rotation.y += dt * (0.35 + agent.energy * 0.9);
      agent.core.rotation.x = Math.sin(time * 0.6 + agent.phase) * 0.25;
      agent.core.scale.setScalar(1 + agent.energy * 0.16);
      agent.coreMaterial.emissiveIntensity = 0.65 + agent.energy * 0.9;
      agent.halo.material.opacity = 0.38 + agent.energy * 0.34;
      agent.halo.scale.setScalar(2.0 + agent.energy * 0.4);
      agent.light.intensity = 26 + agent.energy * 30;
      agent.ring.material.opacity = 0.35 + agent.energy * 0.35;
    }

    controls.update();
    labels.render(scene, camera);
    renderer.render(scene, camera);
  });

  return {
    updateGrid,
    updateAgents,
    say,
    clearSpeech,
  };
}
