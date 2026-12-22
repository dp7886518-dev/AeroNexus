import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  Layers,
  Plane,
  RotateCcw,
  X,
} from 'lucide-react';
import type { DigitalTwinPayload } from '../../lib/api.ts';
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

const CAMERA_PRESETS: Record<CameraPresetKey, { pos: [number, number, number]; target: [number, number, number]; label: string }> = {
  overview: { pos: [34, 24, 38], target: [0, 1.5, 4], label: 'Overview' },
  terminal: { pos: [0, 11, 22], target: [0, 2, 0], label: 'Terminal' },
  runway: { pos: [-38, 12, 26], target: [0, 1, 18], label: 'Runway' },
  tower: { pos: [24, 15, -2], target: [10, 6, -5], label: 'Tower' },
  top: { pos: [0, 56, 0.5], target: [0, 0, 5], label: 'Top Down' },
};

function gateColorHex(status: string): number {
  switch (status) {
    case 'AVAILABLE':
      return 0x22c98a;
    case 'OCCUPIED':
      return 0x2785ff;
    case 'RESERVED':
      return 0x8665ff;
    case 'MAINTENANCE':
    default:
      return 0xffb547;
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
  const [showRoutes, setShowRoutes] = useState(true);
  const [showVehicles, setShowVehicles] = useState(true);
  const [showDisruptions, setShowDisruptions] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<SelectedAsset | null>(null);

  const layerStateRef = useRef({ showRoutes, showVehicles, showDisruptions, autoRotate });
  const cameraTargetRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; active: boolean }>({
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
    active: false,
  });

  useEffect(() => {
    layerStateRef.current = { showRoutes, showVehicles, showDisruptions, autoRotate };
  }, [showRoutes, showVehicles, showDisruptions, autoRotate]);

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

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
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
    scene.background = new THREE.Color(0x070b14);
    scene.fog = new THREE.FogExp2(0x070b14, 0.0095);

    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 260);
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

    // Warm/cool 3-point aviation twilight rig
    const hemi = new THREE.HemisphereLight(0x6db8ff, 0x0b1424, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.85);
    keyLight.position.set(32, 42, 26);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.left = -45;
    keyLight.shadow.camera.right = 45;
    keyLight.shadow.camera.top = 45;
    keyLight.shadow.camera.bottom = -45;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x00d9ff, 1.05);
    rimLight.position.set(-34, 18, -28);
    scene.add(rimLight);

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());

    // Extended natural ground horizon plane
    const terrain = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({
        color: 0x09111f,
        roughness: 0.95,
        metalness: 0.05,
      })
    );
    terrain.rotation.x = -Math.PI / 2;
    terrain.position.y = -0.06;
    terrain.receiveShadow = true;
    scene.add(terrain);

    // Apron deck with procedural engineering grid
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 48),
      new THREE.MeshStandardMaterial({
        map: textures.apron,
        roughness: 0.78,
        metalness: 0.12,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(0, 0, 5);
    apron.receiveShadow = true;
    scene.add(apron);

    // Runways (primary + secondary for HYD / BOM)
    const rwyLength = airportCode === 'VTZ' ? 58 : 74;
    const primaryRunway = new THREE.Mesh(
      new THREE.PlaneGeometry(rwyLength, 7.6),
      new THREE.MeshStandardMaterial({
        map: textures.runway,
        roughness: 0.82,
        metalness: 0.08,
      })
    );
    primaryRunway.rotation.x = -Math.PI / 2;
    primaryRunway.position.set(0, 0.03, 21);
    primaryRunway.receiveShadow = true;
    scene.add(primaryRunway);

    // Instanced runway edge lights
    const edgeCount = 26;
    const edgeGeo = new THREE.SphereGeometry(0.14, 6, 6);
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x00d9ff });
    const edgeLights = new THREE.InstancedMesh(edgeGeo, edgeMat, edgeCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < edgeCount / 2; i++) {
      const lx = -rwyLength * 0.46 + (i / (edgeCount / 2 - 1)) * (rwyLength * 0.92);
      dummy.position.set(lx, 0.16, 17.1);
      dummy.updateMatrix();
      edgeLights.setMatrixAt(i * 2, dummy.matrix);
      dummy.position.set(lx, 0.16, 24.9);
      dummy.updateMatrix();
      edgeLights.setMatrixAt(i * 2 + 1, dummy.matrix);
    }
    edgeLights.computeBoundingSphere();
    scene.add(edgeLights);

    if (airportCode !== 'VTZ') {
      const secondaryRunway = primaryRunway.clone();
      secondaryRunway.position.set(0, 0.03, -15.5);
      scene.add(secondaryRunway);
    }

    // Taxiway strips linking apron to runway
    const taxiMat = new THREE.MeshStandardMaterial({ color: 0x162030, roughness: 0.86, metalness: 0.08 });
    for (const tx of [-21, -7, 7, 21]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 13.5), taxiMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(tx, 0.02, 12.5);
      scene.add(strip);
    }
    const crossTaxi = new THREE.Mesh(new THREE.PlaneGeometry(58, 2.8), taxiMat);
    crossTaxi.rotation.x = -Math.PI / 2;
    crossTaxi.position.set(0, 0.025, 13.5);
    scene.add(crossTaxi);

    // Composite terminal + ATC tower + baggage depot
    const terminal = buildAirportTerminal(airportCode);
    terminal.position.set(0, 0, -2.5);
    scene.add(terminal);

    // Soft contact shadow under terminal
    const termShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 22),
      new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, depthWrite: false, opacity: 0.55 })
    );
    termShadow.rotation.x = -Math.PI / 2;
    termShadow.position.set(0, 0.015, -1);
    scene.add(termShadow);

    const clickableObjects: THREE.Object3D[] = [];
    const routesGroup = new THREE.Group();
    const vehiclesGroup = new THREE.Group();
    const disruptionGroup = new THREE.Group();
    scene.add(routesGroup, vehiclesGroup, disruptionGroup);

    // Gates wired to real DB records
    const gates = twin?.gates || [];
    const flights = twin?.flights || [];
    const disruptions = twin?.disruptions || [];

    const maxDisplayedGates = Math.max(1, gates.length);
    const gatePositions: Record<string, THREE.Vector3> = {};

    gates.forEach((g, idx) => {
      const row = idx < Math.ceil(maxDisplayedGates / 2) ? 0 : 1;
      const colCount = row === 0 ? Math.ceil(maxDisplayedGates / 2) : Math.floor(maxDisplayedGates / 2);
      const colIdx = row === 0 ? idx : idx - Math.ceil(maxDisplayedGates / 2);
      const span = Math.min(46, Math.max(18, colCount * 6.4));
      const x = colCount === 1 ? 0 : -span / 2 + (colIdx / (colCount - 1)) * span;
      const z = row === 0 ? 6.2 : 10.6;
      const status = String(g.status || 'AVAILABLE');
      const gateCode = String(g.gate_code || `G${idx + 1}`);
      const colorHex = gateColorHex(status);

      gatePositions[gateCode] = new THREE.Vector3(x, 0, z);

      // Painted apron stand pad
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 3.8),
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.28,
          transparent: true,
          opacity: 0.36,
          roughness: 0.45,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(x, 0.04, z);
      scene.add(pad);

      // Glowing stand border ring
      const border = new THREE.Mesh(
        new THREE.RingGeometry(1.78, 1.98, 4),
        new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide })
      );
      border.rotation.x = -Math.PI / 2;
      border.rotation.z = Math.PI / 4;
      border.position.set(x, 0.05, z);
      scene.add(border);

      // Jetbridge connector pylon linking terminal toward front row gates
      if (row === 0) {
        const bridge = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.55, 2.8),
          new THREE.MeshStandardMaterial({ color: 0x3b4d68, metalness: 0.65, roughness: 0.32 })
        );
        bridge.position.set(x, 1.05, z - 3.3);
        scene.add(bridge);
      }

      // Clickable proxy box for gate selection
      const hitBox = new THREE.Mesh(
        new THREE.BoxGeometry(4.0, 2.2, 4.0),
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

      // Spawn parked aircraft on OCCUPIED or matched flight stands
      const matchedFlight = flights.find((f) => String(f.gate_code) === gateCode && String(f.status) !== 'CANCELLED');
      if (matchedFlight || status === 'OCCUPIED') {
        const fStatus = String(matchedFlight?.status || 'ON_TIME');
        const accent =
          fStatus === 'DELAYED' ? 0xffb547 : fStatus === 'CANCELLED' ? 0xff5268 : 0x00d9ff;
        const plane = buildAircraftModel(accent, 0.92, true);
        plane.position.set(x, 0, z);
        plane.rotation.y = row === 0 ? 0 : Math.PI;
        scene.add(plane);

        const pShadow = new THREE.Mesh(
          new THREE.PlaneGeometry(3.6, 3.6),
          new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, depthWrite: false, opacity: 0.5 })
        );
        pShadow.rotation.x = -Math.PI / 2;
        pShadow.position.set(x, 0.045, z);
        scene.add(pShadow);

        if (matchedFlight) {
          const pHit = new THREE.Mesh(
            new THREE.BoxGeometry(3.2, 2.0, 3.2),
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

    // Disruption alert beacons above impacted gates/flights
    const beaconMeshes: THREE.Mesh[] = [];
    disruptions.forEach((d, idx) => {
      const fNum = String(d.flight_number || '');
      const fMatch = flights.find((f) => String(f.flight_number) === fNum);
      const gateKey = fMatch ? String(fMatch.gate_code || '') : '';
      const anchor = gatePositions[gateKey] || new THREE.Vector3(-12 + (idx % 5) * 6, 0, -2.5);
      const sev = String(d.severity || 'MEDIUM');
      const col = sev === 'CRITICAL' ? 0xff5268 : sev === 'HIGH' ? 0xffb547 : 0x00d9ff;

      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.36, 4.8, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
      );
      beam.position.set(anchor.x, 3.0, anchor.z);
      disruptionGroup.add(beam);

      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.55, 0),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.75, roughness: 0.2 })
      );
      diamond.position.set(anchor.x, 5.8, anchor.z);
      disruptionGroup.add(diamond);
      beaconMeshes.push(diamond);
    });

    // Animated flight approach/departure curved arcs
    interface FlightArcActor {
      curve: THREE.QuadraticBezierCurve3;
      plane: THREE.Group;
      t: number;
      speed: number;
    }
    const flightActors: FlightArcActor[] = [];
    const arcSpecs: Array<{ start: [number, number, number]; mid: [number, number, number]; end: [number, number, number]; color: number }> = [
      { start: [-46, 16, 21], mid: [-18, 5, 21], end: [28, 0.9, 21], color: 0x00d9ff },
      { start: [-24, 0.9, 21], mid: [18, 8, 22], end: [48, 18, 16], color: 0x2785ff },
      { start: [38, 17, -14], mid: [8, 9, -8], end: [-36, 14, -4], color: 0x8665ff },
    ];
    arcSpecs.forEach((spec, idx) => {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(...spec.start),
        new THREE.Vector3(...spec.mid),
        new THREE.Vector3(...spec.end)
      );
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 44, 0.08, 6, false),
        new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.45 })
      );
      routesGroup.add(tube);

      const airborne = buildAircraftModel(spec.color, 0.78, false);
      routesGroup.add(airborne);
      flightActors.push({
        curve,
        plane: airborne,
        t: idx * 0.34,
        speed: 0.085 + idx * 0.015,
      });
    });

    // Ground service vehicles cruising along apron service lane
    const vehicleActors: Array<{ mesh: THREE.Group; z: number; speed: number; offset: number }> = [];
    for (let i = 0; i < 4; i++) {
      const kind = i % 2 === 0 ? 'fuel' : 'tug';
      const veh = buildServiceVehicle(kind);
      const z = i < 2 ? 13.4 : 3.2;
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
      if (Math.hypot(dx, dy) > 6) return; // Ignore drags/orbits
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

      // Damped camera preset transitions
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
        if (radarPivot) radarPivot.rotation.y += dt * 1.4;

        beaconMeshes.forEach((b, idx) => {
          b.rotation.y += dt * 1.6;
          b.position.y = 5.8 + Math.sin(elapsed * 2.8 + idx) * 0.25;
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
    <div className="relative rounded-2xl overflow-hidden border border-[#2B3F63]/70 bg-[#070B14] w-full h-[520px] lg:h-[580px]">
      {/* Isolated WebGL canvas mount container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal top-left hub identification overlay (zero backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 anx-overlay-surface rounded-lg px-3.5 py-2">
        <div className="flex items-center gap-2 text-xs font-mono text-[#00D9FF]">
          <span>{airportCode} Digital Twin</span>
          <span className="text-[#4E6485]">·</span>
          <span className="text-[#91A0B5]">SIMULATED 3D</span>
        </div>
        <div className="mt-0.5 text-[11px] text-[#91A0B5]">
          Drag to orbit · Scroll to zoom · Click gate or aircraft to inspect
        </div>
      </div>

      {/* Selected asset detail drawer (top-right, only appears after click) */}
      {selectedAsset && (
        <div className="absolute top-4 right-4 z-20 anx-overlay-surface rounded-xl p-4 w-[272px] max-w-[calc(100%-2rem)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-mono text-[#00D9FF]">
                {selectedAsset.kind === 'gate' ? 'Gate Stand · SIMULATED' : 'Aircraft · SIMULATED'}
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
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[min(94%,880px)] w-fit">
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
