import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  afterDraw,
  createStudioEnvironment,
  detectWebGLSupport,
  disposeObject3D,
  latLngToVector3,
  prefersReducedMotion,
  vector3ToLatLng,
} from './webglUtils.ts';
import {
  buildAircraftModel,
  buildSatelliteModel,
  createProceduralTextures,
} from './proceduralModels.ts';
import {
  computeFlightProfile,
  computeSatelliteLinkVector,
  evaluateWeatherAt,
  FEATURED_LABEL_CODES,
  GLOBAL_CORRIDORS,
  GLOBAL_WEATHER_CELLS,
  haversineDistanceKm,
  interpolateGreatCircle,
  latLngAltToEcefKm,
  type FlightCorridorDef,
  type FlightTelemetrySnapshot,
  type SatelliteTelemetry,
} from './flightCorridors.ts';
import type { AirportRecord } from '../../types.ts';

export interface GlobeCameraCommand {
  id: number;
  type:
    | 'ZOOM_IN'
    | 'ZOOM_OUT'
    | 'RESET_WORLD'
    | 'FOCUS_INDIA'
    | 'FOCUS_AIRPORT'
    | 'FOCUS_CORRIDOR'
    | 'FOLLOW_FLIGHT';
  lat?: number;
  lng?: number;
  lat2?: number;
  lng2?: number;
  distance?: number;
}

interface ProjectedLabel {
  code: string;
  x: number;
  y: number;
  isPrimary: boolean;
  isActive: boolean;
  isIndia: boolean;
  role?: 'ORIGIN' | 'DEST';
}

interface ProjectedFlightTag {
  x: number;
  y: number;
  callsign: string;
  pct: number;
  nearest: string;
  fl?: string;
}

interface ProjectedSatTag {
  name: string;
  shell: 'LEO' | 'MEO' | 'GEO';
  altKm: number;
  x: number;
  y: number;
  colorHex: string;
  isLinked: boolean;
}

interface ProjectedWeatherTag {
  id: string;
  label: string;
  windKts: number;
  severity: 'SEVERE' | 'MODERATE' | 'ADVISORY';
  colorHex: string;
  x: number;
  y: number;
}

interface OrbitalHeroSceneProps {
  activeAirportCode: string;
  airports?: AirportRecord[];
  compact?: boolean;
  interactive?: boolean;
  regionFilter?: 'ALL' | 'INDIA' | 'INTERNATIONAL';
  globeMode?: 'SATELLITE' | 'HYBRID' | 'TERRAIN' | 'AIRPLANE_WAY' | 'WEATHER' | 'NIGHT' | 'MAP' | 'WIREFRAME';
  showCorridors?: boolean;
  showLabels?: boolean;
  showSatellites?: boolean;
  showArchOverlay?: boolean;
  selectedCorridorId?: string | null;
  isolatedAirportCode?: string | null;
  flightPlaying?: boolean;
  scrubRequest?: { id: number; progress: number } | null;
  cameraCommand?: GlobeCameraCommand | null;
  onSelectAirportNode?: (airportCode: string) => void;
  onSelectCorridor?: (corridorId: string) => void;
  onFlightTelemetry?: (snapshot: FlightTelemetrySnapshot | null) => void;
  onSatelliteTelemetry?: (satellites: SatelliteTelemetry[]) => void;
  className?: string;
}

interface CoordNode {
  code: string;
  lat: number;
  lng: number;
  country: string;
  city: string;
}

interface SatelliteSpec {
  name: string;
  shell: 'LEO' | 'MEO' | 'GEO';
  altKm: number;
  orbitRadius: number;
  inclinationRad: number;
  ascNodeRad: number;
  phaseRad: number;
  speed: number;
  color: number;
  colorHex: string;
}

const FALLBACK_HUBS: CoordNode[] = [
  { code: 'HYD', lat: 17.2403, lng: 78.4294, country: 'India', city: 'Hyderabad' },
  { code: 'BOM', lat: 19.0896, lng: 72.8656, country: 'India', city: 'Mumbai' },
  { code: 'VTZ', lat: 17.7212, lng: 83.2245, country: 'India', city: 'Visakhapatnam' },
  { code: 'DEL', lat: 28.5562, lng: 77.1, country: 'India', city: 'New Delhi' },
  { code: 'BLR', lat: 13.1986, lng: 77.7066, country: 'India', city: 'Bengaluru' },
  { code: 'MAA', lat: 12.9941, lng: 80.1709, country: 'India', city: 'Chennai' },
  { code: 'CCU', lat: 22.6547, lng: 88.4467, country: 'India', city: 'Kolkata' },
  { code: 'COK', lat: 10.152, lng: 76.4019, country: 'India', city: 'Kochi' },
  { code: 'DXB', lat: 25.2532, lng: 55.3657, country: 'United Arab Emirates', city: 'Dubai' },
  { code: 'DOH', lat: 25.2731, lng: 51.6081, country: 'Qatar', city: 'Doha' },
  { code: 'IST', lat: 41.2753, lng: 28.7519, country: 'Turkey', city: 'Istanbul' },
  { code: 'SIN', lat: 1.3644, lng: 103.9915, country: 'Singapore', city: 'Singapore' },
  { code: 'BKK', lat: 13.6811, lng: 100.7473, country: 'Thailand', city: 'Bangkok' },
  { code: 'HKG', lat: 22.308, lng: 113.9185, country: 'Hong Kong', city: 'Hong Kong' },
  { code: 'ICN', lat: 37.4602, lng: 126.4407, country: 'South Korea', city: 'Seoul' },
  { code: 'NRT', lat: 35.7647, lng: 140.3864, country: 'Japan', city: 'Tokyo' },
  { code: 'LHR', lat: 51.47, lng: -0.4543, country: 'United Kingdom', city: 'London' },
  { code: 'CDG', lat: 49.0097, lng: 2.5479, country: 'France', city: 'Paris' },
  { code: 'AMS', lat: 52.3105, lng: 4.7683, country: 'Netherlands', city: 'Amsterdam' },
  { code: 'FRA', lat: 50.0379, lng: 8.5622, country: 'Germany', city: 'Frankfurt' },
  { code: 'JFK', lat: 40.6413, lng: -73.7781, country: 'United States', city: 'New York' },
  { code: 'SFO', lat: 37.6213, lng: -122.379, country: 'United States', city: 'San Francisco' },
  { code: 'SYD', lat: -33.9461, lng: 151.1772, country: 'Australia', city: 'Sydney' },
  { code: 'JNB', lat: -26.1392, lng: 28.246, country: 'South Africa', city: 'Johannesburg' },
  { code: 'NBO', lat: -1.3192, lng: 36.9278, country: 'Kenya', city: 'Nairobi' },
  { code: 'GRU', lat: -23.4356, lng: -46.4731, country: 'Brazil', city: 'São Paulo' },
];

const PRIMARY_CODES = new Set(['HYD', 'BOM', 'VTZ']);
const GLOBE_RADIUS = 2.05;
const MIN_CAM_DIST = 2.7;
const MAX_CAM_DIST = 8.8;
const DEFAULT_INTERACTIVE_DIST = 5.45;

const SATELLITE_SPECS: SatelliteSpec[] = [
  { name: 'ANX-LEO-01', shell: 'LEO', altKm: 550, orbitRadius: GLOBE_RADIUS * 1.24, inclinationRad: 1.38, ascNodeRad: 0.3, phaseRad: 0.2, speed: 0.22, color: 0x00d9ff, colorHex: '#00D9FF' },
  { name: 'ANX-LEO-02', shell: 'LEO', altKm: 550, orbitRadius: GLOBE_RADIUS * 1.24, inclinationRad: 1.38, ascNodeRad: 0.3, phaseRad: Math.PI + 0.2, speed: 0.22, color: 0x00d9ff, colorHex: '#00D9FF' },
  { name: 'ANX-MEO-01', shell: 'MEO', altKm: 2020, orbitRadius: GLOBE_RADIUS * 1.36, inclinationRad: 0.96, ascNodeRad: 1.9, phaseRad: 1.1, speed: 0.12, color: 0x2785ff, colorHex: '#2785FF' },
  { name: 'ANX-MEO-02', shell: 'MEO', altKm: 2020, orbitRadius: GLOBE_RADIUS * 1.36, inclinationRad: 0.96, ascNodeRad: 1.9, phaseRad: Math.PI + 1.1, speed: 0.12, color: 0x2785ff, colorHex: '#2785FF' },
  { name: 'ANX-GEO-01', shell: 'GEO', altKm: 35786, orbitRadius: GLOBE_RADIUS * 1.48, inclinationRad: 0.2, ascNodeRad: -0.6, phaseRad: 0.7, speed: 0.055, color: 0x8665ff, colorHex: '#8665FF' },
  { name: 'ANX-GEO-02', shell: 'GEO', altKm: 35786, orbitRadius: GLOBE_RADIUS * 1.48, inclinationRad: 0.2, ascNodeRad: -0.6, phaseRad: Math.PI + 0.7, speed: 0.055, color: 0x8665ff, colorHex: '#8665FF' },
];

const _pos = new THREE.Vector3();
const _next = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _projVec = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _surfDir = new THREE.Vector3();
const _surfacePt = new THREE.Vector3();
const _originVec = new THREE.Vector3(0, 0, 0);
const _satPos = new THREE.Vector3();
const _euler = new THREE.Euler();

function cameraPosForLatLng(lat: number, lng: number, distance: number): THREE.Vector3 {
  return latLngToVector3(lat, lng, distance);
}

function getArcPointForProgress(
  aNode: CoordNode,
  bNode: CoordNode,
  t: number,
  radius: number,
  out: THREE.Vector3
): void {
  const gc = interpolateGreatCircle(aNode.lat, aNode.lng, bNode.lat, bNode.lng, t);
  const archBoost = Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
  const spanDeg = Math.min(160, haversineDistanceKm(aNode.lat, aNode.lng, bNode.lat, bNode.lng) / 111);
  const altitudeOffset = 0.028 + archBoost * (0.09 + spanDeg * 0.0046);
  out.copy(latLngToVector3(gc.lat, gc.lng, radius + altitudeOffset));
}

function buildGreatCircleArcPoints(
  aNode: CoordNode,
  bNode: CoordNode,
  radius: number,
  segments = 64,
  tEnd = 1
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const count = Math.max(2, Math.round(segments * tEnd));
  for (let i = 0; i <= count; i++) {
    const f = (i / count) * tEnd;
    const p = new THREE.Vector3();
    getArcPointForProgress(aNode, bNode, f, radius, p);
    pts.push(p);
  }
  return pts;
}

export default function OrbitalHeroScene({
  activeAirportCode,
  airports,
  compact = false,
  interactive = false,
  regionFilter = 'ALL',
  showCorridors = true,
  showLabels = true,
  showSatellites = true,
  showArchOverlay = false,
  selectedCorridorId = null,
  flightPlaying = true,
  scrubRequest = null,
  cameraCommand = null,
  onSelectAirportNode,
  onSelectCorridor,
  onFlightTelemetry,
  onSatelliteTelemetry,
  globeMode = 'SATELLITE',
  isolatedAirportCode = null,
  className = '',
}: OrbitalHeroSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const activeHubRef = useRef(activeAirportCode);
  const selectedCorridorRef = useRef<string | null>(selectedCorridorId);
  const isolatedAirportRef = useRef<string | null>(isolatedAirportCode);
  const showCorridorsRef = useRef(showCorridors);
  const showLabelsRef = useRef(showLabels);
  const showSatellitesRef = useRef(showSatellites);
  const showArchOverlayRef = useRef(showArchOverlay);
  const globeModeRef = useRef(globeMode);
  const flightPlayingRef = useRef(flightPlaying);
  const scrubRef = useRef<{ id: number; progress: number } | null>(null);
  const lastScrubIdRef = useRef(-1);
  const onSelectAirportRef = useRef(onSelectAirportNode);
  const onSelectCorridorRef = useRef(onSelectCorridor);
  const onTelemetryRef = useRef(onFlightTelemetry);
  const onSatTelemetryRef = useRef(onSatelliteTelemetry);
  const commandRef = useRef<GlobeCameraCommand | null>(null);
  const lastCommandIdRef = useRef<number>(-1);

  const [fallbackMode, setFallbackMode] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{ text: string; x: number; y: number } | null>(null);
  const [isHoveringClickable, setIsHoveringClickable] = useState(false);
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);
  const [projectedSatTags, setProjectedSatTags] = useState<ProjectedSatTag[]>([]);
  const [projectedWeatherTags, setProjectedWeatherTags] = useState<ProjectedWeatherTag[]>([]);
  const [flightTag, setFlightTag] = useState<ProjectedFlightTag | null>(null);

  const nodes: CoordNode[] =
    airports && airports.length > 0
      ? airports
          .filter((a) => {
            if (regionFilter === 'INDIA') return a.country === 'India';
            if (regionFilter === 'INTERNATIONAL') return a.country !== 'India';
            return true;
          })
          .map((a) => ({
            code: a.iataCode,
            lat: a.latitude,
            lng: a.longitude,
            country: a.country,
            city: a.city,
          }))
      : FALLBACK_HUBS;

  const nodesSignature = `${nodes.length}-${regionFilter}`;
  const nodesRef = useRef<CoordNode[]>(nodes);
  nodesRef.current = nodes;

  useEffect(() => {
    activeHubRef.current = activeAirportCode;
  }, [activeAirportCode]);

  useEffect(() => {
    selectedCorridorRef.current = selectedCorridorId;
    if (!selectedCorridorId) {
      setFlightTag(null);
      onTelemetryRef.current?.(null);
    }
  }, [selectedCorridorId]);

  useEffect(() => {
    showCorridorsRef.current = showCorridors;
  }, [showCorridors]);

  useEffect(() => {
    showLabelsRef.current = showLabels;
    if (!showLabels) setProjectedLabels([]);
  }, [showLabels]);

  useEffect(() => {
    showSatellitesRef.current = showSatellites;
    if (!showSatellites) setProjectedSatTags([]);
  }, [showSatellites]);

  useEffect(() => {
    showArchOverlayRef.current = showArchOverlay;
    if (!showArchOverlay) setProjectedSatTags([]);
  }, [showArchOverlay]);

  useEffect(() => {
    globeModeRef.current = globeMode;
  }, [globeMode]);

  useEffect(() => {
    isolatedAirportRef.current = isolatedAirportCode;
  }, [isolatedAirportCode]);

  useEffect(() => {
    flightPlayingRef.current = flightPlaying;
  }, [flightPlaying]);

  useEffect(() => {
    if (scrubRequest && scrubRequest.id !== lastScrubIdRef.current) {
      scrubRef.current = scrubRequest;
    }
  }, [scrubRequest]);

  useEffect(() => {
    onSelectAirportRef.current = onSelectAirportNode;
  }, [onSelectAirportNode]);

  useEffect(() => {
    onSelectCorridorRef.current = onSelectCorridor;
  }, [onSelectCorridor]);

  useEffect(() => {
    onTelemetryRef.current = onFlightTelemetry;
  }, [onFlightTelemetry]);

  useEffect(() => {
    onSatTelemetryRef.current = onSatelliteTelemetry;
  }, [onSatelliteTelemetry]);

  useEffect(() => {
    if (cameraCommand && cameraCommand.id !== lastCommandIdRef.current) {
      commandRef.current = cameraCommand;
    }
  }, [cameraCommand]);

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
        alpha: true,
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
    renderer.toneMappingExposure = 1.22;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallbackMode(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const scene = new THREE.Scene();
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(
      interactive ? 40 : compact ? 38 : 36,
      width / height,
      0.1,
      100
    );

    const activeNodes = nodesRef.current;
    const nodeMap = new Map<string, CoordNode>();
    activeNodes.forEach((n) => nodeMap.set(n.code, n));
    const allAirportsList: CoordNode[] =
      airports && airports.length > 0
        ? airports.map((a) => ({
            code: a.iataCode,
            lat: a.latitude,
            lng: a.longitude,
            country: a.country,
            city: a.city,
          }))
        : FALLBACK_HUBS;

    const initialNode = nodeMap.get(activeHubRef.current) || nodeMap.get('HYD') || activeNodes[0];

    if (interactive && initialNode) {
      camera.position.copy(
        cameraPosForLatLng(initialNode.lat, initialNode.lng, DEFAULT_INTERACTIVE_DIST)
      );
    } else {
      camera.position.set(0, 1.25, compact ? 6.4 : 6.0);
    }
    camera.lookAt(0, 0, 0);

    // Balanced studio warm/cool lighting rig
    const hemi = new THREE.HemisphereLight(0xbce4ff, 0x0c1b30, 1.05);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfffaf0, 2.45);
    keyLight.position.set(8, 5, 6);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x00f0ff, 1.75);
    rimLight.position.set(-7, 2.5, -5);
    scene.add(rimLight);
    const purpleFill = new THREE.DirectionalLight(0x8665ff, 0.75);
    purpleFill.position.set(-4, -3, 4);
    scene.add(purpleFill);

    // Starfield
    const starCount = interactive ? 620 : 280;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 14 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xcde7ff,
      size: interactive ? 0.068 : 0.055,
      transparent: true,
      opacity: 0.78,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    const R = GLOBE_RADIUS;

    const globeGroup = new THREE.Group();
    if (!interactive) {
      globeGroup.rotation.y = THREE.MathUtils.degToRad(-165);
      globeGroup.rotation.x = THREE.MathUtils.degToRad(18);
    }
    scene.add(globeGroup);

    // High-res satellite Earth with ocean/land roughness separation (Google Maps Satellite view)
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(R, isSoftwareGl ? 44 : 68, isSoftwareGl ? 32 : 48),
      new THREE.MeshStandardMaterial({
        map: textures.earthColor,
        roughnessMap: textures.earthRoughness,
        roughness: 0.88,
        metalness: 0.18,
        emissive: 0x052342,
        emissiveIntensity: 0.42,
      })
    );
    globeGroup.add(earth);

    // Drifting translucent cloud deck
    const cloudLayer = new THREE.Mesh(
      new THREE.SphereGeometry(R + 0.022, isSoftwareGl ? 32 : 48, isSoftwareGl ? 24 : 36),
      new THREE.MeshBasicMaterial({
        map: textures.earthClouds,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      })
    );
    cloudLayer.renderOrder = 1;
    globeGroup.add(cloudLayer);

    // Drifting Doppler weather radar & jet wind swath layer (visible in WEATHER mode)
    const weatherRadarLayer = new THREE.Mesh(
      new THREE.SphereGeometry(R + 0.025, isSoftwareGl ? 32 : 48, isSoftwareGl ? 24 : 36),
      new THREE.MeshBasicMaterial({
        map: textures.weatherRadarOverlay,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    weatherRadarLayer.visible = false;
    weatherRadarLayer.renderOrder = 1;
    globeGroup.add(weatherRadarLayer);

    // 3D SIGMET storm cell hazard rings anchored on the globe surface
    const weatherCellsGroup = new THREE.Group();
    weatherCellsGroup.visible = false;
    const weatherRings: THREE.Mesh[] = [];
    for (const cell of GLOBAL_WEATHER_CELLS) {
      const wp = latLngToVector3(cell.lat, cell.lng, R + 0.032);
      const ringRadius = cell.severity === 'SEVERE' ? 0.145 : 0.11;
      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(ringRadius * 0.74, ringRadius, 32),
        new THREE.MeshBasicMaterial({
          color: cell.colorNum,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ringMesh.position.copy(wp);
      ringMesh.lookAt(wp.clone().multiplyScalar(2));
      weatherCellsGroup.add(ringMesh);
      weatherRings.push(ringMesh);

      const coreDot = new THREE.Mesh(
        new THREE.SphereGeometry(cell.severity === 'SEVERE' ? 0.038 : 0.028, 10, 10),
        new THREE.MeshBasicMaterial({ color: cell.colorNum })
      );
      coreDot.position.copy(wp);
      weatherCellsGroup.add(coreDot);
    }
    globeGroup.add(weatherCellsGroup);

    // Subtle precision telemetry mesh shell
    const gridSphere = new THREE.Mesh(
      new THREE.SphereGeometry(R + 0.012, 32, 20),
      new THREE.MeshBasicMaterial({
        color: 0x00d9ff,
        wireframe: true,
        transparent: true,
        opacity: interactive ? 0.055 : 0.05,
        depthWrite: false,
      })
    );
    globeGroup.add(gridSphere);

    // Multi-layered Rayleigh atmospheric glow shader
    const atmosphereMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      uniforms: {
        glowColor: { value: new THREE.Color(0x1ea6ff) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 glowColor;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(0.75 - dot(vNormal, -vViewDir), 0.0, 1.0), 2.8);
          gl_FragColor = vec4(glowColor, rim * 0.72);
        }
      `,
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.14, 36, 24), atmosphereMat));

    // =========================================================================
    // SATELLITE CONSTELLATION ARCHITECTURE (LEO Polar, MEO Nav, GEO Relay)
    // =========================================================================
    const satellitesGroup = new THREE.Group();
    scene.add(satellitesGroup);

    const orbitRingConfigs = [
      { radius: R * 1.24, inc: 1.38, asc: 0.3, color: 0x00d9ff, opacity: 0.24 },
      { radius: R * 1.36, inc: 0.96, asc: 1.9, color: 0x2785ff, opacity: 0.2 },
      { radius: R * 1.48, inc: 0.2, asc: -0.6, color: 0x8665ff, opacity: 0.18 },
    ];
    orbitRingConfigs.forEach((rc) => {
      const planeGroup = new THREE.Group();
      planeGroup.rotation.y = rc.asc;
      planeGroup.rotation.x = rc.inc;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(rc.radius, 0.0045, 8, 128),
        new THREE.MeshBasicMaterial({
          color: rc.color,
          transparent: true,
          opacity: rc.opacity,
        })
      );
      ring.rotation.x = Math.PI / 2;
      planeGroup.add(ring);
      satellitesGroup.add(planeGroup);
    });

    interface SatRuntime {
      spec: SatelliteSpec;
      pivot: THREE.Group;
      worldPos: THREE.Vector3;
      dropLine: THREE.Line;
      dropGeo: THREE.BufferGeometry;
      dropMat: THREE.LineBasicMaterial;
      nadirDot: THREE.Mesh;
    }

    const satNadirGeo = new THREE.SphereGeometry(0.022, 8, 8);
    const satRuntimes: SatRuntime[] = SATELLITE_SPECS.map((spec) => {
      const pivot = new THREE.Group();
      const model = buildSatelliteModel(spec.color, interactive ? 0.072 : 0.06);
      pivot.add(model);

      // Subtle nadir EO scan cone pointing toward Earth (+Z in local sat coords)
      const coneLen = Math.max(0.28, (spec.orbitRadius - R) * 0.85);
      const coneGeo = new THREE.ConeGeometry(0.11, coneLen, 14, 1, true);
      coneGeo.rotateX(-Math.PI / 2);
      coneGeo.translate(0, 0, coneLen * 0.5);
      const cone = new THREE.Mesh(
        coneGeo,
        new THREE.MeshBasicMaterial({
          color: spec.color,
          transparent: true,
          opacity: 0.09,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      pivot.add(cone);

      // Radial altitude vector drop line to sub-satellite surface point (shown with arch overlay)
      const dropGeo = new THREE.BufferGeometry();
      dropGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const dropMat = new THREE.LineBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.36,
      });
      const dropLine = new THREE.Line(dropGeo, dropMat);
      dropLine.visible = false;
      satellitesGroup.add(dropLine);

      const nadirDot = new THREE.Mesh(
        satNadirGeo,
        new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.72 })
      );
      nadirDot.visible = false;
      satellitesGroup.add(nadirDot);

      satellitesGroup.add(pivot);
      return { spec, pivot, worldPos: new THREE.Vector3(), dropLine, dropGeo, dropMat, nadirDot };
    });

    // Dynamic satellite-to-aircraft uplink laser beam (visible when a corridor is isolated)
    const uplinkPositions = new Float32Array(6);
    const uplinkGeo = new THREE.BufferGeometry();
    uplinkGeo.setAttribute('position', new THREE.BufferAttribute(uplinkPositions, 3));
    const uplinkLine = new THREE.Line(
      uplinkGeo,
      new THREE.LineBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.72,
      })
    );
    uplinkLine.visible = false;
    scene.add(uplinkLine);

    // Dynamic aircraft forward velocity/heading vector arrow (visible when arch overlay + corridor isolated)
    const headingPositions = new Float32Array(6);
    const headingGeo = new THREE.BufferGeometry();
    headingGeo.setAttribute('position', new THREE.BufferAttribute(headingPositions, 3));
    const headingLine = new THREE.Line(
      headingGeo,
      new THREE.LineBasicMaterial({
        color: 0xffb547,
        transparent: true,
        opacity: 0.9,
      })
    );
    headingLine.visible = false;
    scene.add(headingLine);

    // =========================================================================
    // AIRPORT NODES
    // =========================================================================
    const markerRadius = interactive ? 0.036 : 0.024;
    const markerGeo = new THREE.SphereGeometry(markerRadius, 12, 12);
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const markersInstanced = new THREE.InstancedMesh(
      markerGeo,
      markerMat,
      Math.max(1, activeNodes.length)
    );

    const hitGeo = new THREE.SphereGeometry(interactive ? 0.072 : 0.03, 8, 8);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const markerHitInstanced = new THREE.InstancedMesh(
      hitGeo,
      hitMat,
      Math.max(1, activeNodes.length)
    );

    activeNodes.forEach((n, idx) => {
      const p = latLngToVector3(n.lat, n.lng, R + (interactive ? 0.032 : 0.024));
      const isPrimary = PRIMARY_CODES.has(n.code);
      const isFeatured = FEATURED_LABEL_CODES.has(n.code);
      const isIndia = n.country === 'India';

      _dummy.position.copy(p);
      _dummy.scale.setScalar(isPrimary ? 1.65 : isFeatured ? 1.28 : isIndia ? 1.02 : 0.92);
      _dummy.updateMatrix();
      markersInstanced.setMatrixAt(idx, _dummy.matrix);
      markerHitInstanced.setMatrixAt(idx, _dummy.matrix);

      _color.setHex(isPrimary ? 0x8665ff : isIndia ? 0x22c98a : isFeatured ? 0x38bdf8 : 0x2785ff);
      markersInstanced.setColorAt(idx, _color);
    });
    markersInstanced.instanceMatrix.needsUpdate = true;
    markerHitInstanced.instanceMatrix.needsUpdate = true;
    if (markersInstanced.instanceColor) markersInstanced.instanceColor.needsUpdate = true;
    globeGroup.add(markersInstanced);
    if (interactive) globeGroup.add(markerHitInstanced);

    // Single active airport beacon (used when no corridor is isolated)
    const activeBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(interactive ? 0.068 : 0.056, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0x00d9ff })
    );
    globeGroup.add(activeBeacon);

    const activeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.09, 0.135, 28),
      new THREE.MeshBasicMaterial({
        color: 0x00d9ff,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
      })
    );
    globeGroup.add(activeRing);

    // Dedicated Origin & Destination beacons when a single corridor is isolated
    const originBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.062, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0x22c98a })
    );
    const originRing = new THREE.Mesh(
      new THREE.RingGeometry(0.085, 0.13, 28),
      new THREE.MeshBasicMaterial({ color: 0x22c98a, transparent: true, opacity: 0.92, side: THREE.DoubleSide })
    );
    const destBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.062, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0x00d9ff })
    );
    const destRing = new THREE.Mesh(
      new THREE.RingGeometry(0.085, 0.13, 28),
      new THREE.MeshBasicMaterial({ color: 0x00d9ff, transparent: true, opacity: 0.92, side: THREE.DoubleSide })
    );
    originBeacon.visible = false;
    originRing.visible = false;
    destBeacon.visible = false;
    destRing.visible = false;
    globeGroup.add(originBeacon, originRing, destBeacon, destRing);

    // =========================================================================
    // FLIGHT CORRIDORS (strictly great-circle arcs)
    // =========================================================================
    const corridorsGroup = new THREE.Group();
    globeGroup.add(corridorsGroup);

    const routeNodeMap = new Map<string, CoordNode>();
    allAirportsList.forEach((item) => routeNodeMap.set(item.code, item));

    interface CorridorVisual {
      id: string;
      from: string;
      to: string;
      label: string;
      tier: FlightCorridorDef['tier'];
      aNode: CoordNode;
      bNode: CoordNode;
      totalDistanceKm: number;
      baseColor: number;
      baseOpacity: number;
      fullPoints: THREE.Vector3[];
      midPoint: THREE.Vector3;
      visualMesh: THREE.Mesh;
      visualMat: THREE.MeshBasicMaterial;
      hitMesh: THREE.Mesh;
      aircraft?: THREE.Group;
      t: number;
      speed: number;
    }

    const corridorVisuals: CorridorVisual[] = [];
    const corridorHitMeshes: THREE.Mesh[] = [];
    const hitMeshToCorridor = new Map<THREE.Object3D, CorridorVisual>();

    GLOBAL_CORRIDORS.forEach((corridor, idx) => {
      const aNode = routeNodeMap.get(corridor.from);
      const bNode = routeNodeMap.get(corridor.to);
      if (!aNode || !bNode) return;

      const totalDistanceKm = haversineDistanceKm(aNode.lat, aNode.lng, bNode.lat, bNode.lng);
      const fullPoints = buildGreatCircleArcPoints(aNode, bNode, R, 64, 1);
      const curve = new THREE.CatmullRomCurve3(fullPoints);

      const visualGeo = new THREE.TubeGeometry(curve, 64, interactive ? 0.009 : 0.007, 6, false);
      const baseOpacity =
        PRIMARY_CODES.has(corridor.from) || PRIMARY_CODES.has(corridor.to) ? 0.72 : 0.44;
      const visualMat = new THREE.MeshBasicMaterial({
        color: corridor.color,
        transparent: true,
        opacity: baseOpacity,
      });
      const visualMesh = new THREE.Mesh(visualGeo, visualMat);
      corridorsGroup.add(visualMesh);

      const hitGeoTube = new THREE.TubeGeometry(curve, 28, 0.048, 6, false);
      const hitMesh = new THREE.Mesh(hitGeoTube, new THREE.MeshBasicMaterial({ visible: false }));
      if (interactive) {
        corridorsGroup.add(hitMesh);
        corridorHitMeshes.push(hitMesh);
      }

      let aircraft: THREE.Group | undefined;
      if (interactive || idx < 8) {
        aircraft = buildAircraftModel(corridor.color, interactive ? 0.068 : 0.05, false);
        corridorsGroup.add(aircraft);
      }

      const midPoint = new THREE.Vector3();
      getArcPointForProgress(aNode, bNode, 0.5, R, midPoint);

      const item: CorridorVisual = {
        id: corridor.id,
        from: corridor.from,
        to: corridor.to,
        label: corridor.label,
        tier: corridor.tier,
        aNode,
        bNode,
        totalDistanceKm,
        baseColor: corridor.color,
        baseOpacity,
        fullPoints,
        midPoint,
        visualMesh,
        visualMat,
        hitMesh,
        aircraft,
        t: (idx * 0.17 + 0.18) % 0.85,
        speed: totalDistanceKm > 5000 ? 0.022 : totalDistanceKm > 2000 ? 0.036 : 0.055,
      };
      corridorVisuals.push(item);
      hitMeshToCorridor.set(hitMesh, item);
    });

    // Dedicated completed progress trail + nadir drop line + ground radar ring for isolated corridor
    const trailPositions = new Float32Array(65 * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    trailGeo.setDrawRange(0, 0);
    const completedTrailLine = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({ color: 0x00f5ff })
    );
    completedTrailLine.visible = false;
    globeGroup.add(completedTrailLine);

    const dropPositions = new Float32Array(6);
    const dropGeo = new THREE.BufferGeometry();
    dropGeo.setAttribute('position', new THREE.BufferAttribute(dropPositions, 3));
    const nadirDropLine = new THREE.Line(
      dropGeo,
      new THREE.LineBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.72 })
    );
    nadirDropLine.visible = false;
    globeGroup.add(nadirDropLine);

    const groundPulseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.052, 0.078, 28),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      })
    );
    groundPulseRing.visible = false;
    globeGroup.add(groundPulseRing);

    // Interactive OrbitControls & raycast handlers
    let controls: OrbitControls | null = null;
    let targetCameraPos: THREE.Vector3 | null = null;

    if (interactive) {
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.075;
      controls.enablePan = false;
      controls.minDistance = MIN_CAM_DIST;
      controls.maxDistance = MAX_CAM_DIST;
      controls.zoomSpeed = 0.95;
      controls.rotateSpeed = 0.65;
      controls.autoRotate = !reducedMotion;
      controls.autoRotateSpeed = 0.2;
      controls.addEventListener('start', () => {
        targetCameraPos = null;
        if (controls) controls.autoRotate = false;
      });
    }

    let pointerDownPos = { x: 0, y: 0 };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const setPointerNdc = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!interactive) return;
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moveDist > 6) return;

      setPointerNdc(e);
      _raycaster.setFromCamera(_pointerNdc, camera);

      const selId = selectedCorridorRef.current;

      // 1) Airport pin hit (only active when neither a corridor nor a single airport is isolated)
      if (!selId && !isolatedAirportRef.current) {
        const markerHits = _raycaster.intersectObject(markerHitInstanced, false);
        if (markerHits.length > 0 && typeof markerHits[0].instanceId === 'number') {
          const node = activeNodes[markerHits[0].instanceId];
          if (node) {
            onSelectAirportRef.current?.(node.code);
            targetCameraPos = cameraPosForLatLng(node.lat, node.lng, 3.22);
            if (controls) controls.autoRotate = false;
            return;
          }
        }
      }

      // 2) Flight corridor arc hit (if isolated, only the visible selected corridor is hittable)
      if (showCorridorsRef.current && corridorHitMeshes.length > 0) {
        const activeHits = selId
          ? corridorHitMeshes.filter((m) => hitMeshToCorridor.get(m)?.id === selId)
          : corridorHitMeshes;
        const corridorHits = _raycaster.intersectObjects(activeHits, false);
        if (corridorHits.length > 0) {
          const item = hitMeshToCorridor.get(corridorHits[0].object);
          if (item) {
            onSelectCorridorRef.current?.(item.id);
            const focusDir = item.midPoint.clone().normalize();
            const arcSpan = latLngToVector3(item.aNode.lat, item.aNode.lng, R).distanceTo(
              latLngToVector3(item.bNode.lat, item.bNode.lng, R)
            );
            const fitDist = THREE.MathUtils.clamp(3.35 + arcSpan * 0.96, 3.45, 6.8);
            targetCameraPos = focusDir.multiplyScalar(fitDist);
            if (controls) controls.autoRotate = false;
            return;
          }
        }
      }

      // 3) Earth surface tap-to-zoom fallback
      const earthHits = _raycaster.intersectObject(earth, false);
      if (earthHits.length > 0) {
        const hitPoint = earthHits[0].point.clone().normalize();
        const currentDist = camera.position.length();
        const nextDist =
          currentDist < 3.65
            ? Math.min(MAX_CAM_DIST, currentDist + 1.35)
            : Math.max(MIN_CAM_DIST + 0.35, currentDist * 0.64);
        targetCameraPos = hitPoint.multiplyScalar(nextDist);
        if (controls) controls.autoRotate = false;
      }
    };

    let targetPtrX = 0;
    let targetPtrY = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (!interactive) {
        const rect = container.getBoundingClientRect();
        targetPtrX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.55;
        targetPtrY = ((e.clientY - rect.top) / rect.height - 0.5) * 0.28;
        return;
      }

      const rect = setPointerNdc(e);
      _raycaster.setFromCamera(_pointerNdc, camera);
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const selId = selectedCorridorRef.current;

      if (!selId && !isolatedAirportRef.current) {
        const markerHits = _raycaster.intersectObject(markerHitInstanced, false);
        if (markerHits.length > 0 && typeof markerHits[0].instanceId === 'number') {
          const node = activeNodes[markerHits[0].instanceId];
          if (node) {
            setIsHoveringClickable(true);
            setHoverInfo({
              text: `${node.code} · ${node.city}, ${node.country}`,
              x: localX,
              y: localY,
            });
            return;
          }
        }
      }

      if (showCorridorsRef.current && corridorHitMeshes.length > 0) {
        const activeHits = selId
          ? corridorHitMeshes.filter((m) => hitMeshToCorridor.get(m)?.id === selId)
          : corridorHitMeshes;
        const corridorHits = _raycaster.intersectObjects(activeHits, false);
        if (corridorHits.length > 0) {
          const item = hitMeshToCorridor.get(corridorHits[0].object);
          if (item) {
            setIsHoveringClickable(true);
            setHoverInfo({
              text: `${item.from} → ${item.to} · ${item.label}`,
              x: localX,
              y: localY,
            });
            return;
          }
        }
      }

      setIsHoveringClickable(false);
      setHoverInfo(null);
    };

    const onPointerLeave = () => {
      setIsHoveringClickable(false);
      setHoverInfo(null);
    };

    if (interactive) {
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointermove', onPointerMove, { passive: true });
      renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    } else if (!reducedMotion) {
      container.addEventListener('pointermove', onPointerMove, { passive: true });
    }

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

    let lastTime = performance.now();
    let elapsed = 0;
    let hudAccum = 0;
    let currentRotY = THREE.MathUtils.degToRad(-165);
    let currentRotX = THREE.MathUtils.degToRad(18);
    let lastAppliedMode = '';

    const findNearestAirport = (lat: number, lng: number) => {
      let best: CoordNode | null = null;
      let bestKm = Infinity;
      for (const ap of allAirportsList) {
        const d = haversineDistanceKm(lat, lng, ap.lat, ap.lng);
        if (d < bestKm) {
          bestKm = d;
          best = ap;
        }
      }
      return best ? { node: best, km: bestKm } : null;
    };

    const applyPendingCameraCommand = () => {
      if (!interactive || !commandRef.current) return;
      const cmd = commandRef.current;
      commandRef.current = null;
      lastCommandIdRef.current = cmd.id;

      if (controls) controls.autoRotate = false;

      if (cmd.type === 'ZOOM_IN') {
        const dir = camera.position.clone().normalize();
        const dist = Math.max(MIN_CAM_DIST, camera.position.length() * 0.74);
        targetCameraPos = dir.multiplyScalar(dist);
      } else if (cmd.type === 'ZOOM_OUT') {
        const dir = camera.position.clone().normalize();
        const dist = Math.min(MAX_CAM_DIST, camera.position.length() * 1.32);
        targetCameraPos = dir.multiplyScalar(dist);
      } else if (cmd.type === 'RESET_WORLD') {
        targetCameraPos = cameraPosForLatLng(20, 42, 6.2);
      } else if (cmd.type === 'FOCUS_INDIA') {
        targetCameraPos = cameraPosForLatLng(21.5, 79.0, 3.45);
      } else if (
        cmd.type === 'FOCUS_AIRPORT' &&
        typeof cmd.lat === 'number' &&
        typeof cmd.lng === 'number'
      ) {
        targetCameraPos = cameraPosForLatLng(cmd.lat, cmd.lng, cmd.distance ?? 3.22);
      } else if (
        cmd.type === 'FOCUS_CORRIDOR' &&
        typeof cmd.lat === 'number' &&
        typeof cmd.lng === 'number' &&
        typeof cmd.lat2 === 'number' &&
        typeof cmd.lng2 === 'number'
      ) {
        const v1 = latLngToVector3(cmd.lat, cmd.lng, R);
        const v2 = latLngToVector3(cmd.lat2, cmd.lng2, R);
        const span = v1.distanceTo(v2);
        const midDir = v1.clone().add(v2).normalize();
        const fitDist = THREE.MathUtils.clamp(3.35 + span * 0.96, 3.45, 6.8);
        targetCameraPos = midDir.multiplyScalar(fitDist);
      } else if (cmd.type === 'FOLLOW_FLIGHT') {
        const sel = corridorVisuals.find((cv) => cv.id === selectedCorridorRef.current);
        if (sel) {
          const gc = interpolateGreatCircle(sel.aNode.lat, sel.aNode.lng, sel.bNode.lat, sel.bNode.lng, sel.t);
          targetCameraPos = cameraPosForLatLng(gc.lat, gc.lng, 3.25);
        }
      }
    };

    const projectHudAndTelemetry = () => {
      if (!interactive || disposed) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w < 10 || h < 10) return;

      _camDir.copy(camera.position).normalize();
      const activeCode = activeHubRef.current;
      const isolatedAp = isolatedAirportRef.current;
      const selCorridor = selectedCorridorRef.current
        ? corridorVisuals.find((cv) => cv.id === selectedCorridorRef.current) || null
        : null;

      // 1) Airport hub labels: show ONLY corridor endpoints OR ONLY the tapped isolated airport
      if (showLabelsRef.current) {
        const out: ProjectedLabel[] = [];
        if (selCorridor) {
          const endpoints: Array<{ node: CoordNode; role: 'ORIGIN' | 'DEST' }> = [
            { node: selCorridor.aNode, role: 'ORIGIN' },
            { node: selCorridor.bNode, role: 'DEST' },
          ];
          for (const ep of endpoints) {
            _surfDir.copy(latLngToVector3(ep.node.lat, ep.node.lng, 1)).normalize();
            if (_surfDir.dot(_camDir) < 0.06) continue;
            _projVec.copy(latLngToVector3(ep.node.lat, ep.node.lng, R + 0.095)).project(camera);
            const x = (_projVec.x * 0.5 + 0.5) * w;
            const y = (-_projVec.y * 0.5 + 0.5) * h;
            if (x < 16 || x > w - 16 || y < 16 || y > h - 16) continue;
            out.push({
              code: `${ep.node.code} · ${ep.role === 'ORIGIN' ? 'DEP' : 'ARR'}`,
              x,
              y,
              isPrimary: true,
              isActive: true,
              isIndia: ep.node.country === 'India',
              role: ep.role,
            });
          }
        } else if (isolatedAp) {
          const isoNode = nodeMap.get(isolatedAp) || routeNodeMap.get(isolatedAp);
          if (isoNode) {
            _surfDir.copy(latLngToVector3(isoNode.lat, isoNode.lng, 1)).normalize();
            if (_surfDir.dot(_camDir) >= 0.04) {
              _projVec.copy(latLngToVector3(isoNode.lat, isoNode.lng, R + 0.095)).project(camera);
              const x = (_projVec.x * 0.5 + 0.5) * w;
              const y = (-_projVec.y * 0.5 + 0.5) * h;
              if (x >= 16 && x <= w - 16 && y >= 16 && y <= h - 16) {
                out.push({
                  code: `${isoNode.code} · ${isoNode.city}`,
                  x,
                  y,
                  isPrimary: true,
                  isActive: true,
                  isIndia: isoNode.country === 'India',
                });
              }
            }
          }
        } else {
          for (const node of activeNodes) {
            const isActive = node.code === activeCode;
            const isFeatured = FEATURED_LABEL_CODES.has(node.code);
            if (!isActive && !isFeatured) continue;

            _surfDir.copy(latLngToVector3(node.lat, node.lng, 1)).normalize();
            if (_surfDir.dot(_camDir) < 0.18) continue;

            _projVec.copy(latLngToVector3(node.lat, node.lng, R + 0.08)).project(camera);
            const x = (_projVec.x * 0.5 + 0.5) * w;
            const y = (-_projVec.y * 0.5 + 0.5) * h;
            if (x < 20 || x > w - 20 || y < 20 || y > h - 20) continue;

            out.push({
              code: node.code,
              x,
              y,
              isPrimary: PRIMARY_CODES.has(node.code),
              isActive,
              isIndia: node.country === 'India',
            });
          }
        }
        setProjectedLabels(out);
      }

      // 2) Live flight telemetry, ECEF spatial coords, satellite link vector & floating tags
      let linkedSatName: string | null = null;
      let flightLat = 0;
      let flightLng = 0;
      let flightAltKm = 0;
      let hasFlight = false;

      if (selCorridor) {
        const gc = interpolateGreatCircle(
          selCorridor.aNode.lat,
          selCorridor.aNode.lng,
          selCorridor.bNode.lat,
          selCorridor.bNode.lng,
          selCorridor.t
        );
        const profile = computeFlightProfile(selCorridor.t, selCorridor.totalDistanceKm);
        const nearest = findNearestAirport(gc.lat, gc.lng);
        flightLat = gc.lat;
        flightLng = gc.lng;
        flightAltKm = profile.altitudeKm;
        hasFlight = true;

        getArcPointForProgress(selCorridor.aNode, selCorridor.bNode, selCorridor.t, R, _pos);

        // Identify closest orbiting satellite above this flight
        let bestSat: SatRuntime | null = null;
        let bestSatDist = Infinity;
        for (const sat of satRuntimes) {
          const d = sat.worldPos.distanceTo(_pos);
          if (d < bestSatDist) {
            bestSatDist = d;
            bestSat = sat;
          }
        }
        linkedSatName = bestSat?.spec.name ?? null;

        let linkMetrics: { slantRangeKm: number; elevationDeg: number; azimuthDeg: number } | null = null;
        if (bestSat) {
          const satLL = vector3ToLatLng(bestSat.worldPos);
          linkMetrics = computeSatelliteLinkVector(
            gc.lat,
            gc.lng,
            profile.altitudeKm,
            satLL.lat,
            satLL.lng,
            bestSat.spec.altKm
          );
        }

        const snapshot: FlightTelemetrySnapshot = {
          corridorId: selCorridor.id,
          from: selCorridor.from,
          to: selCorridor.to,
          tier: selCorridor.tier,
          progress: selCorridor.t,
          latitude: gc.lat,
          longitude: gc.lng,
          headingDeg: gc.headingDeg,
          altitudeFt: profile.altitudeFt,
          altitudeKm: profile.altitudeKm,
          cruiseAltFt: profile.cruiseAltFt,
          flightLevel: profile.flightLevel,
          verticalRateFpm: profile.verticalRateFpm,
          pitchDeg: profile.pitchDeg,
          ecefKm: latLngAltToEcefKm(gc.lat, gc.lng, profile.altitudeKm),
          speedKmh: profile.speedKmh,
          speedKts: profile.speedKts,
          distanceTotalKm: selCorridor.totalDistanceKm,
          distanceFlownKm: profile.distanceFlownKm,
          distanceRemainingKm: profile.distanceRemainingKm,
          etaText: profile.etaText,
          phase: profile.phase,
          nearestAirportCode: nearest?.node.code ?? null,
          nearestAirportCity: nearest?.node.city ?? null,
          nearestAirportCountry: nearest?.node.country ?? null,
          nearestAirportDistKm: nearest?.km ?? null,
          nearestSatelliteName: bestSat?.spec.name ?? null,
          nearestSatelliteShell: bestSat?.spec.shell ?? null,
          nearestSatelliteAltKm: bestSat?.spec.altKm ?? null,
          satelliteSlantRangeKm: linkMetrics?.slantRangeKm ?? null,
          satelliteElevationDeg: linkMetrics?.elevationDeg ?? null,
          satelliteAzimuthDeg: linkMetrics?.azimuthDeg ?? null,
          weather: evaluateWeatherAt(gc.lat, gc.lng),
        };
        onTelemetryRef.current?.(snapshot);

        // Project floating pill directly above the 3D aircraft
        _surfDir.copy(_pos).normalize();
        if (_surfDir.dot(_camDir) > 0.05) {
          _projVec.copy(_pos).multiplyScalar(1.03).project(camera);
          const fx = (_projVec.x * 0.5 + 0.5) * w;
          const fy = (-_projVec.y * 0.5 + 0.5) * h;
          if (fx > 30 && fx < w - 30 && fy > 30 && fy < h - 30) {
            setFlightTag({
              x: fx,
              y: fy,
              callsign: `${selCorridor.from}→${selCorridor.to}`,
              pct: Math.round(selCorridor.t * 100),
              nearest: nearest ? `Over ${nearest.node.city}` : `${gc.lat.toFixed(1)}°, ${gc.lng.toFixed(1)}°`,
              fl: profile.flightLevel,
            });
          } else {
            setFlightTag(null);
          }
        } else {
          setFlightTag(null);
        }
      } else {
        setFlightTag(null);
      }

      // 3) Live satellite constellation telemetry & projected viewport tags
      const satList: SatelliteTelemetry[] = [];
      const projectedSats: ProjectedSatTag[] = [];
      const showSatHud = showArchOverlayRef.current && showSatellitesRef.current;

      for (const sat of satRuntimes) {
        const satLL = vector3ToLatLng(sat.worldPos);
        const isLinked = hasFlight && linkedSatName === sat.spec.name;
        const link = hasFlight
          ? computeSatelliteLinkVector(flightLat, flightLng, flightAltKm, satLL.lat, satLL.lng, sat.spec.altKm)
          : null;

        satList.push({
          name: sat.spec.name,
          shell: sat.spec.shell,
          lat: satLL.lat,
          lng: satLL.lng,
          altKm: sat.spec.altKm,
          colorHex: sat.spec.colorHex,
          isLinked,
          elevationDeg: link?.elevationDeg ?? null,
          azimuthDeg: link?.azimuthDeg ?? null,
          slantRangeKm: link?.slantRangeKm ?? null,
        });

        if (showSatHud) {
          _surfDir.copy(sat.worldPos).normalize();
          if (_surfDir.dot(_camDir) > -0.15) {
            _projVec.copy(sat.worldPos).project(camera);
            const sx = (_projVec.x * 0.5 + 0.5) * w;
            const sy = (-_projVec.y * 0.5 + 0.5) * h;
            if (sx > 24 && sx < w - 24 && sy > 24 && sy < h - 24) {
              projectedSats.push({
                name: sat.spec.name,
                shell: sat.spec.shell,
                altKm: sat.spec.altKm,
                x: sx,
                y: sy,
                colorHex: sat.spec.colorHex,
                isLinked,
              });
            }
          }
        }
      }

      onSatTelemetryRef.current?.(satList);
      setProjectedSatTags(showSatHud ? projectedSats : []);

      // 4) Projected SIGMET weather radar tags when Weather Map mode is active
      if (globeModeRef.current === 'WEATHER' && showLabelsRef.current) {
        const wOut: ProjectedWeatherTag[] = [];
        for (const cell of GLOBAL_WEATHER_CELLS) {
          _surfDir.copy(latLngToVector3(cell.lat, cell.lng, 1)).normalize();
          if (_surfDir.dot(_camDir) < 0.14) continue;
          _projVec.copy(latLngToVector3(cell.lat, cell.lng, R + 0.1)).project(camera);
          const wx = (_projVec.x * 0.5 + 0.5) * w;
          const wy = (-_projVec.y * 0.5 + 0.5) * h;
          if (wx < 24 || wx > w - 24 || wy < 24 || wy > h - 24) continue;
          wOut.push({
            id: cell.id,
            label: cell.name,
            windKts: cell.windKts,
            severity: cell.severity,
            colorHex: cell.colorHex,
            x: wx,
            y: wy,
          });
        }
        setProjectedWeatherTags(wOut);
      } else {
        setProjectedWeatherTags([]);
      }
    };

    const updateFrame = (dt: number) => {
      elapsed += dt;
      applyPendingCameraCommand();

      const selCorridorId = selectedCorridorRef.current;
      const isolatedAp = isolatedAirportRef.current;
      const isIsolated = Boolean(selCorridorId || isolatedAp);

      // Show satellites toggle
      satellitesGroup.visible = showSatellitesRef.current;
      corridorsGroup.visible = showCorridorsRef.current || isIsolated;

      // Cloud deck and weather Doppler radar gently drift over Earth
      if (!reducedMotion) {
        cloudLayer.rotation.y = elapsed * 0.009;
        weatherRadarLayer.rotation.y = elapsed * 0.015;
      }

      const earthMat = earth.material as THREE.MeshStandardMaterial;
      const cloudMat = cloudLayer.material as THREE.MeshBasicMaterial;
      const mode = globeModeRef.current;
      if (mode !== lastAppliedMode) {
        lastAppliedMode = mode;
        weatherRadarLayer.visible = mode === 'WEATHER';
        weatherCellsGroup.visible = mode === 'WEATHER';

        if (mode === 'SATELLITE') {
          earthMat.map = textures.earthColor;
          earthMat.wireframe = false;
          earthMat.emissive.setHex(0x0a2540);
          earthMat.emissiveIntensity = 0.42;
          cloudLayer.visible = true;
          cloudMat.opacity = 0.52;
          gridSphere.visible = false;
        } else if (mode === 'HYBRID') {
          earthMat.map = textures.earthColor;
          earthMat.wireframe = false;
          earthMat.emissive.setHex(0x08223c);
          earthMat.emissiveIntensity = 0.4;
          cloudLayer.visible = true;
          cloudMat.opacity = 0.32;
          gridSphere.visible = true;
        } else if (mode === 'TERRAIN') {
          earthMat.map = textures.terrainColor;
          earthMat.wireframe = false;
          earthMat.emissive.setHex(0x10283d);
          earthMat.emissiveIntensity = 0.48;
          cloudLayer.visible = false;
          gridSphere.visible = false;
        } else if (mode === 'AIRPLANE_WAY') {
          earthMat.map = textures.airplaneWayColor;
          earthMat.wireframe = false;
          earthMat.emissive.setHex(0x05182e);
          earthMat.emissiveIntensity = 0.54;
          cloudLayer.visible = false;
          gridSphere.visible = true;
        } else if (mode === 'WEATHER') {
          earthMat.map = textures.weatherColor;
          earthMat.wireframe = false;
          earthMat.emissive.setHex(0x061b30);
          earthMat.emissiveIntensity = 0.56;
          cloudLayer.visible = false;
          gridSphere.visible = true;
        } else if (mode === 'NIGHT') {
          earthMat.map = textures.nightColor;
          earthMat.wireframe = false;
          earthMat.emissive.setHex(0x020612);
          earthMat.emissiveIntensity = 0.65;
          cloudLayer.visible = false;
          gridSphere.visible = false;
        } else if (mode === 'MAP') {
          earthMat.map = textures.standardMapColor;
          earthMat.wireframe = false;
          earthMat.emissive.setHex(0x0b2238);
          earthMat.emissiveIntensity = 0.46;
          cloudLayer.visible = false;
          gridSphere.visible = false;
        } else if (mode === 'WIREFRAME') {
          earthMat.map = textures.airplaneWayColor;
          earthMat.wireframe = true;
          earthMat.emissive.setHex(0x062542);
          earthMat.emissiveIntensity = 0.55;
          cloudLayer.visible = false;
          gridSphere.visible = true;
        }
        earthMat.needsUpdate = true;
      }

      if (mode === 'WEATHER' && !reducedMotion) {
        weatherRings.forEach((ring, idx) => {
          ring.scale.setScalar(1 + Math.sin(elapsed * 2.4 + idx) * 0.14);
        });
      }

      // Update orbiting satellite positions, nadir orientation, and optional altitude drop lines
      const showSatDrops = showArchOverlayRef.current && showSatellitesRef.current;
      for (const sat of satRuntimes) {
        const angle = sat.spec.phaseRad + (reducedMotion ? 0 : elapsed * sat.spec.speed);
        const r = sat.spec.orbitRadius;
        _satPos.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
        _euler.set(sat.spec.inclinationRad, sat.spec.ascNodeRad, 0, 'YXZ');
        _satPos.applyEuler(_euler);
        sat.pivot.position.copy(_satPos);
        sat.pivot.lookAt(_originVec);
        sat.worldPos.copy(_satPos);

        if (showSatDrops) {
          _surfacePt.copy(_satPos).normalize().multiplyScalar(R + 0.025);
          const da = sat.dropGeo.getAttribute('position') as THREE.BufferAttribute;
          da.setXYZ(0, _satPos.x, _satPos.y, _satPos.z);
          da.setXYZ(1, _surfacePt.x, _surfacePt.y, _surfacePt.z);
          da.needsUpdate = true;
          sat.dropLine.visible = true;
          sat.nadirDot.position.copy(_surfacePt);
          sat.nadirDot.visible = true;
        } else {
          sat.dropLine.visible = false;
          sat.nadirDot.visible = false;
        }
      }

      // Hide other airport dots cleanly without mutating instance matrices
      markersInstanced.visible = !isIsolated;
      if (interactive) {
        markerHitInstanced.visible = !isIsolated;
      }

      const activeNode =
        nodeMap.get(activeHubRef.current) ||
        routeNodeMap.get(activeHubRef.current) ||
        nodeMap.get('HYD') ||
        activeNodes[0];

      if (interactive && controls) {
        if (targetCameraPos) {
          camera.position.lerp(targetCameraPos, 1 - Math.exp(-5.5 * dt));
          if (camera.position.distanceTo(targetCameraPos) < 0.025) {
            targetCameraPos = null;
          }
        }
        controls.update();
        if (!reducedMotion) {
          stars.rotation.y = elapsed * 0.004;
        }
      } else {
        if (activeNode) {
          let desiredRotY = THREE.MathUtils.degToRad(-90 - activeNode.lng);
          const desiredRotX = THREE.MathUtils.degToRad(
            THREE.MathUtils.clamp(activeNode.lat * 0.65, -30, 34)
          );
          const diff = ((desiredRotY - currentRotY + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
          desiredRotY = currentRotY + diff;

          if (!reducedMotion) {
            currentRotY = THREE.MathUtils.damp(
              currentRotY,
              desiredRotY + Math.sin(elapsed * 0.14) * 0.2 + targetPtrX * 0.45,
              2.4,
              dt
            );
            currentRotX = THREE.MathUtils.damp(currentRotX, desiredRotX + targetPtrY * 0.3, 2.4, dt);
            stars.rotation.y = elapsed * 0.008;
          } else {
            currentRotY = desiredRotY;
            currentRotX = desiredRotX;
          }
        }
        globeGroup.rotation.y = currentRotY;
        globeGroup.rotation.x = currentRotX;
      }

      const isolatedNode = isolatedAp
        ? (nodeMap.get(isolatedAp) || routeNodeMap.get(isolatedAp) || null)
        : null;
      const beaconTargetNode = selCorridorId ? null : (isolatedNode || activeNode);
      if (beaconTargetNode) {
        activeBeacon.visible = true;
        activeRing.visible = true;
        const bp = latLngToVector3(beaconTargetNode.lat, beaconTargetNode.lng, R + 0.036);
        activeBeacon.position.copy(bp);
        activeRing.position.copy(bp);
        activeRing.lookAt(bp.clone().multiplyScalar(2));
        activeRing.scale.setScalar((isolatedNode ? 1.45 : 1.22) + Math.sin(elapsed * 2.8) * 0.16);
      } else {
        activeBeacon.visible = false;
        activeRing.visible = false;
      }

      // Apply manual scrubber jump to selected corridor
      let selectedVisual: CorridorVisual | null = null;
      if (selCorridorId) {
        selectedVisual = corridorVisuals.find((cv) => cv.id === selCorridorId) || null;
        if (selectedVisual && scrubRef.current) {
          selectedVisual.t = Math.max(0, Math.min(1, scrubRef.current.progress));
          lastScrubIdRef.current = scrubRef.current.id;
          scrubRef.current = null;
        }
      }

      // Update corridors: when isolated by corridor or airport, show only matching routes
      for (const cv of corridorVisuals) {
        const isSelected = selCorridorId === cv.id;
        const isConnectedToAp = isolatedAp ? (cv.from === isolatedAp || cv.to === isolatedAp) : true;

        if (selCorridorId) {
          cv.visualMesh.visible = isSelected;
          cv.hitMesh.visible = isSelected;
          if (cv.aircraft) cv.aircraft.visible = isSelected;
        } else if (isolatedAp) {
          cv.visualMesh.visible = isConnectedToAp;
          cv.hitMesh.visible = isConnectedToAp && interactive;
          if (cv.aircraft) cv.aircraft.visible = isConnectedToAp;
        } else {
          cv.visualMesh.visible = true;
          cv.hitMesh.visible = interactive;
          if (cv.aircraft) cv.aircraft.visible = true;
        }

        if (!cv.visualMesh.visible) continue;

        if (isSelected) {
          cv.visualMat.color.setHex(0x2d68a8);
          cv.visualMat.opacity = 0.42;
        } else {
          const isConnected = cv.from === activeHubRef.current || cv.to === activeHubRef.current;
          const modeBoost = mode === 'AIRPLANE_WAY' ? 0.24 : mode === 'HYBRID' ? 0.14 : 0;
          cv.visualMat.color.setHex(cv.baseColor);
          cv.visualMat.opacity = isConnected
            ? Math.min(0.98, cv.baseOpacity + 0.2 + modeBoost)
            : Math.min(0.92, cv.baseOpacity + modeBoost);
        }

        if (cv.aircraft) {
          const shouldAdvance = !reducedMotion && (!isSelected || flightPlayingRef.current);
          if (shouldAdvance) {
            cv.t = (cv.t + dt * cv.speed) % 1;
          }
          getArcPointForProgress(cv.aNode, cv.bNode, cv.t, R, _pos);
          getArcPointForProgress(cv.aNode, cv.bNode, Math.min(1, cv.t + 0.015), R, _next);
          cv.aircraft.position.copy(_pos);
          cv.aircraft.scale.setScalar(isSelected ? 0.088 : interactive ? 0.064 : 0.05);
          _lookMat.lookAt(_next, _pos, _up.copy(_pos).normalize());
          cv.aircraft.quaternion.setFromRotationMatrix(_lookMat);
        }
      }

      // Update endpoint beacons, completed trail, nadir line, and satellite uplink when isolated
      if (selectedVisual) {
        const op = latLngToVector3(selectedVisual.aNode.lat, selectedVisual.aNode.lng, R + 0.036);
        const dp = latLngToVector3(selectedVisual.bNode.lat, selectedVisual.bNode.lng, R + 0.036);
        originBeacon.visible = true;
        originRing.visible = true;
        destBeacon.visible = true;
        destRing.visible = true;

        originBeacon.position.copy(op);
        originRing.position.copy(op);
        originRing.lookAt(op.clone().multiplyScalar(2));
        destBeacon.position.copy(dp);
        destRing.position.copy(dp);
        destRing.lookAt(dp.clone().multiplyScalar(2));

        // Glowing completed progress trail along the great-circle arc up to t
        const posAttr = trailGeo.getAttribute('position') as THREE.BufferAttribute;
        const segments = 64;
        const endIdx = Math.max(1, Math.min(segments, Math.round(selectedVisual.t * segments)));
        for (let i = 0; i <= endIdx; i++) {
          const frac = (i / segments);
          getArcPointForProgress(selectedVisual.aNode, selectedVisual.bNode, Math.min(selectedVisual.t, frac), R, _pos);
          posAttr.setXYZ(i, _pos.x, _pos.y, _pos.z);
        }
        posAttr.needsUpdate = true;
        trailGeo.setDrawRange(0, endIdx + 1);
        completedTrailLine.visible = true;

        // Nadir vertical drop line + surface radar ring straight underneath aircraft
        getArcPointForProgress(selectedVisual.aNode, selectedVisual.bNode, selectedVisual.t, R, _pos);
        _surfacePt.copy(_pos).normalize().multiplyScalar(R + 0.028);
        const dropAttr = dropGeo.getAttribute('position') as THREE.BufferAttribute;
        dropAttr.setXYZ(0, _pos.x, _pos.y, _pos.z);
        dropAttr.setXYZ(1, _surfacePt.x, _surfacePt.y, _surfacePt.z);
        dropAttr.needsUpdate = true;
        nadirDropLine.visible = true;

        groundPulseRing.position.copy(_surfacePt);
        groundPulseRing.lookAt(_surfacePt.clone().multiplyScalar(2));
        groundPulseRing.scale.setScalar(0.95 + Math.sin(elapsed * 3.2) * 0.22);
        groundPulseRing.visible = true;

        // Heading / velocity tangent vector arrow when architecture overlay is active
        if (showArchOverlayRef.current) {
          getArcPointForProgress(selectedVisual.aNode, selectedVisual.bNode, Math.min(1, selectedVisual.t + 0.065), R, _next);
          const ha = headingGeo.getAttribute('position') as THREE.BufferAttribute;
          ha.setXYZ(0, _pos.x, _pos.y, _pos.z);
          ha.setXYZ(1, _next.x, _next.y, _next.z);
          ha.needsUpdate = true;
          headingLine.visible = true;
        } else {
          headingLine.visible = false;
        }

        // Connect nearest satellite overhead to the live aircraft
        if (showSatellitesRef.current && satRuntimes.length > 0) {
          let bestSat = satRuntimes[0];
          let bestDist = Infinity;
          for (const sat of satRuntimes) {
            const d = sat.worldPos.distanceTo(_pos);
            if (d < bestDist) {
              bestDist = d;
              bestSat = sat;
            }
          }
          for (const sat of satRuntimes) {
            sat.dropMat.opacity = sat === bestSat ? 0.85 : 0.24;
          }
          const ulAttr = uplinkGeo.getAttribute('position') as THREE.BufferAttribute;
          ulAttr.setXYZ(0, bestSat.worldPos.x, bestSat.worldPos.y, bestSat.worldPos.z);
          ulAttr.setXYZ(1, _pos.x, _pos.y, _pos.z);
          ulAttr.needsUpdate = true;
          uplinkLine.visible = true;
        } else {
          uplinkLine.visible = false;
        }
      } else {
        originBeacon.visible = false;
        originRing.visible = false;
        destBeacon.visible = false;
        destRing.visible = false;
        completedTrailLine.visible = false;
        nadirDropLine.visible = false;
        groundPulseRing.visible = false;
        uplinkLine.visible = false;
        headingLine.visible = false;
        for (const sat of satRuntimes) {
          sat.dropMat.opacity = 0.36;
        }
      }

      // Throttle React HUD/telemetry sync (~10Hz) for zero stutter
      hudAccum += dt;
      if (interactive && hudAccum >= 0.1) {
        hudAccum = 0;
        projectHudAndTelemetry();
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      updateFrame(dt);
      renderer.render(scene, camera);

      if (reducedMotion && !interactive) return;
      if (isSoftwareGl) {
        afterDraw(renderer, tick, (id) => {
          timeoutId = id;
        });
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    updateFrame(0.016);
    projectHudAndTelemetry();
    renderer.render(scene, camera);
    if (!reducedMotion || interactive) {
      if (isSoftwareGl) {
        afterDraw(renderer, tick, (id) => {
          timeoutId = id;
        });
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      container.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls?.dispose();
      envTex.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [compact, interactive, nodesSignature]);

  if (fallbackMode) {
    return (
      <div className={`relative flex items-center justify-center overflow-hidden ${className}`}>
        <svg
          viewBox="0 0 360 360"
          className="w-full h-full max-w-[340px] opacity-90"
          aria-label="Global orbital aviation network connecting India and international hubs"
        >
          <defs>
            <radialGradient id="anxGlobeFallback" cx="50%" cy="45%" r="50%">
              <stop offset="0%" stopColor="#132D54" />
              <stop offset="70%" stopColor="#0A1830" />
              <stop offset="100%" stopColor="#070B14" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="180" cy="180" r="126" fill="url(#anxGlobeFallback)" stroke="#2785FF" strokeOpacity="0.4" />
          <ellipse cx="180" cy="180" rx="158" ry="52" fill="none" stroke="#00D9FF" strokeOpacity="0.22" transform="rotate(-18 180 180)" />
          <path d="M98 148 Q180 86 248 164" fill="none" stroke="#00D9FF" strokeWidth="2" strokeDasharray="5 5" />
          <path d="M128 166 Q186 218 272 192" fill="none" stroke="#8665FF" strokeWidth="1.8" strokeDasharray="5 5" />
          <circle cx="98" cy="148" r="5" fill="#2785FF" />
          <circle cx="188" cy="176" r="7" fill="#00D9FF" />
          <circle cx="248" cy="164" r="5" fill="#22C98A" />
          <text x="172" y="198" fill="#00D9FF" fontSize="11" fontFamily="IBM Plex Mono">
            {activeAirportCode}
          </text>
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      className={`relative w-full h-full min-h-[240px] select-none overflow-hidden ${
        interactive
          ? isHoveringClickable
            ? 'cursor-pointer touch-none'
            : 'cursor-grab active:cursor-grabbing touch-none'
          : ''
      } ${className}`}
      aria-label={`Interactive 3D satellite Earth showing ${nodes.length} airports, orbital satellites, and flight corridors`}
    >
      {/* Projected front-hemisphere hub labels */}
      {interactive && showLabels && projectedLabels.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-[2]">
          {projectedLabels.map((lbl) => (
            <span
              key={lbl.code}
              style={{
                transform: `translate(${Math.round(lbl.x)}px, ${Math.round(lbl.y)}px) translate(-50%, -145%)`,
              }}
              className={`absolute top-0 left-0 px-1.5 py-0.5 rounded font-mono text-[9px] font-semibold tracking-wide leading-none border whitespace-nowrap ${
                lbl.role === 'ORIGIN'
                  ? 'bg-[#051B14] border-[#22C98A] text-[#4ADE80]'
                  : lbl.role === 'DEST'
                  ? 'bg-[#061826] border-[#00D9FF] text-[#00D9FF]'
                  : lbl.isActive
                  ? 'bg-[#061324] border-[#00D9FF] text-[#00D9FF]'
                  : lbl.isPrimary
                  ? 'bg-[#0C0F24] border-[#8665FF]/70 text-[#D4C8FF]'
                  : lbl.isIndia
                  ? 'bg-[#061718] border-[#22C98A]/55 text-[#86EFAC]'
                  : 'bg-[#071120] border-[#2785FF]/55 text-[#93C5FD]'
              }`}
            >
              {lbl.code}
            </span>
          ))}
        </div>
      )}

      {/* Projected satellite constellation tags (when architecture overlay is active) */}
      {interactive && showArchOverlay && showSatellites && projectedSatTags.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-[3]">
          {projectedSatTags.map((st) => (
            <span
              key={st.name}
              style={{
                transform: `translate(${Math.round(st.x)}px, ${Math.round(st.y)}px) translate(10px, -50%)`,
                borderColor: st.isLinked ? '#00F0FF' : `${st.colorHex}88`,
              }}
              className={`absolute top-0 left-0 px-1.5 py-0.5 rounded font-mono text-[9px] leading-none border whitespace-nowrap ${
                st.isLinked
                  ? 'bg-[#051828] text-[#00F0FF] font-semibold'
                  : 'bg-[#070D19] text-[#CBD6E6]'
              }`}
            >
              {st.name} · {st.altKm >= 10000 ? `${(st.altKm / 1000).toFixed(1)}k` : st.altKm}km
            </span>
          ))}
        </div>
      )}

      {/* Projected SIGMET weather hazard tags (visible in WEATHER mode) */}
      {interactive && globeMode === 'WEATHER' && showLabels && projectedWeatherTags.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-[3]">
          {projectedWeatherTags.map((wt) => (
            <span
              key={wt.id}
              style={{
                transform: `translate(${Math.round(wt.x)}px, ${Math.round(wt.y)}px) translate(-50%, -50%)`,
                borderColor: wt.colorHex,
                color: wt.colorHex,
              }}
              className="absolute top-0 left-0 px-1.5 py-0.5 rounded font-mono text-[9px] font-semibold leading-none border bg-[#070C18] whitespace-nowrap shadow-md"
            >
              {wt.severity === 'SEVERE' ? 'SIGMET' : 'WX'} · {wt.label.split(' ')[0]} {wt.windKts}kt
            </span>
          ))}
        </div>
      )}

      {/* Projected live flight position pill over the isolated corridor aircraft */}
      {interactive && flightTag && (
        <div
          style={{
            transform: `translate(${Math.round(flightTag.x)}px, ${Math.round(flightTag.y)}px) translate(-50%, -165%)`,
          }}
          className="pointer-events-none absolute top-0 left-0 z-[4] px-2 py-1 rounded-md bg-[#061424] border border-[#00F0FF] text-[10px] font-mono text-[#F4F7FC] shadow-xl whitespace-nowrap flex items-center gap-1.5"
        >
          <span className="text-[#00F0FF] font-semibold">{flightTag.callsign}</span>
          {flightTag.fl && (
            <>
              <span className="text-[#3C5070]">·</span>
              <span className="text-[#FFB547] tabular-nums">{flightTag.fl}</span>
            </>
          )}
          <span className="text-[#3C5070]">·</span>
          <span className="text-[#22C98A] tabular-nums">{flightTag.pct}%</span>
          <span className="text-[#3C5070]">·</span>
          <span className="text-[#CBD6E6]">{flightTag.nearest}</span>
        </div>
      )}

      {/* Hover tooltip */}
      {interactive && hoverInfo && (
        <div
          style={{
            transform: `translate(${Math.round(hoverInfo.x + 14)}px, ${Math.round(hoverInfo.y - 26)}px)`,
          }}
          className="pointer-events-none absolute top-0 left-0 z-[5] px-2.5 py-1 rounded-md bg-[#0A111F] border border-[#00D9FF]/60 text-[11px] font-mono text-[#F4F7FC] shadow-lg whitespace-nowrap"
        >
          {hoverInfo.text}
        </div>
      )}
    </div>
  );
}
