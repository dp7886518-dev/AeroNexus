import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  Layers,
  Moon,
  Plane,
  RotateCcw,
  Sun,
  Sunset,
  X,
} from 'lucide-react';
import type { DigitalTwinPayload } from '../../lib/api.ts';
import { formatIstClock } from '../../lib/time.ts';
import {
  afterDraw,
  createStudioEnvironment,
  detectWebGLSupport,
  disposeObject3D,
  prefersReducedMotion,
} from './webglUtils.ts';
import {
  buildAircraftModel,
  buildAirportTerminal,
  buildAirsideSupportComplex,
  buildApronStandMarking,
  buildJetbridge,
  buildServiceVehicle,
  createProceduralTextures,
} from './proceduralModels.ts';

interface AirportDigitalTwin3DProps {
  airportCode: string;
  twin: DigitalTwinPayload | null;
  onSelectGate?: (gateId: string) => void;
}

type SelectedAsset =
  | {
      kind: 'gate';
      id: string;
      code: string;
      terminal: string;
      standType: string;
      status: string;
      compatibility: string;
    }
  | {
      kind: 'aircraft';
      id: string;
      flightNumber: string;
      airline: string;
      status: string;
      route: string;
      gate: string;
      delayMinutes: number;
      passengers: number;
      aircraftType: string;
    };

type CameraPresetKey = 'overview' | 'terminal' | 'runway' | 'tower' | 'top';
type LightingPreset = 'daylight' | 'dusk' | 'night';

const CAMERA_PRESETS: Record<CameraPresetKey, { pos: [number, number, number]; target: [number, number, number]; label: string }> = {
  overview: { pos: [34, 22, 38], target: [0, 1.5, 4], label: 'Overview' },
  terminal: { pos: [0, 10, 21], target: [0, 2, 0], label: 'Terminal' },
  runway: { pos: [-38, 11, 25], target: [0, 1, 18], label: 'Runway' },
  tower: { pos: [25, 15, -1], target: [12, 6, -8], label: 'Tower' },
  top: { pos: [0, 56, 0.5], target: [0, 0, 5], label: 'Top Down' },
};

const LIGHTING_CONFIGS: Record<
  LightingPreset,
  {
    topColor: number;
    midColor: number;
    horizonColor: number;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    fillColor: number;
    fillIntensity: number;
    fogColor: number;
    fogDensity: number;
    exposure: number;
    envIntensity: number;
  }
> = {
  daylight: {
    topColor: 0x2c6db8,
    midColor: 0x6ea9df,
    horizonColor: 0xd4e6f6,
    sunColor: 0xfff5e4,
    sunIntensity: 2.25,
    sunPos: [38, 52, 34],
    hemiSky: 0xafd7ff,
    hemiGround: 0x5c6e4b,
    hemiIntensity: 1.05,
    fillColor: 0xc2defa,
    fillIntensity: 0.48,
    fogColor: 0xd0e2f2,
    fogDensity: 0.0038,
    exposure: 1.06,
    envIntensity: 0.85,
  },
  dusk: {
    topColor: 0x1e325c,
    midColor: 0x875d6d,
    horizonColor: 0xe6a870,
    sunColor: 0xffb36b,
    sunIntensity: 2.1,
    sunPos: [48, 16, 26],
    hemiSky: 0x8fb0e3,
    hemiGround: 0x3b3536,
    hemiIntensity: 0.82,
    fillColor: 0x7aa4db,
    fillIntensity: 0.52,
    fogColor: 0x8a7076,
    fogDensity: 0.0046,
    exposure: 1.08,
    envIntensity: 0.72,
  },
  night: {
    topColor: 0x050b18,
    midColor: 0x0c1b36,
    horizonColor: 0x193152,
    sunColor: 0x9ec4f8,
    sunIntensity: 0.95,
    sunPos: [-32, 36, 28],
    hemiSky: 0x3c5f94,
    hemiGround: 0x111722,
    hemiIntensity: 0.65,
    fillColor: 0xffd599,
    fillIntensity: 0.42,
    fogColor: 0x0c172a,
    fogDensity: 0.0052,
    exposure: 1.15,
    envIntensity: 0.45,
  },
};

function gateColorHex(status: string): number {
  switch (status) {
    case 'AVAILABLE':
      return 0x16a34a;
    case 'OCCUPIED':
      return 0x2563eb;
    case 'RESERVED':
      return 0x7c3aed;
    case 'MAINTENANCE':
    default:
      return 0xd97706;
  }
}

const _tmpVec = new THREE.Vector3();
const _tmpNext = new THREE.Vector3();
const _tmpLook = new THREE.Matrix4();
const _worldUp = new THREE.Vector3(0, 1, 0);

export default function AirportDigitalTwin3D({
  airportCode,
  twin,
}: AirportDigitalTwin3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [activePreset, setActivePreset] = useState<CameraPresetKey>('overview');
  const [lightingPreset, setLightingPreset] = useState<LightingPreset>('daylight');
  const [showRoutes, setShowRoutes] = useState(true);
  const [showVehicles, setShowVehicles] = useState(true);
  const [showDisruptions, setShowDisruptions] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<SelectedAsset | null>(null);
  const [istClock, setIstClock] = useState<string>(() => formatIstClock());

  useEffect(() => {
    const tick = () => setIstClock(formatIstClock());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const layerStateRef = useRef({ showRoutes, showVehicles, showDisruptions, autoRotate });
  const cameraTargetRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; active: boolean }>({
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
    active: false,
  });

  // Live lighting handle refs so switching Day/Dusk/Night updates immediately without rebuilding meshes
  const lightingRefs = useRef<{
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    hemi: THREE.HemisphereLight;
    sun: THREE.DirectionalLight;
    fill: THREE.DirectionalLight;
    skyMat: THREE.ShaderMaterial;
  } | null>(null);

  useEffect(() => {
    layerStateRef.current = { showRoutes, showVehicles, showDisruptions, autoRotate };
  }, [showRoutes, showVehicles, showDisruptions, autoRotate]);

  const applyLightingToScene = useCallback((mode: LightingPreset) => {
    const refs = lightingRefs.current;
    if (!refs) return;
    const cfg = LIGHTING_CONFIGS[mode];
    refs.scene.background = new THREE.Color(cfg.horizonColor);
    refs.scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
    refs.scene.environmentIntensity = cfg.envIntensity;

    refs.hemi.color.setHex(cfg.hemiSky);
    refs.hemi.groundColor.setHex(cfg.hemiGround);
    refs.hemi.intensity = cfg.hemiIntensity;

    refs.sun.color.setHex(cfg.sunColor);
    refs.sun.intensity = cfg.sunIntensity;
    refs.sun.position.set(...cfg.sunPos);

    refs.fill.color.setHex(cfg.fillColor);
    refs.fill.intensity = cfg.fillIntensity;

    refs.renderer.toneMappingExposure = cfg.exposure;

    refs.skyMat.uniforms.uTopColor.value.setHex(cfg.topColor);
    refs.skyMat.uniforms.uMidColor.value.setHex(cfg.midColor);
    refs.skyMat.uniforms.uHorizonColor.value.setHex(cfg.horizonColor);
    refs.skyMat.uniforms.uSunDir.value.set(...cfg.sunPos).normalize();
    refs.skyMat.uniforms.uSunColor.value.setHex(cfg.sunColor);
  }, []);

  useEffect(() => {
    applyLightingToScene(lightingPreset);
  }, [lightingPreset, applyLightingToScene]);

  const applyCameraPreset = useCallback((key: CameraPresetKey) => {
    const p = CAMERA_PRESETS[key];
    setActivePreset(key);
    cameraTargetRef.current.pos.set(...p.pos);
    cameraTargetRef.current.target.set(...p.target);
    cameraTargetRef.current.active = true;
  }, []);

  // Keyboard shortcut H toggles control dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSelectedAsset(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setSelectedAsset(null);
  }, [airportCode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { supported, isSoftwareGl } = detectWebGLSupport();
    if (!supported) {
      setFallbackMode(true);
      return;
    }

    const reducedMotion = prefersReducedMotion();
    let disposed = false;
    let frameId = 0;
    let timeoutId = 0;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallbackMode(true);
      return;
    }

    const initCfg = LIGHTING_CONFIGS[lightingPreset];
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initCfg.exposure;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallbackMode(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initCfg.horizonColor);
    scene.fog = new THREE.FogExp2(initCfg.fogColor, initCfg.fogDensity);
    scene.environmentIntensity = initCfg.envIntensity;

    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 320);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 12;
    controls.maxDistance = 88;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.autoRotateSpeed = 0.55;
    controls.addEventListener('start', () => {
      cameraTargetRef.current.active = false;
    });

    // Procedural atmospheric sky dome
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(initCfg.topColor) },
        uMidColor: { value: new THREE.Color(initCfg.midColor) },
        uHorizonColor: { value: new THREE.Color(initCfg.horizonColor) },
        uSunDir: { value: new THREE.Vector3(...initCfg.sunPos).normalize() },
        uSunColor: { value: new THREE.Color(initCfg.sunColor) },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.25, h));
          sky = mix(sky, uTopColor, smoothstep(0.25, 0.88, h));
          float sunAmt = max(dot(normalize(vWorldDir), uSunDir), 0.0);
          sky += uSunColor * pow(sunAmt, 42.0) * 0.42;
          sky += uSunColor * pow(sunAmt, 6.0) * 0.09;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(180, 24, 16), skyMat);
    scene.add(skyDome);

    // Outdoor Daylight / Dusk / Night Lighting Rig
    const hemi = new THREE.HemisphereLight(initCfg.hemiSky, initCfg.hemiGround, initCfg.hemiIntensity);
    scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(initCfg.sunColor, initCfg.sunIntensity);
    sunLight.position.set(...initCfg.sunPos);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.left = -46;
    sunLight.shadow.camera.right = 46;
    sunLight.shadow.camera.top = 46;
    sunLight.shadow.camera.bottom = -46;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(initCfg.fillColor, initCfg.fillIntensity);
    fillLight.position.set(-34, 22, -26);
    scene.add(fillLight);

    lightingRefs.current = {
      scene,
      renderer,
      hemi,
      sun: sunLight,
      fill: fillLight,
      skyMat,
    };

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());

    // 1. Mowed grass airfield ground plane
    const terrain = new THREE.Mesh(
      new THREE.PlaneGeometry(280, 280),
      new THREE.MeshStandardMaterial({
        map: textures.grassTerrain,
        roughness: 0.94,
        metalness: 0.02,
      })
    );
    terrain.rotation.x = -Math.PI / 2;
    terrain.position.y = -0.05;
    terrain.receiveShadow = true;
    scene.add(terrain);

    // 2. Sun-lit poured concrete aircraft apron with dark expansion joints
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 36),
      new THREE.MeshStandardMaterial({
        map: textures.apron,
        roughness: 0.84,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, 0, 2);
    apron.receiveShadow = true;
    scene.add(apron);

    // Apron perimeter yellow/black boundary safety stripe
    const apronEdgeLine = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 0.28),
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.65 })
    );
    apronEdgeLine.rotation.x = -Math.PI / 2;
    apronEdgeLine.position.set(0, 0.015, 19.8);
    scene.add(apronEdgeLine);

    // Airport structural metadata from DB
    const apRecord = (twin?.airport || {}) as Record<string, unknown>;
    const runwaysCount = Math.max(1, Number(apRecord.runways_count ?? (airportCode === 'VTZ' ? 1 : 2)));
    const terminalsCount = Math.max(1, Number(apRecord.terminals_count ?? (airportCode === 'BOM' ? 2 : 1)));
    const country = String(apRecord.country ?? '');

    // 3. Weathered ICAO asphalt Runways (1, 2, or 3+ runways tailored per hub)
    const rwyLength = runwaysCount === 1 ? 62 : runwaysCount >= 3 ? 82 : 76;
    const primaryRunway = new THREE.Mesh(
      new THREE.PlaneGeometry(rwyLength, 7.6),
      new THREE.MeshStandardMaterial({
        map: textures.runway,
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    primaryRunway.rotation.x = -Math.PI / 2;
    primaryRunway.position.set(0, 0.03, 24.5);
    primaryRunway.receiveShadow = true;
    scene.add(primaryRunway);

    // Instanced aviation runway edge & threshold lights (white / amber / green / red)
    const edgeCount = 32;
    const edgeGeo = new THREE.SphereGeometry(0.13, 6, 6);
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const edgeLights = new THREE.InstancedMesh(edgeGeo, edgeMat, edgeCount);
    const dummy = new THREE.Object3D();
    const edgeColor = new THREE.Color();
    for (let i = 0; i < edgeCount / 2; i++) {
      const frac = i / (edgeCount / 2 - 1);
      const lx = -rwyLength * 0.47 + frac * (rwyLength * 0.94);
      const isThreshold = i === 0 || i === edgeCount / 2 - 1;
      const isCautionZone = frac > 0.78 || frac < 0.22;
      edgeColor.setHex(isThreshold ? 0x22c55e : isCautionZone ? 0xf59e0b : 0xf8fafc);

      dummy.position.set(lx, 0.14, 20.6);
      dummy.updateMatrix();
      edgeLights.setMatrixAt(i * 2, dummy.matrix);
      edgeLights.setColorAt(i * 2, edgeColor);

      dummy.position.set(lx, 0.14, 28.4);
      dummy.updateMatrix();
      edgeLights.setMatrixAt(i * 2 + 1, dummy.matrix);
      edgeLights.setColorAt(i * 2 + 1, edgeColor);
    }
    if (edgeLights.instanceColor) edgeLights.instanceColor.needsUpdate = true;
    edgeLights.computeBoundingSphere();
    scene.add(edgeLights);

    // 4-light PAPI precision approach path indicator box beside runway touchdown
    for (let p = 0; p < 4; p++) {
      const papiHousing = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.24, 0.34),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 })
      );
      papiHousing.position.set(-rwyLength * 0.32, 0.12, 19.6 - p * 0.55);
      scene.add(papiHousing);

      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 8),
        new THREE.MeshBasicMaterial({ color: p < 2 ? 0xffffff : 0xef4444 })
      );
      lamp.position.set(-rwyLength * 0.32, 0.16, 19.6 - p * 0.55);
      scene.add(lamp);
    }

    if (runwaysCount >= 2) {
      const secondaryRunway = primaryRunway.clone();
      secondaryRunway.position.set(0, 0.03, -22.5);
      scene.add(secondaryRunway);
    }
    if (runwaysCount >= 3) {
      const thirdRunway = primaryRunway.clone();
      thirdRunway.position.set(0, 0.03, 35.8);
      scene.add(thirdRunway);
    }

    // 4. Asphalt Taxiway Network + Crisp Yellow ICAO Centerlines & Hold-Short Bars
    const taxiAsphaltMat = new THREE.MeshStandardMaterial({
      color: 0x39404a,
      roughness: 0.88,
      metalness: 0.04,
    });
    const taxiYellowMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });
    const holdWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });

    for (const tx of [-22, -7.5, 7.5, 22]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 12.2), taxiAsphaltMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(tx, 0.02, 16.2);
      strip.receiveShadow = true;
      scene.add(strip);

      const centerline = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 11.4), taxiYellowMat);
      centerline.rotation.x = -Math.PI / 2;
      centerline.position.set(tx, 0.032, 16.2);
      scene.add(centerline);

      // Runway Hold-Short double yellow bars
      for (const hOff of [19.8, 20.1]) {
        const holdBar = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.14), taxiYellowMat);
        holdBar.rotation.x = -Math.PI / 2;
        holdBar.position.set(tx, 0.035, hOff);
        scene.add(holdBar);
      }
    }

    const crossTaxi = new THREE.Mesh(new THREE.PlaneGeometry(60, 3.0), taxiAsphaltMat);
    crossTaxi.rotation.x = -Math.PI / 2;
    crossTaxi.position.set(0, 0.024, 15.6);
    crossTaxi.receiveShadow = true;
    scene.add(crossTaxi);

    const crossCenterline = new THREE.Mesh(new THREE.PlaneGeometry(58, 0.16), taxiYellowMat);
    crossCenterline.rotation.x = -Math.PI / 2;
    crossCenterline.position.set(0, 0.034, 15.6);
    scene.add(crossCenterline);

    const holdEdge = new THREE.Mesh(new THREE.PlaneGeometry(58, 0.1), holdWhiteMat);
    holdEdge.rotation.x = -Math.PI / 2;
    holdEdge.position.set(0, 0.033, 14.15);
    scene.add(holdEdge);

    // 5. Hub-Specific Architectural Terminal + VFR ATC Tower + Airside Support Complex
    const terminal = buildAirportTerminal(airportCode, textures.terminalFacade, {
      terminalsCount,
      runwaysCount,
      country,
    });
    terminal.position.set(0, 0, -4.8);
    scene.add(terminal);

    const supportComplex = buildAirsideSupportComplex();
    scene.add(supportComplex);

    // Soft grounded shadow beneath main terminal
    const termShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 22),
      new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, depthWrite: false, opacity: 0.35 })
    );
    termShadow.rotation.x = -Math.PI / 2;
    termShadow.position.set(0, 0.015, -4.5);
    scene.add(termShadow);

    // 6. Landscaped Trees along Landside Boulevard & Airfield Perimeter (InstancedMesh)
    const treePositions: Array<[number, number, number]> = [
      [-21, -13.2, 1.05], [-17.5, -13.4, 0.92], [-14, -13.1, 1.1],
      [14, -13.2, 1.0], [17.8, -13.5, 1.12], [21.5, -13.2, 0.95],
      [-35, -8, 1.2], [-37, -4, 1.05], [-36, 1, 1.15],
      [36, -6, 1.1], [37.5, -2, 0.98], [36.5, 3, 1.18],
      [-28, -15.5, 1.08], [24, -15.2, 1.12], [0, -14.8, 0.96],
    ];
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.16, 0.95, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.92 });
    const foliageGeo = new THREE.ConeGeometry(0.75, 1.9, 8);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x3b6935, roughness: 0.85 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const canopies = new THREE.InstancedMesh(foliageGeo, foliageMat, treePositions.length);
    trunks.castShadow = !isSoftwareGl;
    canopies.castShadow = !isSoftwareGl;

    const treeDummy = new THREE.Object3D();
    treePositions.forEach(([tx, tz, sc], idx) => {
      treeDummy.position.set(tx, 0.48 * sc, tz);
      treeDummy.scale.setScalar(sc);
      treeDummy.updateMatrix();
      trunks.setMatrixAt(idx, treeDummy.matrix);

      treeDummy.position.set(tx, 1.45 * sc, tz);
      treeDummy.scale.set(sc, sc * 1.05, sc);
      treeDummy.updateMatrix();
      canopies.setMatrixAt(idx, treeDummy.matrix);
    });
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    scene.add(trunks, canopies);

    const clickableObjects: THREE.Object3D[] = [];
    const routesGroup = new THREE.Group();
    const vehiclesGroup = new THREE.Group();
    const disruptionGroup = new THREE.Group();
    scene.add(routesGroup, vehiclesGroup, disruptionGroup);

    // 7. Gates, Painted ICAO Stand Bays, Articulated Jetbridges & Real Airline Liveries
    const gates = twin?.gates || [];
    const flights = twin?.flights || [];
    const disruptions = twin?.disruptions || [];

    const maxDisplayedGates = Math.max(1, gates.length);
    const gatePositions: Record<string, THREE.Vector3> = {};

    gates.forEach((g, idx) => {
      const row = idx < Math.ceil(maxDisplayedGates / 2) ? 0 : 1;
      const colCount = row === 0 ? Math.ceil(maxDisplayedGates / 2) : Math.floor(maxDisplayedGates / 2);
      const colIdx = row === 0 ? idx : idx - Math.ceil(maxDisplayedGates / 2);
      const span = Math.min(44, Math.max(18, colCount * 6.4));
      const x = colCount === 1 ? 0 : -span / 2 + (colIdx / (colCount - 1)) * span;
      const z = row === 0 ? 4.8 : 10.2;
      const status = String(g.status || 'AVAILABLE');
      const gateCode = String(g.gate_code || `G${idx + 1}`);
      const colorHex = gateColorHex(status);

      gatePositions[gateCode] = new THREE.Vector3(x, 0, z);

      // Authentic painted concrete stand bay (yellow lead-in, stop bars, red wingtip safety box)
      const standDecal = buildApronStandMarking(gateCode, colorHex);
      standDecal.position.set(x, 0.03, z);
      if (row === 1) standDecal.rotation.z = Math.PI;
      scene.add(standDecal);

      // Articulated glazed Passenger Boarding Bridge connecting terminal concourse to contact stands
      if (row === 0) {
        const bridge = buildJetbridge(3.15);
        bridge.position.set(x - 0.55, 0, z - 3.05);
        bridge.rotation.y = 0.08;
        scene.add(bridge);
      }

      // Clickable proxy box for gate selection (layer 1)
      const hitBox = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 2.2, 4.2),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitBox.position.set(x, 1.1, z);
      hitBox.layers.set(1);
      hitBox.userData.selection = {
        kind: 'gate',
        id: String(g.id),
        code: gateCode,
        terminal: String(g.terminal || 'T1'),
        standType: String(g.stand_type || 'CONTACT'),
        status,
        compatibility: String(g.aircraft_compatibility || 'A320 / B737'),
      } satisfies SelectedAsset;
      scene.add(hitBox);
      clickableObjects.push(hitBox);

      // Spawn parked civil airliner in authentic carrier livery
      const matchedFlight = flights.find((f) => String(f.gate_code) === gateCode && String(f.status) !== 'CANCELLED');
      if (matchedFlight || status === 'OCCUPIED') {
        const fStatus = String(matchedFlight?.status || 'ON_TIME');
        const accent =
          fStatus === 'DELAYED' ? 0xd97706 : fStatus === 'CANCELLED' ? 0xdc2626 : 0x1d4ed8;
        const plane = buildAircraftModel(accent, 0.94, true, {
          airline: matchedFlight ? String(matchedFlight.airline) : 'IndiGo',
          aircraftType: matchedFlight ? String(matchedFlight.aircraft_type || '') : 'A320neo',
          realistic: true,
        });
        plane.position.set(x, 0, z);
        plane.rotation.y = row === 0 ? 0 : Math.PI;
        scene.add(plane);

        const pShadow = new THREE.Mesh(
          new THREE.PlaneGeometry(3.8, 3.8),
          new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, depthWrite: false, opacity: 0.42 })
        );
        pShadow.rotation.x = -Math.PI / 2;
        pShadow.position.set(x, 0.036, z);
        scene.add(pShadow);

        if (matchedFlight) {
          const pHit = new THREE.Mesh(
            new THREE.BoxGeometry(3.4, 2.0, 3.4),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          pHit.position.set(x, 1.2, z);
          pHit.layers.set(1);
          pHit.userData.selection = {
            kind: 'aircraft',
            id: String(matchedFlight.id),
            flightNumber: String(matchedFlight.flight_number),
            airline: String(matchedFlight.airline),
            status: fStatus,
            route: `${String(matchedFlight.origin_code)} → ${String(matchedFlight.destination_code)}`,
            gate: gateCode,
            delayMinutes: Number(matchedFlight.delay_minutes || 0),
            passengers: Number(matchedFlight.passenger_count || 0),
            aircraftType: String(matchedFlight.aircraft_type || 'A320neo'),
          } satisfies SelectedAsset;
          scene.add(pHit);
          clickableObjects.push(pHit);
        }
      }
    });

    // 8. Disruption Operational Alert Markers
    const beaconMeshes: THREE.Mesh[] = [];
    disruptions.forEach((d, idx) => {
      const fNum = String(d.flight_number || '');
      const fMatch = flights.find((f) => String(f.flight_number) === fNum);
      const gateKey = fMatch ? String(fMatch.gate_code || '') : '';
      const anchor = gatePositions[gateKey] || new THREE.Vector3(-12 + (idx % 5) * 6, 0, -4.8);
      const sev = String(d.severity || 'MEDIUM');
      const col = sev === 'CRITICAL' ? 0xdc2626 : sev === 'HIGH' ? 0xd97706 : 0x0284c7;

      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.3, 4.6, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.34, side: THREE.DoubleSide })
      );
      beam.position.set(anchor.x, 3.0, anchor.z);
      disruptionGroup.add(beam);

      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.48, 0),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.45, roughness: 0.25 })
      );
      diamond.position.set(anchor.x, 5.7, anchor.z);
      disruptionGroup.add(diamond);
      beaconMeshes.push(diamond);
    });

    // 9. Animated Approach & Departure Flight Corridors
    interface FlightArcActor {
      curve: THREE.QuadraticBezierCurve3;
      plane: THREE.Group;
      t: number;
      speed: number;
    }
    const flightActors: FlightArcActor[] = [];
    const arcSpecs: Array<{
      start: [number, number, number];
      mid: [number, number, number];
      end: [number, number, number];
      color: number;
      airline: string;
    }> = [
      { start: [-48, 15, 24.5], mid: [-16, 4.8, 24.5], end: [28, 0.85, 24.5], color: 0x1d4ed8, airline: 'IndiGo' },
      { start: [-24, 0.85, 24.5], mid: [18, 7.5, 25.5], end: [50, 17, 19], color: 0xb91c24, airline: 'Air India' },
      { start: [40, 16, -21], mid: [8, 9, -15], end: [-38, 14, -9], color: 0xea580c, airline: 'Akasa Air' },
    ];
    arcSpecs.forEach((spec, idx) => {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(...spec.start),
        new THREE.Vector3(...spec.mid),
        new THREE.Vector3(...spec.end)
      );
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 44, 0.065, 6, false),
        new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.34 })
      );
      routesGroup.add(tube);

      const airborne = buildAircraftModel(spec.color, 0.8, false, {
        airline: spec.airline,
        realistic: true,
      });
      routesGroup.add(airborne);
      flightActors.push({
        curve,
        plane: airborne,
        t: idx * 0.34,
        speed: 0.08 + idx * 0.015,
      });
    });

    // 10. Ground Support Equipment (Yellow Pushback Tugs & Jet-A1 Fuel Tankers)
    const vehicleActors: Array<{ mesh: THREE.Group; z: number; speed: number; offset: number }> = [];
    for (let i = 0; i < 4; i++) {
      const kind = i % 2 === 0 ? 'fuel' : 'tug';
      const veh = buildServiceVehicle(kind);
      const z = i < 2 ? 13.6 : 1.5;
      veh.position.set(-20 + i * 13, 0, z);
      vehiclesGroup.add(veh);
      vehicleActors.push({
        mesh: veh,
        z,
        speed: 0.16 + i * 0.03,
        offset: i * 1.6,
      });
    }

    // Raycasting setup restricted strictly to layer 1 proxy boxes
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTime = 0;

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 65) return;
      lastHoverTime = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableObjects, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    const onPointerUp = (e: PointerEvent) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableObjects, false);
      if (hits.length > 0) {
        const sel = hits[0].object.userData.selection as SelectedAsset | undefined;
        if (sel) {
          setSelectedAsset(sel);
        }
      } else {
        setSelectedAsset(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (disposed) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const radarPivot = terminal.getObjectByName('atc_radar');
    let lastTime = performance.now();
    let elapsed = 0;

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const ls = layerStateRef.current;
      routesGroup.visible = ls.showRoutes;
      vehiclesGroup.visible = ls.showVehicles;
      disruptionGroup.visible = ls.showDisruptions;
      controls.autoRotate = !isSoftwareGl && !reducedMotion && ls.autoRotate;

      if (cameraTargetRef.current.active) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraTargetRef.current.pos.x, 5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraTargetRef.current.pos.y, 5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraTargetRef.current.pos.z, 5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraTargetRef.current.target.x, 5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraTargetRef.current.target.y, 5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraTargetRef.current.target.z, 5, dt);
        if (camera.position.distanceTo(cameraTargetRef.current.pos) < 0.15) {
          cameraTargetRef.current.active = false;
        }
      }

      controls.update();

      if (!reducedMotion) {
        if (radarPivot) radarPivot.rotation.y += dt * 1.35;

        beaconMeshes.forEach((b, idx) => {
          b.rotation.y += dt * 1.6;
          b.position.y = 5.7 + Math.sin(elapsed * 2.8 + idx) * 0.25;
        });

        flightActors.forEach((fa) => {
          fa.t = (fa.t + dt * fa.speed) % 1;
          fa.curve.getPoint(fa.t, _tmpVec);
          fa.curve.getPoint(Math.min(1, fa.t + 0.025), _tmpNext);
          fa.plane.position.copy(_tmpVec);
          _tmpLook.lookAt(_tmpNext, _tmpVec, _worldUp);
          fa.plane.quaternion.setFromRotationMatrix(_tmpLook);
        });

        vehicleActors.forEach((va, idx) => {
          const span = 24;
          const x = Math.sin(elapsed * va.speed + va.offset) * span;
          const dx = Math.cos(elapsed * va.speed + va.offset);
          va.mesh.position.set(x, 0, va.z);
          va.mesh.rotation.y = dx >= 0 ? Math.PI / 2 : -Math.PI / 2;
          if (idx === 0) {
            va.mesh.position.z = va.z + Math.sin(elapsed * 0.5) * 0.15;
          }
        });
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(renderer, tick, (id) => {
          timeoutId = id;
        });
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    renderer.render(scene, camera);
    if (isSoftwareGl) {
      afterDraw(renderer, tick, (id) => {
        timeoutId = id;
      });
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      lightingRefs.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      resizeObs.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      envTex.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [airportCode, twin]);

  if (fallbackMode) {
    return (
      <div className="rounded-xl anx-panel p-8 text-center space-y-3 h-[420px] flex flex-col items-center justify-center">
        <Plane className="w-8 h-8 text-[#00D9FF]" />
        <h3 className="text-base font-display font-semibold text-[#F4F7FC]">
          WebGL 3D Viewport Unavailable
        </h3>
        <p className="text-xs text-[#91A0B5] max-w-md">
          Your browser environment does not support WebGL rendering. All gate, aircraft, baggage,
          and crew controls remain fully functional in the structured tables below.
        </p>
      </div>
    );
  }

  return (
    <div className="relative rounded-2xl overflow-hidden border border-[#2B3F63]/70 bg-[#C9DFF4] w-full h-[520px] lg:h-[580px]">
      {/* Isolated WebGL canvas mount container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal top-left hub identification overlay (zero backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 anx-overlay-surface rounded-lg px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#00D9FF]">
          <span>
            {airportCode}
            {twin?.airport?.city ? ` · ${String(twin.airport.city)}` : ''} Digital Twin
          </span>
          <span className="text-[#4E6485]">·</span>
          <span className="text-[#CBD6E6] uppercase">{lightingPreset}</span>
          <span className="text-[#4E6485]">·</span>
          <span className="text-[#22C98A] tabular-nums">{istClock} IST</span>
        </div>
        <div className="mt-0.5 text-[11px] text-[#91A0B5]">
          Drag to orbit · Scroll to zoom · Click stand or aircraft to inspect
        </div>
      </div>

      {/* Selected asset detail drawer (top-right, only appears after click) */}
      {selectedAsset && (
        <div className="absolute top-4 right-4 z-20 anx-overlay-surface rounded-xl p-4 w-[272px] max-w-[calc(100%-2rem)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-mono text-[#00D9FF]">
                {selectedAsset.kind === 'gate' ? 'Gate Stand · ARCHITECTURAL' : 'Aircraft · LIVE STAND'}
              </p>
              <h3 className="mt-0.5 text-base font-display font-semibold text-[#F4F7FC]">
                {selectedAsset.kind === 'gate'
                  ? `Gate ${selectedAsset.code}`
                  : selectedAsset.flightNumber}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAsset(null)}
              aria-label="Close inspector"
              className="text-[#91A0B5] hover:text-[#F4F7FC] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {selectedAsset.kind === 'gate' ? (
            <dl className="mt-3 pt-3 border-t border-[#1D2B44] grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <dt className="text-[#91A0B5]">Status</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5">{selectedAsset.status}</dd>
              </div>
              <div>
                <dt className="text-[#91A0B5]">Terminal</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5">{selectedAsset.terminal}</dd>
              </div>
              <div>
                <dt className="text-[#91A0B5]">Stand Type</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5">{selectedAsset.standType}</dd>
              </div>
              <div>
                <dt className="text-[#91A0B5]">Aircraft</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5 truncate">{selectedAsset.compatibility}</dd>
              </div>
            </dl>
          ) : (
            <dl className="mt-3 pt-3 border-t border-[#1D2B44] grid grid-cols-2 gap-2.5 text-xs">
              <div className="col-span-2">
                <dt className="text-[#91A0B5]">Carrier · Route</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5">
                  {selectedAsset.airline} · {selectedAsset.route}
                </dd>
              </div>
              <div>
                <dt className="text-[#91A0B5]">Status</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5">
                  {selectedAsset.status.replace('_', ' ')}
                  {selectedAsset.delayMinutes > 0 ? ` (+${selectedAsset.delayMinutes}m)` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-[#91A0B5]">Stand / Gate</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5">{selectedAsset.gate}</dd>
              </div>
              <div>
                <dt className="text-[#91A0B5]">Airframe</dt>
                <dd className="font-mono text-[#F4F7FC] mt-0.5">{selectedAsset.aircraftType}</dd>
              </div>
              <div>
                <dt className="text-[#91A0B5]">Passengers</dt>
                <dd className="font-mono tabular-nums text-[#F4F7FC] mt-0.5">{selectedAsset.passengers}</dd>
              </div>
            </dl>
          )}
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[min(96%,980px)] w-fit">
        <button
          type="button"
          onClick={() => setDockOpen((prev) => !prev)}
          className="anx-overlay-surface border-b-0 rounded-t-lg px-3 py-1 text-[11px] font-medium text-[#91A0B5] hover:text-[#F4F7FC] inline-flex items-center gap-1.5 cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{dockOpen ? 'Hide Controls' : 'Show Controls'}</span>
        </button>

        {dockOpen && (
          <div className="anx-overlay-surface rounded-xl px-3 py-2 flex flex-wrap items-center justify-center gap-2">
            {/* Lighting / Time-of-day architectural presets */}
            <div className="flex items-center gap-1 pr-2 border-r border-[#1D2B44]">
              {(
                [
                  { id: 'daylight', label: 'Day', icon: Sun },
                  { id: 'dusk', label: 'Dusk', icon: Sunset },
                  { id: 'night', label: 'Night', icon: Moon },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLightingPreset(item.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      lightingPreset === item.id
                        ? 'bg-[#FFB547] text-[#050C17]'
                        : 'text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338]'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Camera presets */}
            <div className="flex items-center gap-1 pr-2 border-r border-[#1D2B44]">
              <Camera className="w-3.5 h-3.5 text-[#91A0B5] mr-1 hidden sm:block" />
              {(Object.keys(CAMERA_PRESETS) as CameraPresetKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyCameraPreset(key)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    activePreset === key
                      ? 'bg-[#2785FF] text-[#050C17]'
                      : 'text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338]'
                  }`}
                >
                  {CAMERA_PRESETS[key].label}
                </button>
              ))}
            </div>

            {/* Layer toggles */}
            <div className="flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-[#91A0B5] mr-1 hidden sm:block" />
              <button
                type="button"
                onClick={() => setShowRoutes((v) => !v)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  showRoutes ? 'bg-[#00D9FF]/20 text-[#00D9FF]' : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                Routes
              </button>
              <button
                type="button"
                onClick={() => setShowVehicles((v) => !v)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  showVehicles ? 'bg-[#FFB547]/20 text-[#FFB547]' : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                Vehicles
              </button>
              <button
                type="button"
                onClick={() => setShowDisruptions((v) => !v)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  showDisruptions ? 'bg-[#FF5268]/20 text-[#FF5268]' : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Alerts</span>
              </button>
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  autoRotate ? 'bg-[#8665FF]/20 text-[#B4A0FF]' : 'text-[#91A0B5] hover:text-[#F4F7FC]'
                }`}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Orbit</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
