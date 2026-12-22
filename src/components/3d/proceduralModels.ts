import * as THREE from 'three';
import { GLOBAL_WEATHER_CELLS } from './flightCorridors.ts';

export interface ProceduralTextureSet {
  earthColor: THREE.CanvasTexture;
  terrainColor: THREE.CanvasTexture;
  nightColor: THREE.CanvasTexture;
  airplaneWayColor: THREE.CanvasTexture;
  standardMapColor: THREE.CanvasTexture;
  weatherColor: THREE.CanvasTexture;
  weatherRadarOverlay: THREE.CanvasTexture;
  earthRoughness: THREE.CanvasTexture;
  earthClouds: THREE.CanvasTexture;
  runway: THREE.CanvasTexture;
  apron: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
}

// Deterministic pseudo-random helper so satellite terrain/clouds look consistent across sessions
function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. High-resolution procedural Satellite Earth texture (2048x1024)
  //    Deep ocean bathymetry, coastal shelves, realistic biome-tinted continents,
  //    subtle night city lights, polar ice caps, and precision satellite lat/lng grid.
  const W = 2048;
  const H = 1024;
  const earthCanvas = document.createElement('canvas');
  earthCanvas.width = W;
  earthCanvas.height = H;
  const ectx = earthCanvas.getContext('2d')!;

  // Matching roughness canvas (oceans reflective = dark, land matte = bright)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 1024;
  roughCanvas.height = 512;
  const rgCtx = roughCanvas.getContext('2d')!;
  rgCtx.fillStyle = '#4a4a4a'; // Ocean: lower roughness for subtle solar glint
  rgCtx.fillRect(0, 0, 1024, 512);

  // Ocean bathymetry base gradient (Google Maps satellite crystal ocean aesthetic)
  const ocean = ectx.createLinearGradient(0, 0, 0, H);
  ocean.addColorStop(0, '#0f3660');
  ocean.addColorStop(0.16, '#0a2b54');
  ocean.addColorStop(0.36, '#0a3a70');
  ocean.addColorStop(0.5, '#0d4a8a');
  ocean.addColorStop(0.64, '#0a376a');
  ocean.addColorStop(0.84, '#09284f');
  ocean.addColorStop(1, '#0e335c');
  ectx.fillStyle = ocean;
  ectx.fillRect(0, 0, W, H);

  // Bathymetry trenches / abyssal mottling
  const rand = seededRand(4207);
  for (let i = 0; i < 480; i++) {
    const cx = rand() * W;
    const cy = rand() * H;
    const r = 20 + rand() * 120;
    const g = ectx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const bright = rand() > 0.45;
    g.addColorStop(0, bright ? 'rgba(28, 134, 198, 0.16)' : 'rgba(4, 16, 36, 0.2)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ectx.fillStyle = g;
    ectx.beginPath();
    ectx.arc(cx, cy, r, 0, Math.PI * 2);
    ectx.fill();
  }

  // Equirectangular helper matching latLngToVector3
  const toPx = (lat: number, lng: number, cw = W, ch = H): [number, number] => [
    ((lng + 180) / 360) * cw,
    ((90 - lat) / 180) * ch,
  ];

  const tracePoly = (ctx: CanvasRenderingContext2D, coords: Array<[number, number]>, cw: number, ch: number) => {
    ctx.beginPath();
    coords.forEach(([lat, lng], idx) => {
      const [px, py] = toPx(lat, lng, cw, ch);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  };

  interface LandPoly {
    coords: Array<[number, number]>;
    satFill: string;
    terrainFill: string;
    ice?: boolean;
  }

  const landmasses: LandPoly[] = [
    // Eurasia (with Middle East, India, SE Asia, China, Siberia)
    {
      coords: [
        [71, 28], [73, 55], [72, 82], [75, 104], [71, 138], [67, 174], [61, 166],
        [54, 142], [44, 136], [38, 129], [35, 129], [39, 124], [32, 122], [23, 117],
        [20, 110], [12, 109], [9, 105], [13, 101], [2, 104], [8, 98], [16, 97],
        [22, 91], [22, 88], [17, 83], [13, 80.3], [8, 77.5], [12, 75], [19, 72.8],
        [23, 68.5], [25, 62], [26, 56], [22, 59.5], [15, 52], [12.8, 44.5], [18, 41],
        [26, 36], [30, 32.5], [35, 36], [41, 29], [40, 24], [46, 14], [43, 5],
        [36, -6], [43, -9], [48, -4], [51, 2], [54, 8], [58, 10], [60, 5], [64, 10],
        [68, 16],
      ],
      satFill: '#296346',
      terrainFill: '#618f5c',
    },
    // Scandinavia
    { coords: [[69, 20], [70, 29], [66, 25], [60, 20], [56, 13], [60, 10], [64, 12]], satFill: '#2e6b4d', terrainFill: '#679462' },
    // UK & Ireland
    { coords: [[58.6, -5], [58, -1.8], [53, 1.5], [50.2, -5.2], [54.5, -5.5]], satFill: '#32724f', terrainFill: '#66945f' },
    { coords: [[55.2, -8], [54.5, -5.6], [51.8, -8.5], [52.2, -10.2]], satFill: '#32724f', terrainFill: '#66945f' },
    // Sri Lanka
    { coords: [[9.8, 80.2], [7.8, 81.8], [5.9, 80.5], [7.2, 79.8]], satFill: '#33754e', terrainFill: '#608e5a' },
    // Japan
    { coords: [[44, 144], [40, 141.5], [35.4, 140.4], [33.5, 130.5], [36.5, 136], [40.5, 139.8]], satFill: '#2f6d4c', terrainFill: '#6c9264' },
    // Taiwan & Philippines
    { coords: [[25.2, 121.6], [22.1, 120.8], [24, 120.2]], satFill: '#32754e', terrainFill: '#689360' },
    { coords: [[18.5, 122], [13.5, 124.2], [6.5, 126], [7, 123], [14, 120.5]], satFill: '#2e6c4a', terrainFill: '#658f5e' },
    // Indonesia / SE Asia islands
    { coords: [[5.5, 95.3], [-5.8, 105.6], [-5.4, 103.5], [3.5, 96.2]], satFill: '#266946', terrainFill: '#5d8b59' },
    { coords: [[6.4, 117.2], [1.2, 118.4], [-3.4, 116.2], [-2.8, 109.8], [4.2, 112.2]], satFill: '#266946', terrainFill: '#5d8b59' },
    { coords: [[-6.1, 105.8], [-8.5, 115.6], [-8.7, 113.5], [-6.8, 106.5]], satFill: '#266946', terrainFill: '#5d8b59' },
    { coords: [[-1, 131], [-5, 141], [-9.5, 148], [-8, 138], [-3.5, 132]], satFill: '#256744', terrainFill: '#5c8957' },
    // Africa & Madagascar
    {
      coords: [
        [35.8, -5.8], [37.1, 10.2], [32.5, 15.2], [31.5, 25], [31.2, 32.5], [22, 37],
        [12.2, 43.5], [11.5, 51.2], [2, 45.2], [-10, 40.5], [-25.5, 34.8], [-34.6, 20.1],
        [-33.5, 18.1], [-22, 14], [-8, 12.8], [4.5, 9.2], [5.2, -3.5], [4.5, -8.5],
        [14.7, -17.4], [21.5, -17], [28, -12.5],
      ],
      satFill: '#3b6a42',
      terrainFill: '#7f9a5d',
    },
    { coords: [[-12.2, 49.3], [-18, 49.5], [-25.4, 46.8], [-25, 44.2], [-16, 44.6]], satFill: '#346a49', terrainFill: '#6a955f' },
    // Australia & New Zealand
    {
      coords: [
        [-12.2, 130.8], [-11.5, 136], [-15.8, 137], [-11.2, 142.5], [-19.5, 148],
        [-28, 153.5], [-37.6, 149.8], [-38.2, 141], [-35, 136], [-32, 132],
        [-35, 117.5], [-31.8, 115.6], [-21.5, 114.2], [-16, 123.5],
      ],
      satFill: '#7c6543',
      terrainFill: '#a89265',
    },
    { coords: [[-35.5, 173], [-41, 175.8], [-46.2, 167.2], [-42.5, 170.5]], satFill: '#2f6e4e', terrainFill: '#679460' },
    // North America
    {
      coords: [
        [70.5, -162], [71, -135], [68, -94], [61, -78], [59, -65], [51, -56],
        [44, -64], [40, -74], [35, -75.5], [25.2, -80.2], [30, -85], [29, -95],
        [21, -97], [21.5, -87], [15, -83.5], [8.5, -78.5], [10.5, -85], [18, -103],
        [23, -106], [31, -114], [32.5, -117], [38, -123], [48.5, -124.8], [57, -136],
        [61, -150], [56, -162], [63, -166],
      ],
      satFill: '#2d6847',
      terrainFill: '#648f5c',
    },
    // Greenland & Iceland
    { coords: [[82, -28], [72, -22], [60, -44], [68, -53], [78, -68], [83, -45]], satFill: '#bfd4e6', terrainFill: '#cfdbe6', ice: true },
    { coords: [[66.5, -24], [66, -14], [63.5, -18], [64.5, -24]], satFill: '#5d8699', terrainFill: '#8aa4b5' },
    // South America
    {
      coords: [
        [11, -74.5], [10.2, -62], [4, -51], [-5.5, -35.2], [-15, -39], [-23, -42.5],
        [-34.5, -53.5], [-43, -64], [-54.8, -68], [-52, -74], [-42, -73.8],
        [-18, -71], [-5, -81], [4, -77.5],
      ],
      satFill: '#2a6a44',
      terrainFill: '#5f8f5b',
    },
    // Antarctica
    {
      coords: [
        [-70, -180], [-68, -130], [-72, -80], [-64, -58], [-70, -20], [-69, 20],
        [-67, 70], [-66, 120], [-71, 165], [-70, 180], [-90, 180], [-90, -180],
      ],
      satFill: '#c8dced',
      terrainFill: '#d9e3ec',
      ice: true,
    },
  ];

  for (const lm of landmasses) {
    // Shallow turquoise coral shelf on Satellite map
    ectx.save();
    tracePoly(ectx, lm.coords, W, H);
    ectx.strokeStyle = lm.ice ? 'rgba(170, 214, 244, 0.3)' : 'rgba(42, 198, 228, 0.36)';
    ectx.lineWidth = 20;
    ectx.lineJoin = 'round';
    ectx.stroke();
    ectx.restore();

    ectx.save();
    tracePoly(ectx, lm.coords, W, H);
    ectx.strokeStyle = lm.ice ? 'rgba(195, 228, 250, 0.38)' : 'rgba(56, 214, 228, 0.44)';
    ectx.lineWidth = 7;
    ectx.lineJoin = 'round';
    ectx.stroke();
    ectx.restore();

    ectx.save();
    tracePoly(ectx, lm.coords, W, H);
    ectx.fillStyle = lm.satFill;
    ectx.fill();
    ectx.strokeStyle = lm.ice ? 'rgba(225, 242, 255, 0.55)' : 'rgba(145, 222, 242, 0.36)';
    ectx.lineWidth = 1.5;
    ectx.stroke();
    ectx.restore();

    // Matte land roughness
    rgCtx.save();
    tracePoly(rgCtx, lm.coords, 1024, 512);
    rgCtx.fillStyle = '#cfcfcf';
    rgCtx.fill();
    rgCtx.restore();
  }

  // Natural biome shading on Satellite canvas (deserts, alpine peaks, tropical rainforests)
  const drawBiome = (ctx: CanvasRenderingContext2D, lat: number, lng: number, rxDeg: number, ryDeg: number, color: string) => {
    const [px, py] = toPx(lat, lng, W, H);
    const rx = (rxDeg / 360) * W;
    const ry = (ryDeg / 180) * H;
    const grad = ctx.createRadialGradient(px, py, 0, px, py, Math.max(rx, ry));
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, ry / Math.max(1, rx));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Sahara, Arabian, Thar, Gobi, Outback, Southwest US deserts
  drawBiome(ectx, 23, 12, 24, 11, 'rgba(182, 148, 94, 0.72)');
  drawBiome(ectx, 23, 46, 11, 8, 'rgba(186, 152, 98, 0.75)');
  drawBiome(ectx, 27, 71, 5, 4.5, 'rgba(166, 138, 90, 0.56)');
  drawBiome(ectx, 42, 102, 16, 7, 'rgba(162, 138, 98, 0.56)');
  drawBiome(ectx, -24, 134, 14, 8, 'rgba(186, 122, 72, 0.68)');
  drawBiome(ectx, 35, -110, 10, 7, 'rgba(164, 132, 86, 0.52)');
  // Himalayan & Tibetan plateau snow/stone
  drawBiome(ectx, 32, 86, 12, 5.5, 'rgba(218, 230, 242, 0.65)');
  // Andes ridge & Rockies
  drawBiome(ectx, -22, -68, 3.2, 20, 'rgba(205, 218, 230, 0.45)');
  drawBiome(ectx, 44, -112, 5.5, 13, 'rgba(190, 205, 220, 0.42)');
  // Equatorial rainforests (Amazon, Congo, India/SE Asia)
  drawBiome(ectx, -4, -62, 16, 10, 'rgba(28, 108, 58, 0.58)');
  drawBiome(ectx, 0, 20, 11, 8, 'rgba(24, 98, 54, 0.54)');
  drawBiome(ectx, 18, 79, 8, 9, 'rgba(42, 126, 76, 0.48)');

  // Fine satellite terrain speckle so coastlines and land look textured like satellite imagery
  for (let i = 0; i < 2200; i++) {
    const px = rand() * W;
    const py = rand() * H;
    const sz = 2 + rand() * 5;
    ectx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ectx.fillRect(px, py, sz, sz);
  }

  const earthColor = new THREE.CanvasTexture(earthCanvas);
  earthColor.colorSpace = THREE.SRGBColorSpace;
  earthColor.anisotropy = Math.min(8, maxAnisotropy);

  // ---------------------------------------------------------------------------
  // 1b. TERRAIN RELIEF TEXTURE (Google Maps Terrain View: bright topo relief + contour bands)
  // ---------------------------------------------------------------------------
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = W;
  terrainCanvas.height = H;
  const tctx = terrainCanvas.getContext('2d')!;
  const tOcean = tctx.createLinearGradient(0, 0, 0, H);
  tOcean.addColorStop(0, '#2b5d82');
  tOcean.addColorStop(0.5, '#1e5078');
  tOcean.addColorStop(1, '#2a5a7f');
  tctx.fillStyle = tOcean;
  tctx.fillRect(0, 0, W, H);
  for (const lm of landmasses) {
    tctx.save();
    tracePoly(tctx, lm.coords, W, H);
    tctx.strokeStyle = 'rgba(130, 192, 224, 0.55)';
    tctx.lineWidth = 10;
    tctx.lineJoin = 'round';
    tctx.stroke();
    tctx.fillStyle = lm.terrainFill;
    tctx.fill();
    tctx.strokeStyle = '#183a54';
    tctx.lineWidth = 1.6;
    tctx.stroke();
    tctx.restore();
  }
  // Elevation contour plateaus & alpine peaks
  drawBiome(tctx, 32, 86, 13, 6, 'rgba(235, 240, 245, 0.85)');
  drawBiome(tctx, 35, 84, 17, 8, 'rgba(190, 165, 118, 0.65)');
  drawBiome(tctx, -20, -68, 3.5, 22, 'rgba(225, 232, 238, 0.78)');
  drawBiome(tctx, 44, -112, 6, 14, 'rgba(205, 196, 175, 0.68)');
  drawBiome(tctx, 46, 10, 6, 3, 'rgba(226, 234, 240, 0.78)');
  drawBiome(tctx, 23, 12, 24, 11, 'rgba(208, 180, 124, 0.62)');
  drawBiome(tctx, -24, 134, 14, 8, 'rgba(206, 152, 98, 0.6)');
  const terrainColor = new THREE.CanvasTexture(terrainCanvas);
  terrainColor.colorSpace = THREE.SRGBColorSpace;
  terrainColor.anisotropy = Math.min(8, maxAnisotropy);

  // ---------------------------------------------------------------------------
  // 1c. AIRPLANE WAY TEXTURE (Aeronautical Airways / FIR Sector Chart)
  // ---------------------------------------------------------------------------
  const wayCanvas = document.createElement('canvas');
  wayCanvas.width = W;
  wayCanvas.height = H;
  const wctx = wayCanvas.getContext('2d')!;
  wctx.fillStyle = '#050d1a';
  wctx.fillRect(0, 0, W, H);
  for (const lm of landmasses) {
    wctx.save();
    tracePoly(wctx, lm.coords, W, H);
    wctx.fillStyle = lm.ice ? '#15273e' : '#0f1f36';
    wctx.fill();
    wctx.strokeStyle = '#38bdf8';
    wctx.lineWidth = 1.8;
    wctx.stroke();
    wctx.restore();
  }
  // Aeronautical FIR lat/lng airway grid + equator & tropic jet tracks
  wctx.strokeStyle = 'rgba(0, 217, 255, 0.22)';
  wctx.lineWidth = 1.1;
  for (let lng = -180; lng <= 180; lng += 15) {
    const [x] = toPx(0, lng, W, H);
    wctx.beginPath();
    wctx.moveTo(x, 0);
    wctx.lineTo(x, H);
    wctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const [, y] = toPx(lat, 0, W, H);
    wctx.beginPath();
    wctx.moveTo(0, y);
    wctx.lineTo(W, y);
    wctx.stroke();
  }
  wctx.strokeStyle = 'rgba(255, 181, 71, 0.35)';
  wctx.setLineDash([8, 6]);
  for (const lat of [23.4, 0, -23.4]) {
    const [, y] = toPx(lat, 0, W, H);
    wctx.beginPath();
    wctx.moveTo(0, y);
    wctx.lineTo(W, y);
    wctx.stroke();
  }
  wctx.setLineDash([]);
  const airplaneWayColor = new THREE.CanvasTexture(wayCanvas);
  airplaneWayColor.colorSpace = THREE.SRGBColorSpace;
  airplaneWayColor.anisotropy = Math.min(8, maxAnisotropy);

  // ---------------------------------------------------------------------------
  // 1d. NIGHT LIGHTS (Black Marble) TEXTURE
  // ---------------------------------------------------------------------------
  const cities: Array<[number, number, number]> = [
    [17.24, 78.43, 8], [19.09, 72.87, 9], [17.72, 83.22, 6],
    [28.56, 77.1, 9.5], [13.2, 77.71, 7.5], [13.0, 80.17, 7],
    [22.65, 88.45, 7], [23.02, 72.57, 6], [18.58, 73.92, 6],
    [25.25, 55.36, 8.5], [25.27, 51.61, 6.5], [41.27, 28.75, 7],
    [1.36, 103.99, 8], [13.69, 100.75, 7], [22.3, 113.9, 8.5],
    [35.76, 140.38, 9.5], [37.46, 126.44, 7.5], [-33.94, 151.17, 7],
    [51.47, -0.45, 9], [49.01, 2.55, 8], [50.03, 8.56, 7.5],
    [52.31, 4.76, 6.5], [40.64, -73.77, 10], [37.62, -122.38, 8],
    [33.94, -118.4, 8], [-23.43, -46.47, 7.5], [-26.14, 28.25, 6.5],
  ];

  const nightCanvas = document.createElement('canvas');
  nightCanvas.width = W;
  nightCanvas.height = H;
  const nctx = nightCanvas.getContext('2d')!;
  nctx.fillStyle = '#02050b';
  nctx.fillRect(0, 0, W, H);
  for (const lm of landmasses) {
    nctx.save();
    tracePoly(nctx, lm.coords, W, H);
    nctx.fillStyle = '#070f1d';
    nctx.fill();
    nctx.strokeStyle = 'rgba(56, 189, 248, 0.2)';
    nctx.lineWidth = 1.2;
    nctx.stroke();
    nctx.restore();
  }
  for (const [lat, lng, r] of cities) {
    const [px, py] = toPx(lat, lng, W, H);
    const glow = nctx.createRadialGradient(px, py, 0, px, py, r * 4.6);
    glow.addColorStop(0, 'rgba(255, 232, 165, 1)');
    glow.addColorStop(0.28, 'rgba(255, 181, 71, 0.72)');
    glow.addColorStop(0.6, 'rgba(0, 217, 255, 0.28)');
    glow.addColorStop(1, 'rgba(0, 217, 255, 0)');
    nctx.fillStyle = glow;
    nctx.beginPath();
    nctx.arc(px, py, r * 4.6, 0, Math.PI * 2);
    nctx.fill();
  }
  const nightColor = new THREE.CanvasTexture(nightCanvas);
  nightColor.colorSpace = THREE.SRGBColorSpace;
  nightColor.anisotropy = Math.min(8, maxAnisotropy);

  // ---------------------------------------------------------------------------
  // 1e. STANDARD VECTOR MAP TEXTURE (Google Maps Cartographic Default style)
  // ---------------------------------------------------------------------------
  const mapCanvas = document.createElement('canvas');
  mapCanvas.width = W;
  mapCanvas.height = H;
  const mctx = mapCanvas.getContext('2d')!;
  mctx.fillStyle = '#14385c';
  mctx.fillRect(0, 0, W, H);
  for (const lm of landmasses) {
    mctx.save();
    tracePoly(mctx, lm.coords, W, H);
    mctx.fillStyle = lm.ice ? '#354f6b' : '#21364c';
    mctx.fill();
    mctx.strokeStyle = '#5382ad';
    mctx.lineWidth = 1.6;
    mctx.stroke();
    mctx.restore();
  }
  mctx.strokeStyle = 'rgba(145, 184, 222, 0.14)';
  mctx.lineWidth = 1;
  for (let lng = -180; lng <= 180; lng += 30) {
    const [x] = toPx(0, lng, W, H);
    mctx.beginPath();
    mctx.moveTo(x, 0);
    mctx.lineTo(x, H);
    mctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const [, y] = toPx(lat, 0, W, H);
    mctx.beginPath();
    mctx.moveTo(0, y);
    mctx.lineTo(W, y);
    mctx.stroke();
  }
  const standardMapColor = new THREE.CanvasTexture(mapCanvas);
  standardMapColor.colorSpace = THREE.SRGBColorSpace;
  standardMapColor.anisotropy = Math.min(8, maxAnisotropy);

  // ---------------------------------------------------------------------------
  // 1f. WEATHER RADAR MAP TEXTURE (Doppler Precipitation, Jet Streams, Isobars)
  // ---------------------------------------------------------------------------
  const wxCanvas = document.createElement('canvas');
  wxCanvas.width = W;
  wxCanvas.height = H;
  const wx = wxCanvas.getContext('2d')!;

  // Thermal latitude background (polar cold navy -> equatorial warm dark slate)
  const wxBg = wx.createLinearGradient(0, 0, 0, H);
  wxBg.addColorStop(0, '#071830');
  wxBg.addColorStop(0.24, '#09223f');
  wxBg.addColorStop(0.5, '#102b44');
  wxBg.addColorStop(0.76, '#09223f');
  wxBg.addColorStop(1, '#071830');
  wx.fillStyle = wxBg;
  wx.fillRect(0, 0, W, H);

  for (const lm of landmasses) {
    wx.save();
    tracePoly(wx, lm.coords, W, H);
    wx.fillStyle = lm.ice ? '#1a324c' : '#12263b';
    wx.fill();
    wx.strokeStyle = 'rgba(103, 185, 255, 0.45)';
    wx.lineWidth = 1.4;
    wx.stroke();
    wx.restore();
  }

  // Barometric isobar pressure contours (High & Low synoptic systems)
  const drawIsobarSystem = (lat: number, lng: number, rxDeg: number, ryDeg: number, color: string) => {
    const [cx, cy] = toPx(lat, lng, W, H);
    const rx = (rxDeg / 360) * W;
    const ry = (ryDeg / 180) * H;
    wx.save();
    wx.strokeStyle = color;
    wx.lineWidth = 1.2;
    for (let ring = 1; ring <= 4; ring++) {
      wx.beginPath();
      wx.ellipse(cx, cy, rx * (ring * 0.42), ry * (ring * 0.42), 0.18, 0, Math.PI * 2);
      wx.stroke();
    }
    wx.restore();
  };
  drawIsobarSystem(51, -32, 24, 14, 'rgba(255, 181, 71, 0.32)');
  drawIsobarSystem(16.5, 77, 18, 12, 'rgba(255, 82, 104, 0.34)');
  drawIsobarSystem(41, 150, 26, 14, 'rgba(56, 189, 248, 0.3)');
  drawIsobarSystem(-36, 95, 22, 12, 'rgba(56, 189, 248, 0.24)');

  // 250 hPa Jet Stream flow ribbons + directional chevrons
  const jetPaths: Array<Array<[number, number]>> = [
    [[42, -135], [44, -95], [49, -50], [52, -10], [47, 35], [39, 85], [37, 132], [43, 175]],
    [[26, -15], [27, 25], [28, 60], [26, 95], [30, 135]],
    [[-42, -110], [-44, -40], [-40, 25], [-43, 95], [-38, 160]],
  ];
  wx.save();
  wx.strokeStyle = 'rgba(0, 217, 255, 0.48)';
  wx.lineWidth = 2.4;
  wx.setLineDash([14, 8]);
  for (const path of jetPaths) {
    wx.beginPath();
    path.forEach(([lat, lng], i) => {
      const [px, py] = toPx(lat, lng, W, H);
      if (i === 0) wx.moveTo(px, py);
      else wx.lineTo(px, py);
    });
    wx.stroke();
  }
  wx.setLineDash([]);
  wx.restore();

  // Doppler Radar precipitation cells anchored to GLOBAL_WEATHER_CELLS
  const wxRand = seededRand(9091);
  for (const cell of GLOBAL_WEATHER_CELLS) {
    const [cx, cy] = toPx(cell.lat, cell.lng, W, H);
    const radPx = Math.max(24, (cell.radiusKm / 20000) * W);
    // Green outer precipitation envelope
    const outer = wx.createRadialGradient(cx, cy, 0, cx, cy, radPx * 1.35);
    outer.addColorStop(0, cell.severity === 'SEVERE' ? 'rgba(255, 62, 118, 0.85)' : cell.severity === 'MODERATE' ? 'rgba(255, 181, 71, 0.82)' : 'rgba(56, 189, 248, 0.72)');
    outer.addColorStop(0.32, cell.severity === 'SEVERE' ? 'rgba(255, 145, 56, 0.75)' : 'rgba(250, 204, 21, 0.56)');
    outer.addColorStop(0.62, 'rgba(34, 201, 138, 0.48)');
    outer.addColorStop(1, 'rgba(34, 201, 138, 0)');
    wx.fillStyle = outer;
    wx.beginPath();
    wx.arc(cx, cy, radPx * 1.35, 0, Math.PI * 2);
    wx.fill();

    // Multi-lobe convective echoes inside the cell
    for (let s = 0; s < 5; s++) {
      const ang = wxRand() * Math.PI * 2;
      const dist = wxRand() * radPx * 0.45;
      const sx = cx + Math.cos(ang) * dist;
      const sy = cy + Math.sin(ang) * dist * 0.65;
      const sr = radPx * (0.18 + wxRand() * 0.24);
      const lobe = wx.createRadialGradient(sx, sy, 0, sx, sy, sr);
      lobe.addColorStop(0, cell.severity === 'SEVERE' ? 'rgba(244, 63, 94, 0.92)' : 'rgba(251, 191, 36, 0.78)');
      lobe.addColorStop(1, 'rgba(0,0,0,0)');
      wx.fillStyle = lobe;
      wx.beginPath();
      wx.arc(sx, sy, sr, 0, Math.PI * 2);
      wx.fill();
    }
  }
  const weatherColor = new THREE.CanvasTexture(wxCanvas);
  weatherColor.colorSpace = THREE.SRGBColorSpace;
  weatherColor.anisotropy = Math.min(8, maxAnisotropy);

  // Drifting translucent Doppler rain/wind swirl overlay texture
  const wxOverlayCanvas = document.createElement('canvas');
  wxOverlayCanvas.width = 1024;
  wxOverlayCanvas.height = 512;
  const wox = wxOverlayCanvas.getContext('2d')!;
  const ovRand = seededRand(5151);
  for (let i = 0; i < 140; i++) {
    const cx = ovRand() * 1024;
    const cy = 44 + ovRand() * 424;
    const rx = 18 + ovRand() * 68;
    const ry = 7 + ovRand() * 20;
    const g = wox.createRadialGradient(cx, cy, 0, cx, cy, rx);
    const tier = ovRand();
    const col = tier > 0.78 ? '255, 181, 71' : tier > 0.4 ? '34, 201, 138' : '56, 189, 248';
    const alpha = 0.08 + ovRand() * 0.16;
    g.addColorStop(0, `rgba(${col}, ${alpha})`);
    g.addColorStop(1, `rgba(${col}, 0)`);
    wox.save();
    wox.translate(cx, cy);
    wox.scale(1, ry / rx);
    wox.fillStyle = g;
    wox.beginPath();
    wox.arc(0, 0, rx, 0, Math.PI * 2);
    wox.fill();
    wox.restore();
  }
  const weatherRadarOverlay = new THREE.CanvasTexture(wxOverlayCanvas);
  weatherRadarOverlay.colorSpace = THREE.SRGBColorSpace;
  weatherRadarOverlay.anisotropy = Math.min(4, maxAnisotropy);

  const earthRoughness = new THREE.CanvasTexture(roughCanvas);
  earthRoughness.anisotropy = Math.min(4, maxAnisotropy);

  // 1b. Procedural satellite cloud deck texture (transparent canvas with soft wispy bands)
  const cloudCanvas = document.createElement('canvas');
  cloudCanvas.width = 1024;
  cloudCanvas.height = 512;
  const cctx = cloudCanvas.getContext('2d')!;
  const cRand = seededRand(8813);
  for (let i = 0; i < 240; i++) {
    const cx = cRand() * 1024;
    const cy = 28 + cRand() * 456;
    const rx = 20 + cRand() * 90;
    const ry = 8 + cRand() * 24;
    const g = cctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
    const alpha = 0.06 + cRand() * 0.14;
    g.addColorStop(0, `rgba(225, 240, 255, ${alpha})`);
    g.addColorStop(1, 'rgba(225, 240, 255, 0)');
    cctx.save();
    cctx.translate(cx, cy);
    cctx.scale(1, ry / rx);
    cctx.fillStyle = g;
    cctx.beginPath();
    cctx.arc(0, 0, rx, 0, Math.PI * 2);
    cctx.fill();
    cctx.restore();
  }
  const earthClouds = new THREE.CanvasTexture(cloudCanvas);
  earthClouds.colorSpace = THREE.SRGBColorSpace;
  earthClouds.anisotropy = Math.min(4, maxAnisotropy);

  // 2. Runway asphalt texture with threshold piano keys & centerline
  const rwyCanvas = document.createElement('canvas');
  rwyCanvas.width = 1024;
  rwyCanvas.height = 256;
  const rctx = rwyCanvas.getContext('2d')!;
  rctx.fillStyle = '#18202c';
  rctx.fillRect(0, 0, 1024, 256);

  for (let i = 0; i < 6000; i++) {
    const gx = Math.random() * 1024;
    const gy = Math.random() * 256;
    const v = 22 + Math.floor(Math.random() * 18);
    rctx.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
    rctx.fillRect(gx, gy, 2, 2);
  }
  const skidGrad = rctx.createLinearGradient(0, 100, 0, 156);
  skidGrad.addColorStop(0, 'rgba(5, 8, 12, 0)');
  skidGrad.addColorStop(0.5, 'rgba(5, 8, 12, 0.45)');
  skidGrad.addColorStop(1, 'rgba(5, 8, 12, 0)');
  rctx.fillStyle = skidGrad;
  rctx.fillRect(100, 96, 824, 64);
  rctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
  rctx.fillRect(14, 16, 996, 6);
  rctx.fillRect(14, 234, 996, 6);
  rctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  for (let x = 110; x < 914; x += 64) {
    rctx.fillRect(x, 124, 38, 8);
  }
  for (let y = 32; y <= 208; y += 22) {
    if (Math.abs(y - 120) < 12) continue;
    rctx.fillRect(28, y, 42, 11);
    rctx.fillRect(954, y, 42, 11);
  }
  rctx.fillRect(130, 62, 70, 22);
  rctx.fillRect(130, 172, 70, 22);
  rctx.fillRect(824, 62, 70, 22);
  rctx.fillRect(824, 172, 70, 22);

  const runway = new THREE.CanvasTexture(rwyCanvas);
  runway.colorSpace = THREE.SRGBColorSpace;
  runway.anisotropy = maxAnisotropy;

  // 3. Apron grid concrete texture
  const apronCanvas = document.createElement('canvas');
  apronCanvas.width = 512;
  apronCanvas.height = 512;
  const actx = apronCanvas.getContext('2d')!;
  actx.fillStyle = '#121b2b';
  actx.fillRect(0, 0, 512, 512);
  actx.strokeStyle = 'rgba(39, 133, 255, 0.14)';
  actx.lineWidth = 1;
  for (let p = 0; p <= 512; p += 32) {
    actx.beginPath();
    actx.moveTo(p, 0);
    actx.lineTo(p, 512);
    actx.stroke();
    actx.beginPath();
    actx.moveTo(0, p);
    actx.lineTo(512, p);
    actx.stroke();
  }
  actx.strokeStyle = 'rgba(0, 217, 255, 0.2)';
  actx.lineWidth = 1.5;
  for (let p = 0; p <= 512; p += 128) {
    actx.beginPath();
    actx.moveTo(p, 0);
    actx.lineTo(p, 512);
    actx.stroke();
    actx.beginPath();
    actx.moveTo(0, p);
    actx.lineTo(512, p);
    actx.stroke();
  }
  const apron = new THREE.CanvasTexture(apronCanvas);
  apron.wrapS = THREE.RepeatWrapping;
  apron.wrapT = THREE.RepeatWrapping;
  apron.repeat.set(8, 8);
  apron.colorSpace = THREE.SRGBColorSpace;
  apron.anisotropy = maxAnisotropy;

  // 4. Radial contact shadow
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const sctx = shCanvas.getContext('2d')!;
  const sg = sctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  sg.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  sg.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shCanvas);

  return {
    earthColor,
    terrainColor,
    nightColor,
    airplaneWayColor,
    standardMapColor,
    weatherColor,
    weatherRadarOverlay,
    earthRoughness,
    earthClouds,
    runway,
    apron,
    contactShadow,
  };
}

/**
 * Composite 7-part orbital communications / EO satellite model (aligned facing -Z nadir).
 */
export function buildSatelliteModel(accentHex = 0x00d9ff, scale = 0.08): THREE.Group {
  const group = new THREE.Group();

  const goldFoilMat = new THREE.MeshStandardMaterial({
    color: 0xd4a44a,
    metalness: 0.88,
    roughness: 0.28,
  });
  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0xd8e3f0,
    metalness: 0.72,
    roughness: 0.32,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x0f3570,
    metalness: 0.65,
    roughness: 0.22,
    emissive: 0x104a96,
    emissiveIntensity: 0.45,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x051424,
    metalness: 0.92,
    roughness: 0.08,
    emissive: accentHex,
    emissiveIntensity: 0.55,
  });

  // Main hexagonal gold-foil bus
  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.72), goldFoilMat);
  group.add(bus);

  // Structural truss arms extending to dual solar wings
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.8, 8), chassisMat);
  boom.rotation.z = Math.PI / 2;
  group.add(boom);

  // Left & Right solar panel arrays
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.04, 0.68), solarMat);
    panel.position.set(side * 1.28, 0, 0);
    group.add(panel);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.055, 0.72), chassisMat);
    frame.position.set(side * 1.28, -0.025, 0);
    frame.scale.set(1, 0.45, 1);
    group.add(frame);
  }

  // Nadir Earth-observation optical barrel (pointing toward +Z so lookAt aims at Earth)
  const opticBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.36, 12), chassisMat);
  opticBarrel.rotation.x = Math.PI / 2;
  opticBarrel.position.set(0, 0, 0.48);
  group.add(opticBarrel);

  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 12), lensMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 0, 0.66);
  group.add(lens);

  // High-gain parabolic dish on side
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), chassisMat);
  dish.position.set(0, 0.48, 0.12);
  dish.rotation.x = Math.PI * 0.85;
  group.add(dish);

  // Telemetry beacon tip
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 8, 8),
    new THREE.MeshBasicMaterial({ color: accentHex })
  );
  beacon.position.set(0, 0.66, 0.24);
  group.add(beacon);

  group.scale.setScalar(scale);
  return group;
}

/**
 * Composite 11-part narrow-body jet (bottom-center pivot flush at Y=0).
 */
export function buildAircraftModel(accentHex: number, scale = 1, grounded = true): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xe8eff8,
    metalness: 0.35,
    roughness: 0.28,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    metalness: 0.45,
    roughness: 0.25,
    emissive: accentHex,
    emissiveIntensity: 0.32,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.85,
    roughness: 0.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b172a,
    metalness: 0.9,
    roughness: 0.1,
    emissive: 0x00d9ff,
    emissiveIntensity: 0.18,
  });

  const bodyY = grounded ? 0.46 : 0;

  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 2.25, 16), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.position.set(0, bodyY, 0);
  fuselage.castShadow = true;
  group.add(fuselage);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.52, 16), bodyMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, bodyY - 0.01, 1.38);
  nose.castShadow = true;
  group.add(nose);

  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.2), glassMat);
  cockpit.position.set(0, bodyY + 0.11, 1.18);
  cockpit.rotation.x = 0.25;
  group.add(cockpit);

  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.58, 16), bodyMat);
  tailCone.rotation.x = -Math.PI / 2;
  tailCone.position.set(0, bodyY + 0.02, -1.4);
  tailCone.castShadow = true;
  group.add(tailCone);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.35);
  wingShape.lineTo(1.55, -0.45);
  wingShape.lineTo(1.55, -0.68);
  wingShape.lineTo(0, -0.22);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.045,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  wingGeo.rotateX(-Math.PI / 2);

  const rightWing = new THREE.Mesh(wingGeo, bodyMat);
  rightWing.position.set(0.08, bodyY - 0.06, 0.12);
  rightWing.castShadow = true;
  group.add(rightWing);

  const leftWing = rightWing.clone();
  leftWing.scale.x = -1;
  leftWing.position.x = -0.08;
  group.add(leftWing);

  const wingletGeo = new THREE.BoxGeometry(0.03, 0.24, 0.18);
  const wR = new THREE.Mesh(wingletGeo, accentMat);
  wR.position.set(1.62, bodyY + 0.07, -0.45);
  wR.rotation.z = -0.18;
  group.add(wR);
  const wL = wR.clone();
  wL.position.x = -1.62;
  wL.rotation.z = 0.18;
  group.add(wL);

  for (const side of [-1, 1]) {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.095, 0.48, 12), metalMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(side * 0.62, bodyY - 0.18, 0.18);
    nacelle.castShadow = true;
    group.add(nacelle);

    const intake = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.016, 8, 16), accentMat);
    intake.position.set(side * 0.62, bodyY - 0.18, 0.42);
    group.add(intake);
  }

  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.42, 0);
  finShape.lineTo(0.68, 0.66);
  finShape.lineTo(0.44, 0.66);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelSize: 0.01,
    bevelThickness: 0.01,
    bevelSegments: 2,
  });
  finGeo.rotateY(-Math.PI / 2);
  const fin = new THREE.Mesh(finGeo, accentMat);
  fin.position.set(0.02, bodyY + 0.11, -1.04);
  fin.castShadow = true;
  group.add(fin);

  const hStab = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.03, 0.28), bodyMat);
  hStab.position.set(0, bodyY + 0.09, -1.32);
  hStab.castShadow = true;
  group.add(hStab);

  if (grounded) {
    const gearCoords: Array<[number, number]> = [
      [0, 0.92],
      [-0.45, -0.05],
      [0.45, -0.05],
    ];
    for (const [gx, gz] of gearCoords) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 8), metalMat);
      strut.position.set(gx, 0.22, gz);
      group.add(strut);
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.06, 10),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 })
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(gx, 0.065, gz);
      group.add(wheel);
    }
  }

  group.scale.setScalar(scale);
  return group;
}

/**
 * Composite airport terminal + control tower + baggage facility tailored per hub.
 */
export function buildAirportTerminal(airportCode: string): THREE.Group {
  const group = new THREE.Group();

  const roofMat = new THREE.MeshPhysicalMaterial({
    color: 0xd2dce8,
    metalness: 0.62,
    roughness: 0.26,
    clearcoat: 0.4,
    clearcoatRoughness: 0.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0e2c4a,
    metalness: 0.82,
    roughness: 0.16,
    emissive: 0x00a8cc,
    emissiveIntensity: 0.26,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x1e2b3e,
    metalness: 0.1,
    roughness: 0.82,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: airportCode === 'BOM' ? 0x8665ff : airportCode === 'VTZ' ? 0x00d9ff : 0x2785ff,
    emissive: airportCode === 'BOM' ? 0x8665ff : airportCode === 'VTZ' ? 0x00d9ff : 0x2785ff,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.4,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(22, 0.36, 7.6), concreteMat);
  base.position.set(0, 0.18, 0);
  base.receiveShadow = true;
  group.add(base);

  const concourseW = airportCode === 'VTZ' ? 16 : 20;
  const concourse = new THREE.Mesh(new THREE.BoxGeometry(concourseW, 2.3, 5.4), glassMat);
  concourse.position.set(0, 1.5, 0);
  concourse.castShadow = true;
  concourse.receiveShadow = true;
  group.add(concourse);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 2.4, 0.42, 6.8), roofMat);
  roof.position.set(0, 2.86, 0);
  roof.castShadow = true;
  group.add(roof);

  const cornice = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 2.5, 0.09, 6.9), accentMat);
  cornice.position.set(0, 2.66, 0);
  group.add(cornice);

  const ribCount = airportCode === 'VTZ' ? 5 : 7;
  for (let i = 0; i < ribCount; i++) {
    const x = -concourseW * 0.44 + (i / (ribCount - 1)) * (concourseW * 0.88);
    const rib = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.24, 7.1),
      new THREE.MeshStandardMaterial({
        color: 0x3b4d68,
        metalness: 0.78,
        roughness: 0.28,
      })
    );
    rib.position.set(x, 3.16, 0);
    group.add(rib);
  }

  if (airportCode === 'BOM') {
    for (const sx of [-1, 1]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.85, 8.2), glassMat);
      pier.position.set(sx * 9.5, 1.28, 4.4);
      pier.rotation.y = sx * 0.42;
      pier.castShadow = true;
      group.add(pier);

      const pRoof = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.3, 8.6), roofMat);
      pRoof.position.set(sx * 9.5, 2.34, 4.4);
      pRoof.rotation.y = sx * 0.42;
      group.add(pRoof);
    }
  } else {
    const pierSpan = airportCode === 'HYD' ? 8.2 : 5.8;
    for (const sx of [-1, 1]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.75, pierSpan), glassMat);
      pier.position.set(sx * (concourseW * 0.42), 1.24, pierSpan * 0.5 + 1.8);
      pier.castShadow = true;
      group.add(pier);

      const pRoof = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.28, pierSpan + 0.5), roofMat);
      pRoof.position.set(sx * (concourseW * 0.42), 2.24, pierSpan * 0.5 + 1.8);
      group.add(pRoof);
    }
  }

  const bagDepot = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.65, 3.6), concreteMat);
  bagDepot.position.set(-5.8, 0.825, -6.2);
  bagDepot.castShadow = true;
  bagDepot.receiveShadow = true;
  group.add(bagDepot);

  const bagStripe = new THREE.Mesh(
    new THREE.BoxGeometry(8.6, 0.14, 3.7),
    new THREE.MeshStandardMaterial({
      color: 0xffb547,
      emissive: 0xffb547,
      emissiveIntensity: 0.35,
    })
  );
  bagStripe.position.set(-5.8, 1.56, -6.2);
  group.add(bagStripe);

  const towerGroup = new THREE.Group();
  towerGroup.position.set(11.8, 0, -5.8);

  const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.85, 0.9, 10), concreteMat);
  towerBase.position.y = 0.45;
  towerBase.castShadow = true;
  towerGroup.add(towerBase);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 1.15, 7.6, 12), roofMat);
  shaft.position.y = 4.65;
  shaft.castShadow = true;
  towerGroup.add(shaft);

  const cab = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.12, 1.55, 8), glassMat);
  cab.position.y = 9.05;
  cab.castShadow = true;
  towerGroup.add(cab);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 1.95, 0.34, 8), roofMat);
  cap.position.y = 9.95;
  towerGroup.add(cap);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.06, 8, 24), accentMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 9.85;
  towerGroup.add(ring);

  const radarPivot = new THREE.Group();
  radarPivot.name = 'atc_radar';
  radarPivot.position.set(0, 10.75, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.85, 8), concreteMat);
  mast.position.y = -0.3;
  radarPivot.add(mast);
  const dish = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.28, 0.14), accentMat);
  dish.position.y = 0.18;
  radarPivot.add(dish);
  towerGroup.add(radarPivot);

  group.add(towerGroup);
  return group;
}

/**
 * Composite airport ground service vehicle (pushback tug / fuel tanker).
 */
export function buildServiceVehicle(kind: 'tug' | 'fuel'): THREE.Group {
  const group = new THREE.Group();
  const bodyColor = kind === 'fuel' ? 0x00d9ff : 0xffb547;
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, metalness: 0.3 });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.34,
    metalness: 0.42,
  });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0a1628, metalness: 0.85, roughness: 0.12 });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, kind === 'fuel' ? 1.85 : 1.15), chassisMat);
  chassis.position.set(0, 0.22, 0);
  group.add(chassis);

  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.36, 0.56), bodyMat);
  cab.position.set(0, 0.48, kind === 'fuel' ? 0.52 : 0.22);
  cab.castShadow = true;
  group.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.18, 0.06), glassMat);
  windshield.position.set(0, 0.52, kind === 'fuel' ? 0.8 : 0.5);
  group.add(windshield);

  if (kind === 'fuel') {
    const tank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 1.05, 12),
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        metalness: 0.72,
        roughness: 0.24,
      })
    );
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, 0.52, -0.32);
    tank.castShadow = true;
    group.add(tank);
  }

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color: bodyColor })
  );
  beacon.position.set(0, 0.72, kind === 'fuel' ? 0.52 : 0.22);
  group.add(beacon);

  const wheelGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.12, 10);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.9 });
  const zOffsets = kind === 'fuel' ? [-0.62, 0.55] : [-0.36, 0.36];
  for (const wx of [-0.38, 0.38]) {
    for (const wz of zOffsets) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.14, wz);
      group.add(wheel);
    }
  }

  return group;
}
