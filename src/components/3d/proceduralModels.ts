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
  grassTerrain: THREE.CanvasTexture;
  terminalFacade: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
}

export interface AircraftBuildOptions {
  airline?: string;
  aircraftType?: string;
  realistic?: boolean;
}

// Deterministic pseudo-random helper so satellite terrain/clouds/concrete look consistent across sessions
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
  const W = 2048;
  const H = 1024;
  const earthCanvas = document.createElement('canvas');
  earthCanvas.width = W;
  earthCanvas.height = H;
  const ectx = earthCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 1024;
  roughCanvas.height = 512;
  const rgCtx = roughCanvas.getContext('2d')!;
  rgCtx.fillStyle = '#4a4a4a';
  rgCtx.fillRect(0, 0, 1024, 512);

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
    { coords: [[69, 20], [70, 29], [66, 25], [60, 20], [56, 13], [60, 10], [64, 12]], satFill: '#2e6b4d', terrainFill: '#679462' },
    { coords: [[58.6, -5], [58, -1.8], [53, 1.5], [50.2, -5.2], [54.5, -5.5]], satFill: '#32724f', terrainFill: '#66945f' },
    { coords: [[55.2, -8], [54.5, -5.6], [51.8, -8.5], [52.2, -10.2]], satFill: '#32724f', terrainFill: '#66945f' },
    { coords: [[9.8, 80.2], [7.8, 81.8], [5.9, 80.5], [7.2, 79.8]], satFill: '#33754e', terrainFill: '#608e5a' },
    { coords: [[44, 144], [40, 141.5], [35.4, 140.4], [33.5, 130.5], [36.5, 136], [40.5, 139.8]], satFill: '#2f6d4c', terrainFill: '#6c9264' },
    { coords: [[25.2, 121.6], [22.1, 120.8], [24, 120.2]], satFill: '#32754e', terrainFill: '#689360' },
    { coords: [[18.5, 122], [13.5, 124.2], [6.5, 126], [7, 123], [14, 120.5]], satFill: '#2e6c4a', terrainFill: '#658f5e' },
    { coords: [[5.5, 95.3], [-5.8, 105.6], [-5.4, 103.5], [3.5, 96.2]], satFill: '#266946', terrainFill: '#5d8b59' },
    { coords: [[6.4, 117.2], [1.2, 118.4], [-3.4, 116.2], [-2.8, 109.8], [4.2, 112.2]], satFill: '#266946', terrainFill: '#5d8b59' },
    { coords: [[-6.1, 105.8], [-8.5, 115.6], [-8.7, 113.5], [-6.8, 106.5]], satFill: '#266946', terrainFill: '#5d8b59' },
    { coords: [[-1, 131], [-5, 141], [-9.5, 148], [-8, 138], [-3.5, 132]], satFill: '#256744', terrainFill: '#5c8957' },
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
    { coords: [[82, -28], [72, -22], [60, -44], [68, -53], [78, -68], [83, -45]], satFill: '#bfd4e6', terrainFill: '#cfdbe6', ice: true },
    { coords: [[66.5, -24], [66, -14], [63.5, -18], [64.5, -24]], satFill: '#5d8699', terrainFill: '#8aa4b5' },
    {
      coords: [
        [11, -74.5], [10.2, -62], [4, -51], [-5.5, -35.2], [-15, -39], [-23, -42.5],
        [-34.5, -53.5], [-43, -64], [-54.8, -68], [-52, -74], [-42, -73.8],
        [-18, -71], [-5, -81], [4, -77.5],
      ],
      satFill: '#2a6a44',
      terrainFill: '#5f8f5b',
    },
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

    rgCtx.save();
    tracePoly(rgCtx, lm.coords, 1024, 512);
    rgCtx.fillStyle = '#cfcfcf';
    rgCtx.fill();
    rgCtx.restore();
  }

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

  drawBiome(ectx, 23, 12, 24, 11, 'rgba(182, 148, 94, 0.72)');
  drawBiome(ectx, 23, 46, 11, 8, 'rgba(186, 152, 98, 0.75)');
  drawBiome(ectx, 27, 71, 5, 4.5, 'rgba(166, 138, 90, 0.56)');
  drawBiome(ectx, 42, 102, 16, 7, 'rgba(162, 138, 98, 0.56)');
  drawBiome(ectx, -24, 134, 14, 8, 'rgba(186, 122, 72, 0.68)');
  drawBiome(ectx, 35, -110, 10, 7, 'rgba(164, 132, 86, 0.52)');
  drawBiome(ectx, 32, 86, 12, 5.5, 'rgba(218, 230, 242, 0.65)');
  drawBiome(ectx, -22, -68, 3.2, 20, 'rgba(205, 218, 230, 0.45)');
  drawBiome(ectx, 44, -112, 5.5, 13, 'rgba(190, 205, 220, 0.42)');
  drawBiome(ectx, -4, -62, 16, 10, 'rgba(28, 108, 58, 0.58)');
  drawBiome(ectx, 0, 20, 11, 8, 'rgba(24, 98, 54, 0.54)');
  drawBiome(ectx, 18, 79, 8, 9, 'rgba(42, 126, 76, 0.48)');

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

  // 1b. TERRAIN RELIEF TEXTURE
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

  // 1c. AIRPLANE WAY TEXTURE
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

  // 1d. NIGHT LIGHTS TEXTURE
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

  // 1e. STANDARD VECTOR MAP TEXTURE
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

  // 1f. WEATHER RADAR MAP TEXTURE
  const wxCanvas = document.createElement('canvas');
  wxCanvas.width = W;
  wxCanvas.height = H;
  const wx = wxCanvas.getContext('2d')!;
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

  const wxRand = seededRand(9091);
  for (const cell of GLOBAL_WEATHER_CELLS) {
    const [cx, cy] = toPx(cell.lat, cell.lng, W, H);
    const radPx = Math.max(24, (cell.radiusKm / 20000) * W);
    const outer = wx.createRadialGradient(cx, cy, 0, cx, cy, radPx * 1.35);
    outer.addColorStop(0, cell.severity === 'SEVERE' ? 'rgba(255, 62, 118, 0.85)' : cell.severity === 'MODERATE' ? 'rgba(255, 181, 71, 0.82)' : 'rgba(56, 189, 248, 0.72)');
    outer.addColorStop(0.32, cell.severity === 'SEVERE' ? 'rgba(255, 145, 56, 0.75)' : 'rgba(250, 204, 21, 0.56)');
    outer.addColorStop(0.62, 'rgba(34, 201, 138, 0.48)');
    outer.addColorStop(1, 'rgba(34, 201, 138, 0)');
    wx.fillStyle = outer;
    wx.beginPath();
    wx.arc(cx, cy, radPx * 1.35, 0, Math.PI * 2);
    wx.fill();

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

  // ---------------------------------------------------------------------------
  // 2. REALISTIC ICAO RUNWAY ASPHALT TEXTURE (weathered dark slate + crisp white markings)
  // ---------------------------------------------------------------------------
  const rwyCanvas = document.createElement('canvas');
  rwyCanvas.width = 1024;
  rwyCanvas.height = 256;
  const rctx = rwyCanvas.getContext('2d')!;
  rctx.fillStyle = '#333942';
  rctx.fillRect(0, 0, 1024, 256);

  // Asphalt aggregate speckle + slight center crown wear
  const rwyRand = seededRand(3311);
  for (let i = 0; i < 9500; i++) {
    const gx = rwyRand() * 1024;
    const gy = rwyRand() * 256;
    const v = 38 + Math.floor(rwyRand() * 26);
    rctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    rctx.fillRect(gx, gy, 2, 2);
  }
  // Blast pad shoulder borders
  rctx.fillStyle = '#48505c';
  rctx.fillRect(0, 0, 1024, 14);
  rctx.fillRect(0, 242, 1024, 14);

  // Tire rubber touchdown skid marks at both thresholds
  const skidL = rctx.createLinearGradient(80, 0, 320, 0);
  skidL.addColorStop(0, 'rgba(18, 20, 24, 0)');
  skidL.addColorStop(0.45, 'rgba(18, 20, 24, 0.52)');
  skidL.addColorStop(1, 'rgba(18, 20, 24, 0)');
  rctx.fillStyle = skidL;
  rctx.fillRect(80, 96, 240, 64);

  const skidR = rctx.createLinearGradient(704, 0, 944, 0);
  skidR.addColorStop(0, 'rgba(18, 20, 24, 0)');
  skidR.addColorStop(0.55, 'rgba(18, 20, 24, 0.52)');
  skidR.addColorStop(1, 'rgba(18, 20, 24, 0)');
  rctx.fillStyle = skidR;
  rctx.fillRect(704, 96, 240, 64);

  // Crisp ICAO white runway edge lines
  rctx.fillStyle = 'rgba(244, 246, 249, 0.9)';
  rctx.fillRect(10, 18, 1004, 5);
  rctx.fillRect(10, 233, 1004, 5);

  // Centerline dashes
  rctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
  for (let x = 135; x < 890; x += 62) {
    rctx.fillRect(x, 124, 36, 8);
  }
  // Threshold piano keys (both ends)
  for (let y = 30; y <= 212; y += 20) {
    if (Math.abs(y - 122) < 12) continue;
    rctx.fillRect(24, y, 48, 10);
    rctx.fillRect(952, y, 48, 10);
  }
  // Touchdown zone bars
  for (const tx of [125, 178, 846, 793]) {
    rctx.fillRect(tx, 62, 34, 10);
    rctx.fillRect(tx, 76, 34, 10);
    rctx.fillRect(tx, 170, 34, 10);
    rctx.fillRect(tx, 184, 34, 10);
  }
  // Aiming point blocks
  rctx.fillRect(232, 58, 72, 22);
  rctx.fillRect(232, 176, 72, 22);
  rctx.fillRect(720, 58, 72, 22);
  rctx.fillRect(720, 176, 72, 22);

  const runway = new THREE.CanvasTexture(rwyCanvas);
  runway.colorSpace = THREE.SRGBColorSpace;
  runway.anisotropy = maxAnisotropy;

  // ---------------------------------------------------------------------------
  // 3. REALISTIC BRUSHED CONCRETE APRON SLABS (Light architectural concrete + seams)
  // ---------------------------------------------------------------------------
  const apronCanvas = document.createElement('canvas');
  apronCanvas.width = 512;
  apronCanvas.height = 512;
  const actx = apronCanvas.getContext('2d')!;
  actx.fillStyle = '#a4abb4';
  actx.fillRect(0, 0, 512, 512);

  const apRand = seededRand(6142);
  // Subtle slab-to-slab tonal variation (like poured Portland cement panels)
  for (let gx = 0; gx < 512; gx += 64) {
    for (let gy = 0; gy < 512; gy += 64) {
      const shade = 152 + Math.floor((apRand() - 0.5) * 14);
      actx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 9})`;
      actx.fillRect(gx + 1, gy + 1, 62, 62);
    }
  }
  // Fine brushed concrete grain + minor weathered oil/tire patina
  for (let i = 0; i < 4200; i++) {
    const px = apRand() * 512;
    const py = apRand() * 512;
    actx.fillStyle = apRand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(55,65,75,0.07)';
    actx.fillRect(px, py, 2, 2);
  }
  // Tar-filled concrete expansion joints
  actx.strokeStyle = 'rgba(72, 80, 90, 0.52)';
  actx.lineWidth = 1.6;
  for (let p = 0; p <= 512; p += 64) {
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
  apron.repeat.set(7, 5);
  apron.colorSpace = THREE.SRGBColorSpace;
  apron.anisotropy = maxAnisotropy;

  // ---------------------------------------------------------------------------
  // 4. AIRFIELD MOWED GRASS INFIELD TEXTURE
  // ---------------------------------------------------------------------------
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 512;
  grassCanvas.height = 512;
  const gctx = grassCanvas.getContext('2d')!;
  gctx.fillStyle = '#4f6e3f';
  gctx.fillRect(0, 0, 512, 512);

  // Broad subtle lawnmower swath stripes
  for (let y = 0; y < 512; y += 32) {
    gctx.fillStyle = (y / 32) % 2 === 0 ? 'rgba(116, 152, 88, 0.14)' : 'rgba(58, 86, 44, 0.14)';
    gctx.fillRect(0, y, 512, 32);
  }
  const grRand = seededRand(7431);
  for (let i = 0; i < 6500; i++) {
    const px = grRand() * 512;
    const py = grRand() * 512;
    const roll = grRand();
    gctx.fillStyle =
      roll > 0.68
        ? 'rgba(130, 154, 92, 0.28)'
        : roll > 0.3
        ? 'rgba(66, 98, 48, 0.3)'
        : 'rgba(116, 108, 72, 0.22)';
    gctx.fillRect(px, py, 3, 2);
  }

  const grassTerrain = new THREE.CanvasTexture(grassCanvas);
  grassTerrain.wrapS = THREE.RepeatWrapping;
  grassTerrain.wrapT = THREE.RepeatWrapping;
  grassTerrain.repeat.set(16, 16);
  grassTerrain.colorSpace = THREE.SRGBColorSpace;
  grassTerrain.anisotropy = maxAnisotropy;

  // ---------------------------------------------------------------------------
  // 5. ARCHITECTURAL CURTAIN WALL GLAZING FACADE TEXTURE
  // ---------------------------------------------------------------------------
  const facCanvas = document.createElement('canvas');
  facCanvas.width = 512;
  facCanvas.height = 256;
  const fctx = facCanvas.getContext('2d')!;

  // Reflective blue-slate low-iron curtain glass with warm interior concourse depth
  const glassGrad = fctx.createLinearGradient(0, 0, 0, 256);
  glassGrad.addColorStop(0, '#5a88ad');
  glassGrad.addColorStop(0.45, '#3b688c');
  glassGrad.addColorStop(0.75, '#4b738f');
  glassGrad.addColorStop(1, '#314c63');
  fctx.fillStyle = glassGrad;
  fctx.fillRect(0, 0, 512, 256);

  // Subtle warm concourse interior light bands visible behind lower & mid departure levels
  const warmGlow = fctx.createLinearGradient(0, 96, 0, 240);
  warmGlow.addColorStop(0, 'rgba(255, 214, 153, 0.08)');
  warmGlow.addColorStop(0.55, 'rgba(255, 206, 138, 0.34)');
  warmGlow.addColorStop(1, 'rgba(255, 190, 110, 0.14)');
  fctx.fillStyle = warmGlow;
  fctx.fillRect(0, 96, 512, 144);

  // Horizontal aluminum floor slab spandrel beams
  fctx.fillStyle = '#c5ced8';
  fctx.fillRect(0, 0, 512, 12);
  fctx.fillRect(0, 112, 512, 16);
  fctx.fillRect(0, 242, 512, 14);

  // Vertical curtain-wall anodized mullions
  fctx.fillStyle = '#aeb9c6';
  for (let x = 0; x <= 512; x += 32) {
    fctx.fillRect(x, 0, 3, 256);
  }
  // Subtle diagonal sky reflection highlight
  const skySheen = fctx.createLinearGradient(0, 0, 512, 256);
  skySheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  skySheen.addColorStop(0.4, 'rgba(255,255,255,0.02)');
  skySheen.addColorStop(0.65, 'rgba(255,255,255,0.12)');
  skySheen.addColorStop(1, 'rgba(255,255,255,0)');
  fctx.fillStyle = skySheen;
  fctx.fillRect(0, 0, 512, 256);

  const terminalFacade = new THREE.CanvasTexture(facCanvas);
  terminalFacade.wrapS = THREE.RepeatWrapping;
  terminalFacade.wrapT = THREE.ClampToEdgeWrapping;
  terminalFacade.repeat.set(5, 1);
  terminalFacade.colorSpace = THREE.SRGBColorSpace;
  terminalFacade.anisotropy = maxAnisotropy;

  // 6. Radial contact shadow
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const sctx = shCanvas.getContext('2d')!;
  const sg = sctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  sg.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  sg.addColorStop(0.55, 'rgba(0, 0, 0, 0.2)');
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
    grassTerrain,
    terminalFacade,
    contactShadow,
  };
}

/**
 * Airline livery color resolution for realistic civil airframes.
 */
function resolveAirlineLivery(airline = '', fallbackHex = 0x1e40af): {
  tailColor: number;
  trimColor: number;
  bellyColor: number;
} {
  const name = airline.toLowerCase();
  if (name.includes('indigo')) {
    return { tailColor: 0x1b3b8c, trimColor: 0x2f5cc4, bellyColor: 0xf4f7fb };
  }
  if (name.includes('air india express')) {
    return { tailColor: 0xe65c1c, trimColor: 0x8b1c3a, bellyColor: 0xfaf7f2 };
  }
  if (name.includes('air india')) {
    return { tailColor: 0xb91c24, trimColor: 0xd49b35, bellyColor: 0xfcfbf8 };
  }
  if (name.includes('akasa')) {
    return { tailColor: 0xf26522, trimColor: 0x5c2d91, bellyColor: 0xf8fafc };
  }
  if (name.includes('spicejet')) {
    return { tailColor: 0xd6232a, trimColor: 0xf59e0b, bellyColor: 0xf8fafc };
  }
  if (name.includes('vistara')) {
    return { tailColor: 0x5b2149, trimColor: 0xc9a354, bellyColor: 0xf8f6f2 };
  }
  if (name.includes('emirates')) {
    return { tailColor: 0xc81e24, trimColor: 0xc99c38, bellyColor: 0xffffff };
  }
  if (name.includes('qatar')) {
    return { tailColor: 0x5c1130, trimColor: 0x9ca3af, bellyColor: 0xf4f4f6 };
  }
  if (name.includes('lufthansa')) {
    return { tailColor: 0x0f254f, trimColor: 0xeab308, bellyColor: 0xf8fafc };
  }
  if (name.includes('singapore')) {
    return { tailColor: 0x183059, trimColor: 0xd99b26, bellyColor: 0xf9fafb };
  }
  if (name.includes('british')) {
    return { tailColor: 0x172b5e, trimColor: 0xc81e24, bellyColor: 0xf8fafc };
  }
  if (name.includes('etihad')) {
    return { tailColor: 0x9a7b4f, trimColor: 0x3b2f23, bellyColor: 0xfaf7f0 };
  }
  return { tailColor: fallbackHex, trimColor: 0x475569, bellyColor: 0xf4f7fa };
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

  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.72), goldFoilMat);
  group.add(bus);

  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.8, 8), chassisMat);
  boom.rotation.z = Math.PI / 2;
  group.add(boom);

  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.04, 0.68), solarMat);
    panel.position.set(side * 1.28, 0, 0);
    group.add(panel);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.055, 0.72), chassisMat);
    frame.position.set(side * 1.28, -0.025, 0);
    frame.scale.set(1, 0.45, 1);
    group.add(frame);
  }

  const opticBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.36, 12), chassisMat);
  opticBarrel.rotation.x = Math.PI / 2;
  opticBarrel.position.set(0, 0, 0.48);
  group.add(opticBarrel);

  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.06, 12), lensMat);
  lens.rotation.x = Math.PI / 2;
  lens.position.set(0, 0, 0.66);
  group.add(lens);

  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), chassisMat);
  dish.position.set(0, 0.48, 0.12);
  dish.rotation.x = Math.PI * 0.85;
  group.add(dish);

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
 * Composite civil airliner model (bottom-center pivot flush at Y=0).
 * Supports both OrbitalHeroScene telemetry accent mode and realistic Digital Twin airline liveries.
 */
export function buildAircraftModel(
  accentHex: number,
  scale = 1,
  grounded = true,
  options?: AircraftBuildOptions
): THREE.Group {
  const group = new THREE.Group();
  const realistic = Boolean(options?.realistic);
  const livery = resolveAirlineLivery(options?.airline, accentHex);

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: realistic ? livery.bellyColor : 0xe8eff8,
    metalness: 0.18,
    roughness: 0.24,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
  });

  const liveryTailMat = new THREE.MeshPhysicalMaterial({
    color: realistic ? livery.tailColor : accentHex,
    metalness: realistic ? 0.25 : 0.45,
    roughness: 0.28,
    clearcoat: 0.55,
    emissive: realistic ? 0x000000 : accentHex,
    emissiveIntensity: realistic ? 0 : 0.32,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: realistic ? livery.trimColor : accentHex,
    metalness: 0.38,
    roughness: 0.32,
  });

  const wingMat = new THREE.MeshStandardMaterial({
    color: realistic ? 0xd9dee5 : 0xe8eff8,
    metalness: 0.32,
    roughness: 0.34,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    color: realistic ? 0x9aa4b2 : 0x334155,
    metalness: 0.85,
    roughness: 0.25,
  });

  const fanMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    metalness: 0.72,
    roughness: 0.35,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x112031,
    metalness: 0.88,
    roughness: 0.12,
    emissive: realistic ? 0x000000 : 0x00d9ff,
    emissiveIntensity: realistic ? 0 : 0.18,
  });

  const bodyY = grounded ? 0.46 : 0;

  // Main cylindrical fuselage
  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.165, 2.3, 18), bodyMat);
  fuselage.rotation.x = Math.PI / 2;
  fuselage.position.set(0, bodyY, 0);
  fuselage.castShadow = true;
  group.add(fuselage);

  // Realistic cabin cheatline & dark passenger windows strip on both sides
  if (realistic) {
    const windowStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.372, 0.042, 1.78),
      new THREE.MeshStandardMaterial({ color: 0x1d2939, roughness: 0.22, metalness: 0.45 })
    );
    windowStrip.position.set(0, bodyY + 0.045, 0.05);
    group.add(windowStrip);

    const cheatline = new THREE.Mesh(new THREE.BoxGeometry(0.376, 0.025, 1.92), trimMat);
    cheatline.position.set(0, bodyY + 0.004, 0.02);
    group.add(cheatline);
  }

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.185, 0.54, 18), bodyMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, bodyY - 0.01, 1.41);
  nose.castShadow = true;
  group.add(nose);

  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.075, 0.19), glassMat);
  cockpit.position.set(0, bodyY + 0.11, 1.2);
  cockpit.rotation.x = 0.25;
  group.add(cockpit);

  const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.165, 0.62, 18), bodyMat);
  tailCone.rotation.x = -Math.PI / 2;
  tailCone.position.set(0, bodyY + 0.02, -1.44);
  tailCone.castShadow = true;
  group.add(tailCone);

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.35);
  wingShape.lineTo(1.58, -0.45);
  wingShape.lineTo(1.58, -0.68);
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

  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  rightWing.position.set(0.08, bodyY - 0.06, 0.12);
  rightWing.castShadow = true;
  group.add(rightWing);

  const leftWing = rightWing.clone();
  leftWing.scale.x = -1;
  leftWing.position.x = -0.08;
  group.add(leftWing);

  // Sharklets / Winglets
  const wingletGeo = new THREE.BoxGeometry(0.03, 0.24, 0.18);
  const wR = new THREE.Mesh(wingletGeo, liveryTailMat);
  wR.position.set(1.65, bodyY + 0.07, -0.45);
  wR.rotation.z = -0.18;
  group.add(wR);
  const wL = wR.clone();
  wL.position.x = -1.65;
  wL.rotation.z = 0.18;
  group.add(wL);

  // High-bypass turbofan engine pods with metallic cowling lip & dark fan core
  for (const side of [-1, 1]) {
    const nacelleMat = realistic ? liveryTailMat : metalMat;
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.095, 0.5, 14), nacelleMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(side * 0.62, bodyY - 0.18, 0.18);
    nacelle.castShadow = true;
    group.add(nacelle);

    const intakeLip = new THREE.Mesh(
      new THREE.TorusGeometry(0.098, 0.015, 8, 16),
      realistic ? metalMat : liveryTailMat
    );
    intakeLip.position.set(side * 0.62, bodyY - 0.18, 0.43);
    group.add(intakeLip);

    const fanDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.04, 12), fanMat);
    fanDisk.rotation.x = Math.PI / 2;
    fanDisk.position.set(side * 0.62, bodyY - 0.18, 0.4);
    group.add(fanDisk);

    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.12, 0.34), wingMat);
    pylon.position.set(side * 0.62, bodyY - 0.09, 0.14);
    group.add(pylon);
  }

  // Swept vertical stabilizer with airline livery
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.44, 0);
  finShape.lineTo(0.7, 0.68);
  finShape.lineTo(0.45, 0.68);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelSize: 0.01,
    bevelThickness: 0.01,
    bevelSegments: 2,
  });
  finGeo.rotateY(-Math.PI / 2);
  const fin = new THREE.Mesh(finGeo, liveryTailMat);
  fin.position.set(0.021, bodyY + 0.11, -1.06);
  fin.castShadow = true;
  group.add(fin);

  const hStab = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.03, 0.28), wingMat);
  hStab.position.set(0, bodyY + 0.09, -1.34);
  hStab.castShadow = true;
  group.add(hStab);

  if (grounded) {
    const gearCoords: Array<[number, number]> = [
      [0, 0.94],
      [-0.45, -0.05],
      [0.45, -0.05],
    ];
    for (const [gx, gz] of gearCoords) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 8), metalMat);
      strut.position.set(gx, 0.22, gz);
      group.add(strut);
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.068, 0.064, 10),
        new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.88 })
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(gx, 0.068, gz);
      group.add(wheel);
    }
  }

  group.scale.setScalar(scale);
  return group;
}

/**
 * Articulated 5-part glass & brushed-steel Passenger Boarding Bridge (Jetbridge).
 */
export function buildJetbridge(length = 3.2): THREE.Group {
  const group = new THREE.Group();

  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xe3e7ec,
    metalness: 0.35,
    roughness: 0.38,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    metalness: 0.72,
    roughness: 0.32,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x5c8ab0,
    metalness: 0.15,
    roughness: 0.12,
    transparent: true,
    opacity: 0.65,
    clearcoat: 0.8,
  });
  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1f242c,
    roughness: 0.9,
  });

  // 1. Terminal rotunda column
  const rotunda = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 1.38, 14), shellMat);
  rotunda.position.set(0, 0.69, -length * 0.5);
  rotunda.castShadow = true;
  group.add(rotunda);

  // 2. Main glazed boarding tunnel
  const tunnelCore = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, length * 0.58), glassMat);
  tunnelCore.position.set(0, 1.05, -length * 0.18);
  tunnelCore.castShadow = true;
  group.add(tunnelCore);

  const tunnelRoof = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.07, length * 0.6), shellMat);
  tunnelRoof.position.set(0, 1.28, -length * 0.18);
  group.add(tunnelRoof);

  const tunnelFloor = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.07, length * 0.6), frameMat);
  tunnelFloor.position.set(0, 0.82, -length * 0.18);
  group.add(tunnelFloor);

  // 3. Telescopic extension section
  const extSection = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.38, length * 0.4), shellMat);
  extSection.position.set(0, 0.98, length * 0.24);
  extSection.castShadow = true;
  group.add(extSection);

  // 4. Support bogie column & dual wheels resting on concrete apron
  const driveColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.82, 8), frameMat);
  driveColumn.position.set(0, 0.48, length * 0.26);
  driveColumn.castShadow = true;
  group.add(driveColumn);

  const axle = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.12), frameMat);
  axle.position.set(0, 0.12, length * 0.26);
  group.add(axle);

  for (const wx of [-0.25, 0.25]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), rubberMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.11, length * 0.26);
    group.add(wheel);
  }

  // 5. Flexible bellows docking head at aircraft door
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.44, 0.22), rubberMat);
  canopy.position.set(0, 0.98, length * 0.46);
  group.add(canopy);

  return group;
}

/**
 * Painted ICAO apron aircraft stand bay (concrete pad + yellow lead-in + stop bars + red clearance).
 */
export function buildApronStandMarking(gateCode: string, statusHex: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 256);

  // Subtle concrete wear pad inside safety box
  ctx.fillStyle = 'rgba(130, 138, 148, 0.18)';
  ctx.fillRect(22, 22, 212, 212);

  // Red ICAO wingtip equipment clearance boundary (dashed safety perimeter)
  ctx.strokeStyle = 'rgba(208, 56, 56, 0.85)';
  ctx.lineWidth = 4;
  ctx.setLineDash([14, 8]);
  ctx.strokeRect(20, 24, 216, 208);
  ctx.setLineDash([]);

  // Crisp aviation yellow nosewheel lead-in centerline
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 250);
  ctx.lineTo(128, 46);
  ctx.stroke();

  // Aircraft nosewheel stop-bar T-ticks (A320 / B737 / B777)
  ctx.lineWidth = 5;
  for (const [y, label] of [
    [62, '320'],
    [82, '737'],
  ] as Array<[number, string]>) {
    ctx.beginPath();
    ctx.moveTo(98, y);
    ctx.lineTo(158, y);
    ctx.stroke();

    ctx.fillStyle = '#eab308';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(label, 164, y + 4);
  }

  // Painted concrete stand gate stencil box
  ctx.fillStyle = '#eab308';
  ctx.fillRect(30, 32, 62, 28);
  ctx.fillStyle = '#18202c';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(gateCode.slice(0, 5), 61, 46);

  // Subtle status indicator dot at lead-in marshalling post
  const statusCss = `#${statusHex.toString(16).padStart(6, '0')}`;
  ctx.fillStyle = statusCss;
  ctx.beginPath();
  ctx.arc(210, 44, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 2;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 4.6),
    new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      roughness: 0.85,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

export interface AirportArchitectureMeta {
  terminalsCount?: number;
  runwaysCount?: number;
  country?: string;
}

/**
 * Hub-specific real-world airport terminal + forecourt + VFR ATC tower + airside support facilities.
 */
export function buildAirportTerminal(
  airportCode: string,
  facadeTexture?: THREE.CanvasTexture,
  meta?: AirportArchitectureMeta
): THREE.Group {
  const group = new THREE.Group();
  const terminalsCount = meta?.terminalsCount ?? 1;
  const country = (meta?.country || '').toLowerCase();
  const isGulfHub =
    ['DXB', 'DOH', 'AUH', 'RUH', 'JED', 'MCT', 'KWI', 'BAH', 'SHJ'].includes(airportCode) ||
    country.includes('arab') ||
    country.includes('qatar') ||
    country.includes('saudi');
  const isGardenPavilion =
    ['BLR', 'SIN', 'COK', 'GOX', 'GOI', 'HKT', 'TRV', 'IXZ', 'KUL', 'BKK'].includes(airportCode);
  const isRegionalSingle =
    airportCode === 'VTZ' ||
    (airportCode !== 'HYD' &&
      airportCode !== 'BOM' &&
      terminalsCount === 1 &&
      (meta?.runwaysCount ?? 1) === 1 &&
      !isGulfHub &&
      !isGardenPavilion);

  // Authentic civil architectural palette
  const limestoneMat = new THREE.MeshStandardMaterial({
    color: isGulfHub ? 0xe6dac5 : 0xd8d0c3,
    roughness: 0.84,
    metalness: 0.05,
  });
  const concretePlinthMat = new THREE.MeshStandardMaterial({
    color: 0xb6bec7,
    roughness: 0.78,
    metalness: 0.08,
  });
  const titaniumRoofMat = new THREE.MeshPhysicalMaterial({
    color: airportCode === 'BOM' || isGulfHub ? 0xdfd0ba : 0xe4e8ee,
    metalness: 0.56,
    roughness: 0.28,
    clearcoat: 0.35,
    clearcoatRoughness: 0.24,
  });
  const soffitWarmMat = new THREE.MeshStandardMaterial({
    color: airportCode === 'BOM' ? 0xb5895a : isGardenPavilion ? 0x9f6b43 : 0x9b724b,
    metalness: 0.28,
    roughness: 0.52,
  });
  const structuralSteelMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    metalness: 0.76,
    roughness: 0.32,
  });
  const bronzeAccentMat = new THREE.MeshStandardMaterial({
    color:
      airportCode === 'BOM' || isGulfHub
        ? 0xc49852
        : airportCode === 'VTZ'
        ? 0x3b82a6
        : isGardenPavilion
        ? 0x4f7d4b
        : 0x64748b,
    metalness: 0.65,
    roughness: 0.28,
  });
  const curtainWallMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ec4de,
    map: facadeTexture ?? null,
    metalness: 0.32,
    roughness: 0.14,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.2,
  });
  const asphaltRoadMat = new THREE.MeshStandardMaterial({
    color: 0x3b414a,
    roughness: 0.88,
    metalness: 0.04,
  });
  const skylightMat = new THREE.MeshPhysicalMaterial({
    color: 0x89bad9,
    metalness: 0.18,
    roughness: 0.1,
    transparent: true,
    opacity: 0.78,
    clearcoat: 0.9,
  });

  // 1. Grounded Terminal Podium & Landside Departure Forecourt Curb
  const concourseW = isRegionalSingle ? 16.5 : airportCode === 'BOM' || terminalsCount >= 3 ? 23 : 21;
  const podium = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 4.5, 0.38, 9.4), concretePlinthMat);
  podium.position.set(0, 0.19, -0.4);
  podium.receiveShadow = true;
  group.add(podium);

  // Landside arrival/departure kerbside roadway
  const kerbRoad = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 10, 0.08, 3.4), asphaltRoadMat);
  kerbRoad.position.set(0, 0.04, -6.5);
  kerbRoad.receiveShadow = true;
  group.add(kerbRoad);

  // White crosswalk stripes on departure lane
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 });
  for (let cx = -concourseW * 0.35; cx <= concourseW * 0.35; cx += 4.5) {
    for (let s = -0.6; s <= 0.6; s += 0.3) {
      const zebra = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 2.2), stripeMat);
      zebra.position.set(cx + s, 0.09, -6.5);
      group.add(zebra);
    }
  }

  // Warm sandstone lower concourse podium walls
  const lowerHall = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 0.4, 0.85, 5.8), limestoneMat);
  lowerHall.position.set(0, 0.8, 0);
  lowerHall.castShadow = true;
  lowerHall.receiveShadow = true;
  group.add(lowerHall);

  // Glazed panoramic curtain-wall departure level
  const glassConcourse = new THREE.Mesh(new THREE.BoxGeometry(concourseW, 1.95, 5.4), curtainWallMat);
  glassConcourse.position.set(0, 1.9, 0);
  glassConcourse.castShadow = true;
  glassConcourse.receiveShadow = true;
  group.add(glassConcourse);

  // 2. Hub-Specific Signature Roof & Structural Architecture
  if (airportCode === 'HYD') {
    // HYD Shamshabad: Sweeping undulating wave titanium canopy + structural V-columns
    const waveShape = new THREE.Shape();
    const halfW = (concourseW + 3.2) / 2;
    waveShape.moveTo(-halfW, 0);
    const steps = 36;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = -halfW + t * halfW * 2;
      const y = 0.42 + Math.sin(t * Math.PI * 3) * 0.32 + Math.cos(t * Math.PI * 2) * 0.14;
      waveShape.lineTo(x, y);
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const x = -halfW + t * halfW * 2;
      const y = 0.12 + Math.sin(t * Math.PI * 3) * 0.32 + Math.cos(t * Math.PI * 2) * 0.14;
      waveShape.lineTo(x, y);
    }
    waveShape.closePath();

    const waveGeo = new THREE.ExtrudeGeometry(waveShape, {
      depth: 8.6,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    waveGeo.translate(0, 0, -4.3);
    const waveRoof = new THREE.Mesh(waveGeo, titaniumRoofMat);
    waveRoof.position.set(0, 2.75, -0.35);
    waveRoof.castShadow = true;
    waveRoof.receiveShadow = true;
    group.add(waveRoof);

    // Warm timber acoustic baffle underside liner
    const soffit = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 1.8, 0.08, 7.6), soffitWarmMat);
    soffit.position.set(0, 2.82, -0.35);
    group.add(soffit);

    // Iconic Shamshabad tapered steel V-columns supporting landside & airside overhangs
    for (let i = 0; i < 6; i++) {
      const x = -concourseW * 0.46 + (i / 5) * (concourseW * 0.92);
      for (const zOff of [-3.6, 3.05]) {
        for (const tilt of [-0.26, 0.26]) {
          const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 2.95, 8), structuralSteelMat);
          strut.position.set(x + tilt * 1.15, 1.5, zOff);
          strut.rotation.z = -tilt;
          strut.castShadow = true;
          group.add(strut);
        }
      }
    }
  } else if (airportCode === 'BOM') {
    // BOM Mumbai T2: Multi-bay cantilevered coffered canopy with champagne soffits & flared funnel mega-columns
    const roofPlate = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 3.6, 0.34, 8.8), titaniumRoofMat);
    roofPlate.position.set(0, 3.35, -0.55);
    roofPlate.castShadow = true;
    roofPlate.receiveShadow = true;
    group.add(roofPlate);

    // Champagne bronze coffered underside + skylight oculus grid
    const cofferedSoffit = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 3.2, 0.1, 8.4), soffitWarmMat);
    cofferedSoffit.position.set(0, 3.14, -0.55);
    group.add(cofferedSoffit);

    for (let ix = -3; ix <= 3; ix++) {
      for (let iz = -1; iz <= 1; iz++) {
        const oculus = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.45, 0.42, 6), skylightMat);
        oculus.position.set(ix * 2.9, 3.45, iz * 2.4 - 0.55);
        group.add(oculus);
      }
    }

    // Flared mushroom/funnel mega-columns along landside & concourse perimeter
    for (let i = -3; i <= 3; i++) {
      const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.18, 2.95, 8), titaniumRoofMat);
      funnel.position.set(i * 3.1, 1.75, -3.95);
      funnel.castShadow = true;
      group.add(funnel);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.85, 0.12, 8), bronzeAccentMat);
      collar.position.set(i * 3.1, 3.16, -3.95);
      group.add(collar);
    }
  } else if (isRegionalSingle) {
    // Regional / Coastal Single-Runway Hub: Aerodynamic gull-wing curved canopy
    const wingCurve = new THREE.Shape();
    const hw = (concourseW + 3) / 2;
    wingCurve.moveTo(-hw, 0.05);
    wingCurve.quadraticCurveTo(-hw * 0.45, 0.95, 0, 0.45);
    wingCurve.quadraticCurveTo(hw * 0.45, 0.95, hw, 0.05);
    wingCurve.lineTo(hw, -0.15);
    wingCurve.quadraticCurveTo(hw * 0.45, 0.68, 0, 0.22);
    wingCurve.quadraticCurveTo(-hw * 0.45, 0.68, -hw, -0.15);
    wingCurve.closePath();

    const wingGeo = new THREE.ExtrudeGeometry(wingCurve, {
      depth: 7.4,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    wingGeo.translate(0, 0, -3.7);
    const roof = new THREE.Mesh(wingGeo, titaniumRoofMat);
    roof.position.set(0, 2.75, -0.2);
    roof.castShadow = true;
    group.add(roof);

    for (let i = -2; i <= 2; i++) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.9, 10), limestoneMat);
      col.position.set(i * 3.6, 1.5, -3.35);
      col.castShadow = true;
      group.add(col);
    }
  } else if (isGulfHub) {
    // Gulf Mega-Hub (DXB/DOH/AUH): Parabolic arched pearl-gold terminal shell
    const archCurve = new THREE.Shape();
    const hw = (concourseW + 3.4) / 2;
    archCurve.moveTo(-hw, 0);
    archCurve.quadraticCurveTo(0, 1.55, hw, 0);
    archCurve.lineTo(hw, -0.22);
    archCurve.quadraticCurveTo(0, 1.24, -hw, -0.22);
    archCurve.closePath();

    const archGeo = new THREE.ExtrudeGeometry(archCurve, {
      depth: 8.6,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.06,
      bevelSegments: 2,
    });
    archGeo.translate(0, 0, -4.3);
    const archRoof = new THREE.Mesh(archGeo, titaniumRoofMat);
    archRoof.position.set(0, 2.78, -0.3);
    archRoof.castShadow = true;
    group.add(archRoof);

    const centralSkylight = new THREE.Mesh(new THREE.BoxGeometry(concourseW * 0.65, 0.25, 1.8), skylightMat);
    centralSkylight.position.set(0, 3.62, -0.3);
    group.add(centralSkylight);
  } else if (isGardenPavilion) {
    // Garden / Timber Pavilion Hub (BLR T2 / SIN / COK): Layered floating timber-soffit roof + terrace planters
    const roof = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 3.2, 0.3, 8.2), titaniumRoofMat);
    roof.position.set(0, 3.12, -0.25);
    roof.castShadow = true;
    group.add(roof);

    const timberLiner = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 2.8, 0.1, 7.8), soffitWarmMat);
    timberLiner.position.set(0, 2.93, -0.25);
    group.add(timberLiner);

    const planterMat = new THREE.MeshStandardMaterial({ color: 0x3f6e38, roughness: 0.9 });
    for (const pz of [-3.5, 3.0]) {
      const greenStrip = new THREE.Mesh(new THREE.BoxGeometry(concourseW * 0.86, 0.22, 0.65), planterMat);
      greenStrip.position.set(0, 0.45, pz);
      group.add(greenStrip);
    }
  } else {
    // International Vaulted Diagrid Terminal (DEL / LHR / FRA / JFK / etc.)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 2.8, 0.36, 7.6), titaniumRoofMat);
    roof.position.set(0, 3.05, -0.2);
    roof.castShadow = true;
    group.add(roof);

    const skylightRidge = new THREE.Mesh(new THREE.BoxGeometry(concourseW * 0.72, 0.48, 2.1), skylightMat);
    skylightRidge.position.set(0, 3.35, -0.1);
    group.add(skylightRidge);

    for (let i = 0; i < 7; i++) {
      const x = -concourseW * 0.45 + (i / 6) * (concourseW * 0.9);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 7.9), structuralSteelMat);
      rib.position.set(x, 3.24, -0.2);
      group.add(rib);
    }
  }

  // Architectural brushed fascia cornice trim
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(concourseW + 2.8, 0.11, 6.2), bronzeAccentMat);
  fascia.position.set(0, 2.82, 0);
  group.add(fascia);

  // 3. Concourse Piers (Splayed X-Piers for BOM, Linear Skylight Piers for other hubs)
  if (airportCode === 'BOM') {
    for (const sx of [-1, 1]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.05, 8.2), curtainWallMat);
      pier.position.set(sx * 9.8, 1.4, 4.4);
      pier.rotation.y = sx * 0.42;
      pier.castShadow = true;
      group.add(pier);

      const pRoof = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.3, 8.6), titaniumRoofMat);
      pRoof.position.set(sx * 9.8, 2.55, 4.4);
      pRoof.rotation.y = sx * 0.42;
      pRoof.castShadow = true;
      group.add(pRoof);

      const pSky = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 7.4), skylightMat);
      pSky.position.set(sx * 9.8, 2.74, 4.4);
      pSky.rotation.y = sx * 0.42;
      group.add(pSky);
    }
  } else {
    const pierSpan = airportCode === 'HYD' ? 8.2 : 6.0;
    for (const sx of [-1, 1]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.9, pierSpan), curtainWallMat);
      pier.position.set(sx * (concourseW * 0.42), 1.32, pierSpan * 0.5 + 1.8);
      pier.castShadow = true;
      group.add(pier);

      const pRoof = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.28, pierSpan + 0.5), titaniumRoofMat);
      pRoof.position.set(sx * (concourseW * 0.42), 2.38, pierSpan * 0.5 + 1.8);
      pRoof.castShadow = true;
      group.add(pRoof);

      const pSky = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, pierSpan - 0.8), skylightMat);
      pSky.position.set(sx * (concourseW * 0.42), 2.56, pierSpan * 0.5 + 1.8);
      group.add(pSky);
    }
  }

  // 4. Cargo & Baggage Sorting Hangar (corrugated silver-grey siding + roll-up bays)
  const bagDepot = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.85, 3.8), concretePlinthMat);
  bagDepot.position.set(-6.2, 0.925, -9.6);
  bagDepot.castShadow = true;
  bagDepot.receiveShadow = true;
  group.add(bagDepot);

  const bagRoof = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.22, 4.2), titaniumRoofMat);
  bagRoof.position.set(-6.2, 1.94, -9.6);
  bagRoof.castShadow = true;
  group.add(bagRoof);

  for (let d = -2.8; d <= 2.8; d += 1.85) {
    const bayDoor = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 1.15, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.55, roughness: 0.45 })
    );
    bayDoor.position.set(-6.2 + d, 0.62, -7.68);
    group.add(bayDoor);
  }

  // 5. Realistic VFR Air Traffic Control (ATC) Tower with Canted Cab & Catwalk
  const towerGroup = new THREE.Group();
  towerGroup.position.set(13.2, 0, -8.2);

  const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.0, 1.1, 12), limestoneMat);
  towerBase.position.y = 0.55;
  towerBase.castShadow = true;
  group.add(towerGroup);
  towerGroup.add(towerBase);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 1.24, 7.9, 12), concretePlinthMat);
  shaft.position.y = 5.0;
  shaft.castShadow = true;
  towerGroup.add(shaft);

  // Mid-shaft structural ring
  const collarRing = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.02, 0.28, 12), structuralSteelMat);
  collarRing.position.y = 6.2;
  towerGroup.add(collarRing);

  // Observation catwalk gallery under cab
  const catwalk = new THREE.Mesh(new THREE.CylinderGeometry(2.25, 2.05, 0.24, 10), structuralSteelMat);
  catwalk.position.y = 8.95;
  towerGroup.add(catwalk);

  // Canted green-tinted VFR glare-free ATC cab (wider at top than bottom)
  const cabGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x4e8a7f,
    metalness: 0.35,
    roughness: 0.1,
    clearcoat: 0.9,
    emissive: 0xffd28a,
    emissiveIntensity: 0.15,
  });
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(2.02, 1.48, 1.45, 10), cabGlassMat);
  cab.position.y = 9.78;
  cab.castShadow = true;
  towerGroup.add(cab);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.22, 2.08, 0.38, 10), titaniumRoofMat);
  cap.position.y = 10.65;
  towerGroup.add(cap);

  // FAA/ICAO red aviation obstruction warning beacons
  const obsMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  for (const angle of [0, Math.PI]) {
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), obsMat);
    beacon.position.set(Math.cos(angle) * 1.9, 10.92, Math.sin(angle) * 1.9);
    towerGroup.add(beacon);
  }

  // Rotating Primary Surveillance Radar Sail
  const radarPivot = new THREE.Group();
  radarPivot.name = 'atc_radar';
  radarPivot.position.set(0, 11.45, 0);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.9, 8), structuralSteelMat);
  mast.position.y = -0.35;
  radarPivot.add(mast);
  const dish = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.32, 0.16),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35, metalness: 0.35 })
  );
  dish.position.y = 0.2;
  radarPivot.add(dish);
  const dishTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1.94, 0.08, 0.18),
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4 })
  );
  dishTrim.position.y = 0.2;
  radarPivot.add(dishTrim);
  towerGroup.add(radarPivot);

  return group;
}

/**
 * Airside support architecture: ARFF Fire & Rescue Station + Aviation Jet-A1 Fuel Farm.
 */
export function buildAirsideSupportComplex(): THREE.Group {
  const group = new THREE.Group();

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e6eb, roughness: 0.72 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.48, metalness: 0.35 });
  const redBandMat = new THREE.MeshStandardMaterial({ color: 0xc81e24, roughness: 0.42 });
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.42, roughness: 0.3 });
  const yellowTrimMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45 });

  // 1. ARFF Airport Fire & Rescue Station (Left Airfield Perimeter)
  const fireHouse = new THREE.Group();
  fireHouse.position.set(-28, 0, -11);

  const stationBody = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.85, 4.2), wallMat);
  stationBody.position.y = 0.925;
  stationBody.castShadow = true;
  stationBody.receiveShadow = true;
  fireHouse.add(stationBody);

  const stationBand = new THREE.Mesh(new THREE.BoxGeometry(6.88, 0.26, 4.28), redBandMat);
  stationBand.position.y = 1.65;
  fireHouse.add(stationBand);

  const stationRoof = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.18, 4.6), roofMat);
  stationRoof.position.y = 1.94;
  fireHouse.add(stationRoof);

  for (const bx of [-1.9, 0, 1.9]) {
    const bay = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.25, 0.1), redBandMat);
    bay.position.set(bx, 0.65, 2.1);
    fireHouse.add(bay);
  }
  group.add(fireHouse);

  // 2. Jet-A1 Fuel Tank Farm (Right Perimeter)
  const fuelFarm = new THREE.Group();
  fuelFarm.position.set(29.5, 0, -10.5);

  const bund = new THREE.Mesh(
    new THREE.BoxGeometry(8.2, 0.28, 5.4),
    new THREE.MeshStandardMaterial({ color: 0x949ba5, roughness: 0.88 })
  );
  bund.position.y = 0.14;
  bund.receiveShadow = true;
  fuelFarm.add(bund);

  for (const tx of [-2.3, 0, 2.3]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.1, 18), tankMat);
    tank.position.set(tx, 1.25, 0);
    tank.castShadow = true;
    tank.receiveShadow = true;
    fuelFarm.add(tank);

    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.97, 0.97, 0.18, 18), yellowTrimMat);
    stripe.position.set(tx, 1.9, 0);
    fuelFarm.add(stripe);
  }
  group.add(fuelFarm);

  return group;
}

/**
 * Realistic airport ground service vehicle (yellow pushback tug / white & red Jet-A1 tanker).
 */
export function buildServiceVehicle(kind: 'tug' | 'fuel'): THREE.Group {
  const group = new THREE.Group();
  const bodyColor = kind === 'fuel' ? 0xf1f5f9 : 0xeab308;
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x262f3b, roughness: 0.82, metalness: 0.25 });
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.36,
    metalness: 0.28,
  });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x162638, metalness: 0.82, roughness: 0.14 });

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
      new THREE.CylinderGeometry(0.32, 0.32, 1.05, 14),
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        metalness: 0.65,
        roughness: 0.26,
      })
    );
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, 0.52, -0.32);
    tank.castShadow = true;
    group.add(tank);

    const hazardBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.328, 0.328, 0.22, 14),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 })
    );
    hazardBand.rotation.x = Math.PI / 2;
    hazardBand.position.set(0, 0.52, -0.32);
    group.add(hazardBand);
  }

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b })
  );
  beacon.position.set(0, 0.72, kind === 'fuel' ? 0.52 : 0.22);
  group.add(beacon);

  const wheelGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.12, 10);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.9 });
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
