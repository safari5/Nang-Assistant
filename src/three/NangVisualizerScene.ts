import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { VisualizerTheme } from '../types/nang.ts';
import { getCueIntensity } from '../utils/audioCues.ts';

// Pre-allocated scratch helpers (zero GC inside animation loop)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export interface VisualizerController {
  setTheme: (theme: VisualizerTheme) => void;
  setCallActive: (active: boolean) => void;
  setCameraPreset: (preset: 'hero' | 'top' | 'detail') => void;
  dispose: () => void;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createBrushedMetalRoughnessTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#606060';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const v = 76 + Math.floor(Math.sin(y * 0.7) * 18 + (y % 5) * 6);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = anisotropy;
  return tex;
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlinthTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#151b26';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
  ctx.lineWidth = 2;
  for (const r of [90, 155, 220]) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 195, 256 + Math.sin(a) * 195);
    ctx.lineTo(256 + Math.cos(a) * 220, 256 + Math.sin(a) * 220);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function mountNangVisualizer(
  container: HTMLElement,
  initialTheme: VisualizerTheme = 'beacon',
): VisualizerController {
  const isSoftwareGl = detectSoftwareGl();

  const width = Math.max(container.clientWidth, 320);
  const height = Math.max(container.clientHeight, 320);

  const scene = new THREE.Scene();
  const bgColor = new THREE.Color(0x0b0e14);
  scene.background = bgColor;
  scene.fog = new THREE.FogExp2(0x0b0e14, 0.028);

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
  camera.position.set(4.2, 3.1, 6.2);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Studio environment reflection (mandatory on every device)
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmremGenerator.dispose();

  // 3-point warm/cool studio lighting rig
  const hemiLight = new THREE.HemisphereLight(0x7aa6ff, 0x181c28, 0.72);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
  keyLight.position.set(5, 8.5, 5.5);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -5;
  keyLight.shadow.camera.right = 5;
  keyLight.shadow.camera.top = 5;
  keyLight.shadow.camera.bottom = -5;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 22;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xf59e0b, 1.35);
  rimLight.position.set(-5.5, 4, -5);
  scene.add(rimLight);

  // OrbitControls
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.055;
  controls.target.set(0, 1.15, 0);
  controls.minDistance = 3.2;
  controls.maxDistance = 13;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.enablePan = false;

  // Shared PBR Materials & Procedural Textures
  const disposables: Array<{ dispose: () => void }> = [envTex];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const brushedRoughness = track(createBrushedMetalRoughnessTexture(maxAniso));
  const shadowTex = track(createRadialShadowTexture());
  const plinthTex = track(createPlinthTexture(maxAniso));

  const darkSlateMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161c28,
      roughness: 0.72,
      metalness: 0.25,
    }),
  );
  const plinthDialMat = track(
    new THREE.MeshStandardMaterial({
      map: plinthTex,
      roughness: 0.42,
      metalness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const brushedTitaniumMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xcbd5e1,
      roughness: 0.24,
      roughnessMap: brushedRoughness,
      metalness: 0.92,
      anisotropy: 0.75,
    }),
  );
  const warmBrassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      roughness: 0.2,
      metalness: 0.94,
      clearcoat: 0.4,
    }),
  );
  const jadeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x10b981,
      roughness: 0.38,
      metalness: 0.3,
    }),
  );
  const deepEmeraldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x065f46,
      roughness: 0.78,
      metalness: 0.05,
    }),
  );
  const timberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c4a2d,
      roughness: 0.82,
      metalness: 0.06,
    }),
  );
  const crystalCoreMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xfbbf24,
      emissive: 0xb45309,
      emissiveIntensity: 0.65,
      roughness: 0.12,
      metalness: 0.1,
      transmission: isSoftwareGl ? 0 : 0.72,
      transparent: true,
      opacity: isSoftwareGl ? 0.75 : 1,
      ior: 1.65,
      thickness: 1.2,
      clearcoat: 1.0,
    }),
  );
  const cyanGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.7,
      roughness: 0.25,
      metalness: 0.6,
    }),
  );

  // Ground Plane & Shared Studio Plinth (pivoted at bottom-center y=0)
  const floorGeo = track(new THREE.CircleGeometry(28, 64));
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0d1119,
      roughness: 0.9,
      metalness: 0.1,
    }),
  );
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const contactShadowGeo = track(new THREE.PlaneGeometry(5.6, 5.6));
  const contactShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    }),
  );
  const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  scene.add(contactShadow);

  // Shared architectural stage plinth
  const stageGroup = new THREE.Group();
  const baseLathePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(1.85, 0.0),
    new THREE.Vector2(1.85, 0.09),
    new THREE.Vector2(1.62, 0.18),
    new THREE.Vector2(1.52, 0.22),
    new THREE.Vector2(0.0, 0.22),
  ];
  const stageBaseGeo = track(new THREE.LatheGeometry(baseLathePts, 48));
  const stageBase = new THREE.Mesh(stageBaseGeo, darkSlateMat);
  stageBase.castShadow = true;
  stageBase.receiveShadow = true;
  stageGroup.add(stageBase);

  const dialDiscGeo = track(new THREE.CircleGeometry(1.48, 48));
  const dialDisc = new THREE.Mesh(dialDiscGeo, plinthDialMat);
  dialDisc.rotation.x = -Math.PI / 2;
  dialDisc.position.y = 0.225;
  dialDisc.receiveShadow = true;
  stageGroup.add(dialDisc);

  const brassTrimGeo = track(new THREE.TorusGeometry(1.54, 0.025, 16, 64));
  const brassTrim = new THREE.Mesh(brassTrimGeo, warmBrassMat);
  brassTrim.rotation.x = Math.PI / 2;
  brassTrim.position.y = 0.22;
  stageGroup.add(brassTrim);

  scene.add(stageGroup);

  // Ambient floating dust motes (InstancedMesh)
  const MOTE_COUNT = 72;
  const moteGeo = track(new THREE.OctahedronGeometry(0.028, 0));
  const moteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.8,
      roughness: 0.3,
    }),
  );
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
  motes.frustumCulled = false;
  const moteSeeds = Array.from({ length: MOTE_COUNT }, (_, i) => ({
    angle: (i / MOTE_COUNT) * Math.PI * 2 + (i % 5) * 0.3,
    radius: 2.2 + (i % 7) * 0.55,
    yBase: 0.4 + (i % 9) * 0.38,
    speed: 0.18 + (i % 4) * 0.07,
    scale: 0.65 + (i % 5) * 0.16,
  }));
  scene.add(motes);

  // Build 7 Composite Procedural Theme Groups (anchored at y = 0.24 above plinth)
  const themeGroups: Record<VisualizerTheme, THREE.Group> = {
    beacon: new THREE.Group(),
    cosmic: new THREE.Group(),
    botanical: new THREE.Group(),
    harmonic: new THREE.Group(),
    lattice: new THREE.Group(),
    sanctuary: new THREE.Group(),
    lotus: new THREE.Group(),
  };

  // --- 1. BEACON (Companion Core: 8-part astrolabe sculpture) ---
  const beaconOuterRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.12, 0.055, 20, 72)),
    brushedTitaniumMat,
  );
  beaconOuterRing.position.y = 1.45;
  beaconOuterRing.castShadow = true;

  const beaconInnerRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.84, 0.042, 18, 64)),
    warmBrassMat,
  );
  beaconInnerRing.position.y = 1.45;
  beaconInnerRing.castShadow = true;

  const beaconCore = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.42, 1)),
    crystalCoreMat,
  );
  beaconCore.position.y = 1.45;
  beaconCore.castShadow = true;

  const beaconPedestal = new THREE.Mesh(
    track(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0, 0),
          new THREE.Vector2(0.42, 0),
          new THREE.Vector2(0.24, 0.25),
          new THREE.Vector2(0.12, 0.48),
          new THREE.Vector2(0, 0.48),
        ],
        32,
      ),
    ),
    brushedTitaniumMat,
  );
  beaconPedestal.position.y = 0.22;
  beaconPedestal.castShadow = true;

  const beaconOrbitNodes = new THREE.Group();
  beaconOrbitNodes.position.y = 1.45;
  const nodeGeo = track(new THREE.SphereGeometry(0.08, 16, 16));
  for (let i = 0; i < 4; i++) {
    const node = new THREE.Mesh(nodeGeo, i % 2 === 0 ? jadeMat : warmBrassMat);
    const a = (i / 4) * Math.PI * 2;
    node.position.set(Math.cos(a) * 1.12, 0, Math.sin(a) * 1.12);
    beaconOrbitNodes.add(node);
  }
  themeGroups.beacon.add(
    beaconPedestal,
    beaconOuterRing,
    beaconInnerRing,
    beaconCore,
    beaconOrbitNodes,
  );

  // --- 2. COSMIC (Celestial Orrery: Sun, Ringed Planet, Orbit Tubes, Starfield) ---
  const orreryStem = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.08, 0.22, 0.85, 24)),
    warmBrassMat,
  );
  orreryStem.position.y = 0.64;
  orreryStem.castShadow = true;

  const sunMesh = new THREE.Mesh(
    track(new THREE.IcosahedronGeometry(0.38, 3)),
    crystalCoreMat,
  );
  sunMesh.position.y = 1.45;

  const orbitTrack1 = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.95, 0.014, 12, 72)),
    brushedTitaniumMat,
  );
  orbitTrack1.rotation.x = Math.PI / 2 - 0.18;
  orbitTrack1.position.y = 1.45;

  const orbitTrack2 = new THREE.Mesh(
    track(new THREE.TorusGeometry(1.38, 0.014, 12, 84)),
    warmBrassMat,
  );
  orbitTrack2.rotation.x = Math.PI / 2 + 0.22;
  orbitTrack2.position.y = 1.45;

  const planetPivot1 = new THREE.Group();
  planetPivot1.position.y = 1.45;
  planetPivot1.rotation.x = -0.18;
  const innerPlanet = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.14, 24, 24)),
    cyanGlowMat,
  );
  innerPlanet.position.set(0.95, 0, 0);
  planetPivot1.add(innerPlanet);

  const planetPivot2 = new THREE.Group();
  planetPivot2.position.y = 1.45;
  planetPivot2.rotation.x = 0.22;
  const ringedPlanet = new THREE.Group();
  ringedPlanet.position.set(-1.38, 0, 0);
  const gasBody = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.21, 24, 24)),
    jadeMat,
  );
  const saturnRing = new THREE.Mesh(
    track(new THREE.RingGeometry(0.27, 0.42, 36)),
    warmBrassMat,
  );
  saturnRing.rotation.x = Math.PI / 2.4;
  saturnRing.material.side = THREE.DoubleSide;
  ringedPlanet.add(gasBody, saturnRing);
  planetPivot2.add(ringedPlanet);

  themeGroups.cosmic.add(
    orreryStem,
    sunMesh,
    orbitTrack1,
    orbitTrack2,
    planetPivot1,
    planetPivot2,
  );

  // --- 3. BOTANICAL (Sculpted Tree Sanctuary) ---
  const planterPot = new THREE.Mesh(
    track(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0, 0),
          new THREE.Vector2(0.72, 0),
          new THREE.Vector2(0.84, 0.34),
          new THREE.Vector2(0.75, 0.38),
          new THREE.Vector2(0, 0.36),
        ],
        32,
      ),
    ),
    darkSlateMat,
  );
  planterPot.position.y = 0.22;
  planterPot.castShadow = true;

  const trunkMesh = new THREE.Mesh(
    track(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.22, 0),
          new THREE.Vector2(0.15, 0.45),
          new THREE.Vector2(0.11, 0.95),
          new THREE.Vector2(0.06, 1.35),
        ],
        20,
      ),
    ),
    timberMat,
  );
  trunkMesh.position.y = 0.55;
  trunkMesh.castShadow = true;

  const branchCurve1 = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.25, 0),
    new THREE.Vector3(0.35, 1.55, 0.15),
    new THREE.Vector3(0.65, 1.78, 0.2),
  ]);
  const branchCurve2 = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.32, 0),
    new THREE.Vector3(-0.32, 1.62, -0.22),
    new THREE.Vector3(-0.62, 1.88, -0.25),
  ]);
  const branch1 = new THREE.Mesh(
    track(new THREE.TubeGeometry(branchCurve1, 16, 0.045, 10, false)),
    timberMat,
  );
  const branch2 = new THREE.Mesh(
    track(new THREE.TubeGeometry(branchCurve2, 16, 0.045, 10, false)),
    timberMat,
  );

  const canopyGroup = new THREE.Group();
  const canopySpecs = [
    { pos: [0, 2.05, 0], r: 0.62, mat: jadeMat },
    { pos: [0.62, 1.84, 0.22], r: 0.44, mat: deepEmeraldMat },
    { pos: [-0.58, 1.92, -0.24], r: 0.48, mat: jadeMat },
    { pos: [0.18, 1.78, -0.52], r: 0.4, mat: deepEmeraldMat },
    { pos: [-0.15, 2.38, 0.15], r: 0.36, mat: jadeMat },
  ] as const;
  for (const c of canopySpecs) {
    const cluster = new THREE.Mesh(
      track(new THREE.DodecahedronGeometry(c.r, 1)),
      c.mat,
    );
    cluster.position.set(c.pos[0], c.pos[1], c.pos[2]);
    cluster.castShadow = true;
    canopyGroup.add(cluster);
  }
  themeGroups.botanical.add(planterPot, trunkMesh, branch1, branch2, canopyGroup);

  // --- 4. HARMONIC (Turntable & 24-Bar Audio Spectrum Ring) ---
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-1.1, -0.85);
  deckShape.lineTo(1.1, -0.85);
  deckShape.lineTo(1.1, 0.85);
  deckShape.lineTo(-1.1, 0.85);
  deckShape.closePath();
  const deckGeo = track(
    new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 3,
    }),
  );
  deckGeo.rotateX(-Math.PI / 2);
  const deckMesh = new THREE.Mesh(deckGeo, darkSlateMat);
  deckMesh.position.y = 0.24;
  deckMesh.castShadow = true;

  const platterMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.68, 0.7, 0.08, 48)),
    brushedTitaniumMat,
  );
  platterMesh.position.set(-0.18, 0.48, 0);
  platterMesh.castShadow = true;

  const vinylDisc = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.62, 0.62, 0.02, 48)),
    warmBrassMat,
  );
  vinylDisc.position.set(-0.18, 0.53, 0);

  const tonearmCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.78, 0.62, -0.52),
    new THREE.Vector3(0.62, 0.68, -0.15),
    new THREE.Vector3(0.32, 0.58, 0.18),
  ]);
  const tonearm = new THREE.Mesh(
    track(new THREE.TubeGeometry(tonearmCurve, 20, 0.024, 10, false)),
    brushedTitaniumMat,
  );

  const BAR_COUNT = 24;
  const eqBarGeo = track(new THREE.BoxGeometry(0.08, 1, 0.08));
  const eqBars = new THREE.InstancedMesh(eqBarGeo, cyanGlowMat, BAR_COUNT);
  eqBars.frustumCulled = false;
  themeGroups.harmonic.add(deckMesh, platterMesh, vinylDisc, tonearm, eqBars);

  // --- 5. LATTICE (Neural Compute Core & Conduits) ---
  const chassisRing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.95, 1.08, 0.24, 8)),
    darkSlateMat,
  );
  chassisRing.position.y = 0.34;
  chassisRing.castShadow = true;

  const slabGeo = track(new THREE.BoxGeometry(0.96, 0.12, 0.96));
  const latticeSlabs = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const slab = new THREE.Mesh(
      slabGeo,
      i === 1 ? warmBrassMat : brushedTitaniumMat,
    );
    slab.position.y = 0.78 + i * 0.42;
    slab.rotation.y = i * (Math.PI / 6);
    slab.castShadow = true;
    latticeSlabs.add(slab);
  }

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const conduitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.85, 0.42, Math.sin(a) * 0.85),
      new THREE.Vector3(Math.cos(a) * 0.95, 1.2, Math.sin(a) * 0.95),
      new THREE.Vector3(Math.cos(a) * 0.42, 1.95, Math.sin(a) * 0.42),
    ]);
    const conduit = new THREE.Mesh(
      track(new THREE.TubeGeometry(conduitCurve, 18, 0.025, 8, false)),
      cyanGlowMat,
    );
    themeGroups.lattice.add(conduit);
  }
  const latticeBeacon = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.24, 0)),
    crystalCoreMat,
  );
  latticeBeacon.position.y = 2.08;
  themeGroups.lattice.add(chassisRing, latticeSlabs, latticeBeacon);

  // --- 6. SANCTUARY (Architectural Pavilion Diorama) ---
  const pavStep = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.75, 0.16, 1.75)),
    brushedTitaniumMat,
  );
  pavStep.position.y = 0.3;
  pavStep.castShadow = true;

  const colGeo = track(new THREE.CylinderGeometry(0.065, 0.08, 1.15, 16));
  for (const [cx, cz] of [
    [-0.65, -0.65],
    [0.65, -0.65],
    [-0.65, 0.65],
    [0.65, 0.65],
  ]) {
    const col = new THREE.Mesh(colGeo, timberMat);
    col.position.set(cx, 0.95, cz);
    col.castShadow = true;
    themeGroups.sanctuary.add(col);
  }

  const roofShape = new THREE.Shape();
  roofShape.moveTo(-0.98, 0);
  roofShape.lineTo(0, 0.52);
  roofShape.lineTo(0.98, 0);
  roofShape.lineTo(0.85, -0.08);
  roofShape.lineTo(0, 0.38);
  roofShape.lineTo(-0.85, -0.08);
  roofShape.closePath();
  const roofGeo = track(
    new THREE.ExtrudeGeometry(roofShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    }),
  );
  roofGeo.translate(0, 0, -0.86);
  const roofMesh = new THREE.Mesh(roofGeo, warmBrassMat);
  roofMesh.position.y = 1.52;
  roofMesh.castShadow = true;

  const hearthLantern = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.24, 24, 24)),
    crystalCoreMat,
  );
  hearthLantern.position.y = 0.85;
  themeGroups.sanctuary.add(pavStep, roofMesh, hearthLantern);

  // --- 7. LOTUS (Harmonic Blossom Mandala) ---
  const lotusBase = new THREE.Mesh(
    track(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0, 0),
          new THREE.Vector2(0.55, 0),
          new THREE.Vector2(0.32, 0.25),
          new THREE.Vector2(0.45, 0.42),
          new THREE.Vector2(0, 0.42),
        ],
        32,
      ),
    ),
    warmBrassMat,
  );
  lotusBase.position.y = 0.22;

  const petalShape = new THREE.Shape();
  petalShape.moveTo(0, 0);
  petalShape.quadraticCurveTo(0.26, 0.35, 0, 0.88);
  petalShape.quadraticCurveTo(-0.26, 0.35, 0, 0);
  const petalGeo = track(
    new THREE.ExtrudeGeometry(petalShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    }),
  );

  const lotusPetalsOuter: THREE.Mesh[] = [];
  const lotusPetalsInner: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const outerPivot = new THREE.Group();
    outerPivot.position.y = 0.65;
    outerPivot.rotation.y = (i / 8) * Math.PI * 2;
    const outerPetal = new THREE.Mesh(
      petalGeo,
      i % 2 === 0 ? warmBrassMat : brushedTitaniumMat,
    );
    outerPetal.rotation.x = 0.72;
    outerPetal.castShadow = true;
    outerPivot.add(outerPetal);
    lotusPetalsOuter.push(outerPetal);
    themeGroups.lotus.add(outerPivot);

    const innerPivot = new THREE.Group();
    innerPivot.position.y = 0.72;
    innerPivot.rotation.y = ((i + 0.5) / 8) * Math.PI * 2;
    const innerPetal = new THREE.Mesh(petalGeo, jadeMat);
    innerPetal.scale.set(0.78, 0.78, 0.78);
    innerPetal.rotation.x = 0.38;
    innerPivot.add(innerPetal);
    lotusPetalsInner.push(innerPetal);
    themeGroups.lotus.add(innerPivot);
  }
  const lotusPearl = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.24, 24, 24)),
    crystalCoreMat,
  );
  lotusPearl.position.y = 1.05;
  themeGroups.lotus.add(lotusBase, lotusPearl);

  // Add all theme groups to scene; animate scale cleanly via exponential damping
  let activeTheme: VisualizerTheme = initialTheme;
  let callActive = false;
  let targetCamPos: THREE.Vector3 | null = null;

  (Object.keys(themeGroups) as VisualizerTheme[]).forEach((key) => {
    const g = themeGroups[key];
    const isInitial = key === activeTheme;
    g.visible = isInitial;
    g.scale.setScalar(isInitial ? 1 : 0.001);
    scene.add(g);
  });

  controls.addEventListener('start', () => {
    targetCamPos = null; // Never fight manual OrbitControls
  });

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let frameId = 0;
  let disposed = false;
  const clock = new THREE.Clock();

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const delta = Math.min(clock.getDelta(), 0.1);
    const elapsed = clock.getElapsedTime();
    const cue = getCueIntensity();
    const callBoost = callActive ? 0.12 * Math.sin(elapsed * 3.4) : 0;
    const pulse = 1 + cue * 0.22 + callBoost;

    // Smooth camera preset glide
    if (targetCamPos) {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 5, delta);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 5, delta);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 5, delta);
      if (camera.position.distanceTo(targetCamPos) < 0.04) {
        targetCamPos = null;
      }
    }

    controls.update();

    // Update ambient floating motes
    for (let i = 0; i < MOTE_COUNT; i++) {
      const seed = moteSeeds[i];
      const a = seed.angle + elapsed * seed.speed * 0.4;
      const y = seed.yBase + Math.sin(elapsed * 1.1 + i) * 0.22;
      _dummy.position.set(Math.cos(a) * seed.radius, y, Math.sin(a) * seed.radius);
      _dummy.rotation.set(elapsed * 0.6 + i, elapsed * 0.4, 0);
      _dummy.scale.setScalar(seed.scale * (1 + cue * 0.35));
      _dummy.updateMatrix();
      motes.setMatrixAt(i, _dummy.matrix);
    }
    motes.instanceMatrix.needsUpdate = true;

    // Smooth morph transitions between theme groups
    (Object.keys(themeGroups) as VisualizerTheme[]).forEach((key) => {
      const g = themeGroups[key];
      const targetScale = key === activeTheme ? 1 : 0.001;
      if (key === activeTheme) g.visible = true;
      const next = THREE.MathUtils.damp(g.scale.x, targetScale, 8, delta);
      g.scale.setScalar(next);
      if (key !== activeTheme && next < 0.015) {
        g.visible = false;
      }
    });

    // Theme-specific procedural kinematics
    if (activeTheme === 'beacon') {
      beaconOuterRing.rotation.x = elapsed * 0.45;
      beaconOuterRing.rotation.y = elapsed * 0.3;
      beaconInnerRing.rotation.y = -elapsed * 0.65;
      beaconInnerRing.rotation.z = elapsed * 0.35;
      beaconCore.rotation.y = elapsed * 0.8;
      beaconCore.scale.setScalar(pulse);
      beaconOrbitNodes.rotation.y = elapsed * 0.7;
    } else if (activeTheme === 'cosmic') {
      sunMesh.rotation.y = elapsed * 0.3;
      sunMesh.scale.setScalar(pulse);
      planetPivot1.rotation.y = elapsed * 0.85;
      planetPivot2.rotation.y = -elapsed * 0.45;
    } else if (activeTheme === 'botanical') {
      canopyGroup.rotation.y = Math.sin(elapsed * 0.4) * 0.08;
      canopyGroup.scale.setScalar(1 + cue * 0.08);
    } else if (activeTheme === 'harmonic') {
      vinylDisc.rotation.y = -elapsed * 1.8;
      platterMesh.rotation.y = -elapsed * 1.8;
      for (let i = 0; i < BAR_COUNT; i++) {
        const a = (i / BAR_COUNT) * Math.PI * 2;
        const wave =
          0.25 +
          Math.abs(Math.sin(elapsed * 3.8 + i * 0.55)) * (0.55 + cue * 0.9 + (callActive ? 0.25 : 0));
        _dummy.position.set(Math.cos(a) * 1.18, 0.24 + wave * 0.5, Math.sin(a) * 1.18);
        _dummy.rotation.set(0, -a, 0);
        _dummy.scale.set(1, wave, 1);
        _dummy.updateMatrix();
        eqBars.setMatrixAt(i, _dummy.matrix);
        _color.setHSL(0.1 + (i / BAR_COUNT) * 0.42, 0.85, 0.55);
        eqBars.setColorAt(i, _color);
      }
      eqBars.instanceMatrix.needsUpdate = true;
      if (eqBars.instanceColor) eqBars.instanceColor.needsUpdate = true;
    } else if (activeTheme === 'lattice') {
      latticeSlabs.children.forEach((slab, idx) => {
        slab.rotation.y = elapsed * (idx % 2 === 0 ? 0.5 : -0.65) + idx * 0.5;
      });
      latticeBeacon.rotation.y = elapsed;
      latticeBeacon.position.y = 2.08 + Math.sin(elapsed * 2) * 0.06;
      latticeBeacon.scale.setScalar(pulse);
    } else if (activeTheme === 'sanctuary') {
      hearthLantern.position.y = 0.85 + Math.sin(elapsed * 1.6) * 0.05;
      hearthLantern.scale.setScalar(pulse);
    } else if (activeTheme === 'lotus') {
      const breath = Math.sin(elapsed * 1.3) * 0.12 + cue * 0.2;
      lotusPetalsOuter.forEach((p) => {
        p.rotation.x = 0.72 + breath;
      });
      lotusPetalsInner.forEach((p) => {
        p.rotation.x = 0.38 + breath * 0.65;
      });
      lotusPearl.position.y = 1.05 + Math.sin(elapsed * 1.8) * 0.06;
      lotusPearl.scale.setScalar(pulse);
    }

    crystalCoreMat.emissiveIntensity = 0.65 + cue * 1.1 + (callActive ? 0.25 : 0);

    renderer.render(scene, camera);

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  const handleResize = () => {
    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 320);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', handleResize);

  const handleContextLost = (e: Event) => {
    e.preventDefault();
  };
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

  return {
    setTheme: (theme: VisualizerTheme) => {
      activeTheme = theme;
    },
    setCallActive: (active: boolean) => {
      callActive = active;
    },
    setCameraPreset: (preset: 'hero' | 'top' | 'detail') => {
      if (preset === 'hero') targetCamPos = new THREE.Vector3(4.2, 3.1, 6.2);
      else if (preset === 'top') targetCamPos = new THREE.Vector3(0.1, 7.2, 2.2);
      else targetCamPos = new THREE.Vector3(2.5, 2.1, 3.4);
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.dispose();
      for (const d of disposables) {
        d.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
