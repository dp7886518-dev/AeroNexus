export interface FlightCorridorDef {
  id: string;
  from: string;
  to: string;
  color: number;
  hex: string;
  label: string;
  tier: 'INTERCONTINENTAL' | 'REGIONAL' | 'DOMESTIC';
}

export interface SatelliteTelemetry {
  name: string;
  shell: 'LEO' | 'MEO' | 'GEO';
  lat: number;
  lng: number;
  altKm: number;
  colorHex: string;
  isLinked: boolean;
  elevationDeg: number | null;
  azimuthDeg: number | null;
  slantRangeKm: number | null;
}

export interface WeatherCellDef {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusKm: number;
  kind: 'THUNDERSTORM' | 'MONSOON_CELL' | 'JET_TURBULENCE' | 'COASTAL_FOG' | 'SAND_SHEAR';
  severity: 'SEVERE' | 'MODERATE' | 'ADVISORY';
  windKts: number;
  windDirDeg: number;
  cloudTopFl: string;
  colorHex: string;
  colorNum: number;
  recommendedInstruction: string;
}

export interface WeatherAdvisorySnapshot {
  condition: string;
  severity: 'CLEAR' | 'ADVISORY' | 'MODERATE' | 'SEVERE';
  windKts: number;
  windDirDeg: number;
  turbulence: 'NONE' | 'LIGHT' | 'MODERATE' | 'SEVERE';
  cellName: string | null;
  distanceToCellKm: number | null;
  recommendedAtc: string;
}

export interface FlightTelemetrySnapshot {
  corridorId: string;
  from: string;
  to: string;
  tier: FlightCorridorDef['tier'];
  progress: number; // 0..1
  latitude: number;
  longitude: number;
  headingDeg: number;
  altitudeFt: number;
  altitudeKm: number;
  cruiseAltFt: number;
  flightLevel: string;
  verticalRateFpm: number;
  pitchDeg: number;
  ecefKm: { x: number; y: number; z: number };
  speedKmh: number;
  speedKts: number;
  distanceTotalKm: number;
  distanceFlownKm: number;
  distanceRemainingKm: number;
  etaText: string;
  phase: 'CLIMB' | 'CRUISE' | 'DESCENT' | 'APPROACH';
  nearestAirportCode: string | null;
  nearestAirportCity: string | null;
  nearestAirportCountry: string | null;
  nearestAirportDistKm: number | null;
  nearestSatelliteName: string | null;
  nearestSatelliteShell: 'LEO' | 'MEO' | 'GEO' | null;
  nearestSatelliteAltKm: number | null;
  satelliteSlantRangeKm: number | null;
  satelliteElevationDeg: number | null;
  satelliteAzimuthDeg: number | null;
  weather: WeatherAdvisorySnapshot;
}

export const GLOBAL_CORRIDORS: FlightCorridorDef[] = [
  // Primary India Domestic & Trunk
  { id: 'HYD-BOM', from: 'HYD', to: 'BOM', color: 0x00d9ff, hex: '#00D9FF', label: 'Deccan Trunk Corridor', tier: 'DOMESTIC' },
  { id: 'HYD-VTZ', from: 'HYD', to: 'VTZ', color: 0x22c98a, hex: '#22C98A', label: 'Andhra Coastal Link', tier: 'DOMESTIC' },
  { id: 'HYD-DEL', from: 'HYD', to: 'DEL', color: 0x22c98a, hex: '#22C98A', label: 'Central Capital Express', tier: 'DOMESTIC' },
  { id: 'BOM-BLR', from: 'BOM', to: 'BLR', color: 0x22c98a, hex: '#22C98A', label: 'Western-South Metro Link', tier: 'DOMESTIC' },
  { id: 'VTZ-MAA', from: 'VTZ', to: 'MAA', color: 0x00d9ff, hex: '#00D9FF', label: 'Bay of Bengal Coastal', tier: 'DOMESTIC' },
  { id: 'DEL-CCU', from: 'DEL', to: 'CCU', color: 0x22c98a, hex: '#22C98A', label: 'East-North Trunk', tier: 'DOMESTIC' },
  { id: 'COK-BOM', from: 'COK', to: 'BOM', color: 0x22c98a, hex: '#22C98A', label: 'Malabar Express', tier: 'DOMESTIC' },

  // India ↔ Middle East
  { id: 'BOM-DXB', from: 'BOM', to: 'DXB', color: 0x2785ff, hex: '#2785FF', label: 'Arabian Sea Super-Corridor', tier: 'REGIONAL' },
  { id: 'HYD-DOH', from: 'HYD', to: 'DOH', color: 0x2785ff, hex: '#2785FF', label: 'Deccan–Gulf Widebody Link', tier: 'REGIONAL' },
  { id: 'DEL-IST', from: 'DEL', to: 'IST', color: 0x8665ff, hex: '#8665FF', label: 'Silk Road Bridge', tier: 'INTERCONTINENTAL' },

  // India ↔ Asia-Pacific & Oceania
  { id: 'HYD-SIN', from: 'HYD', to: 'SIN', color: 0x00d9ff, hex: '#00D9FF', label: 'Deccan–Changi Gateway', tier: 'REGIONAL' },
  { id: 'MAA-BKK', from: 'MAA', to: 'BKK', color: 0x22c98a, hex: '#22C98A', label: 'Andaman Sea Link', tier: 'REGIONAL' },
  { id: 'BOM-HKG', from: 'BOM', to: 'HKG', color: 0x2785ff, hex: '#2785FF', label: 'Pearl River Express', tier: 'INTERCONTINENTAL' },
  { id: 'DEL-ICN', from: 'DEL', to: 'ICN', color: 0x8665ff, hex: '#8665FF', label: 'Northeast Asia Express', tier: 'INTERCONTINENTAL' },
  { id: 'DEL-NRT', from: 'DEL', to: 'NRT', color: 0x2785ff, hex: '#2785FF', label: 'India–Japan Long-Haul', tier: 'INTERCONTINENTAL' },
  { id: 'SIN-SYD', from: 'SIN', to: 'SYD', color: 0x00d9ff, hex: '#00D9FF', label: 'Kangaroo Southbound', tier: 'INTERCONTINENTAL' },
  { id: 'SIN-NRT', from: 'SIN', to: 'NRT', color: 0x22c98a, hex: '#22C98A', label: 'Pacific Rim Trunk', tier: 'INTERCONTINENTAL' },

  // India ↔ Europe
  { id: 'DEL-LHR', from: 'DEL', to: 'LHR', color: 0x8665ff, hex: '#8665FF', label: 'Euro-India Flagship', tier: 'INTERCONTINENTAL' },
  { id: 'BOM-FRA', from: 'BOM', to: 'FRA', color: 0x00d9ff, hex: '#00D9FF', label: 'West India–Europe Hub', tier: 'INTERCONTINENTAL' },
  { id: 'BLR-CDG', from: 'BLR', to: 'CDG', color: 0x8665ff, hex: '#8665FF', label: 'Tech Hub–Paris Link', tier: 'INTERCONTINENTAL' },
  { id: 'DEL-AMS', from: 'DEL', to: 'AMS', color: 0x2785ff, hex: '#2785FF', label: 'Schiphol Connector', tier: 'INTERCONTINENTAL' },

  // Trans-Atlantic, Americas & Africa
  { id: 'DEL-JFK', from: 'DEL', to: 'JFK', color: 0x2785ff, hex: '#2785FF', label: 'Polar Ultra Long-Haul', tier: 'INTERCONTINENTAL' },
  { id: 'BOM-SFO', from: 'BOM', to: 'SFO', color: 0x00d9ff, hex: '#00D9FF', label: 'Pacific Ultra Long-Haul', tier: 'INTERCONTINENTAL' },
  { id: 'LHR-JFK', from: 'LHR', to: 'JFK', color: 0x2785ff, hex: '#2785FF', label: 'North Atlantic Track', tier: 'INTERCONTINENTAL' },
  { id: 'LHR-GRU', from: 'LHR', to: 'GRU', color: 0x8665ff, hex: '#8665FF', label: 'South Atlantic Bridge', tier: 'INTERCONTINENTAL' },
  { id: 'DXB-JNB', from: 'DXB', to: 'JNB', color: 0x8665ff, hex: '#8665FF', label: 'Gulf–Southern Africa', tier: 'INTERCONTINENTAL' },
  { id: 'BOM-NBO', from: 'BOM', to: 'NBO', color: 0x22c98a, hex: '#22C98A', label: 'Indian Ocean Crossing', tier: 'INTERCONTINENTAL' },
];

export const FEATURED_LABEL_CODES = new Set([
  'HYD', 'BOM', 'DEL', 'DXB', 'SIN', 'LHR', 'FRA', 'CDG',
  'JFK', 'LAX', 'SFO', 'NRT', 'ICN', 'HKG', 'SYD', 'JNB', 'GRU', 'IST',
]);

export const GLOBAL_WEATHER_CELLS: WeatherCellDef[] = [
  {
    id: 'SIGMET-BOM-01',
    name: 'Arabian Sea Monsoon Trough',
    lat: 17.5,
    lng: 69.2,
    radiusKm: 620,
    kind: 'MONSOON_CELL',
    severity: 'SEVERE',
    windKts: 58,
    windDirDeg: 245,
    cloudTopFl: 'FL410',
    colorHex: '#FF5268',
    colorNum: 0xff5268,
    recommendedInstruction: 'Deviate 20 NM West of BOM FIR storm core; maintain FL380 or higher.',
  },
  {
    id: 'SIGMET-BOB-02',
    name: 'Bay of Bengal Convective Band',
    lat: 15.8,
    lng: 85.4,
    radiusKm: 560,
    kind: 'THUNDERSTORM',
    severity: 'SEVERE',
    windKts: 64,
    windDirDeg: 135,
    cloudTopFl: 'FL430',
    colorHex: '#FF5268',
    colorNum: 0xff5268,
    recommendedInstruction: 'Climb FL390 above anvil tops and request +15° heading offset.',
  },
  {
    id: 'SIGMET-NAT-03',
    name: 'North Atlantic Jet Shear',
    lat: 51.0,
    lng: -32.0,
    radiusKm: 880,
    kind: 'JET_TURBULENCE',
    severity: 'MODERATE',
    windKts: 118,
    windDirDeg: 265,
    cloudTopFl: 'FL370',
    colorHex: '#FFB547',
    colorNum: 0xffb547,
    recommendedInstruction: 'Step-climb to FL400 to clear CAT core; fasten seatbelts advisory.',
  },
  {
    id: 'SIGMET-EUR-04',
    name: 'North Sea / Channel Low-Vis Fog',
    lat: 51.8,
    lng: 1.5,
    radiusKm: 410,
    kind: 'COASTAL_FOG',
    severity: 'ADVISORY',
    windKts: 28,
    windDirDeg: 290,
    cloudTopFl: 'FL060',
    colorHex: '#38BDF8',
    colorNum: 0x38bdf8,
    recommendedInstruction: 'Expect CAT-III ILS approach sequence; reduce speed 220 kts.',
  },
  {
    id: 'SIGMET-DXB-05',
    name: 'Persian Gulf Shamal Dust Shear',
    lat: 26.2,
    lng: 52.8,
    radiusKm: 450,
    kind: 'SAND_SHEAR',
    severity: 'MODERATE',
    windKts: 44,
    windDirDeg: 315,
    cloudTopFl: 'FL140',
    colorHex: '#FFB547',
    colorNum: 0xffb547,
    recommendedInstruction: 'Expect low-level windshear below 4,000 ft; brief go-around minima.',
  },
  {
    id: 'SIGMET-SCS-06',
    name: 'Equatorial ITCZ Supercell',
    lat: 6.4,
    lng: 105.5,
    radiusKm: 640,
    kind: 'THUNDERSTORM',
    severity: 'SEVERE',
    windKts: 52,
    windDirDeg: 185,
    cloudTopFl: 'FL440',
    colorHex: '#FF5268',
    colorNum: 0xff5268,
    recommendedInstruction: 'Avoid direct equator track by 25 NM East; maintain Mach 0.82.',
  },
  {
    id: 'SIGMET-PAC-07',
    name: 'North Pacific Polar Jet Core',
    lat: 41.5,
    lng: 152.0,
    radiusKm: 920,
    kind: 'JET_TURBULENCE',
    severity: 'MODERATE',
    windKts: 132,
    windDirDeg: 255,
    cloudTopFl: 'FL380',
    colorHex: '#FFB547',
    colorNum: 0xffb547,
    recommendedInstruction: 'Descend FL350 for smoother ride; adjust fuel burn profile.',
  },
];

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function estimateFlightDuration(distanceKm: number): string {
  const totalMinutes = Math.max(45, Math.round((distanceKm / 840) * 60 + 35));
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function formatDurationMinutes(minutes: number): string {
  const clamped = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(clamped / 60);
  const mins = clamped % 60;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function formatLatLng(lat: number, lng: number): string {
  const latStr = `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`;
  const lngStr = `${Math.abs(lng).toFixed(2)}° ${lng >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lngStr}`;
}

export function interpolateGreatCircle(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  t: number
): { lat: number; lng: number; headingDeg: number } {
  const clamped = Math.max(0, Math.min(1, t));
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;

  const phi1 = toRad(lat1);
  const lam1 = toRad(lng1);
  const phi2 = toRad(lat2);
  const lam2 = toRad(lng2);

  const sinDLat = Math.sin((phi2 - phi1) / 2);
  const sinDLng = Math.sin((lam2 - lam1) / 2);
  const h = sinDLat * sinDLat + Math.cos(phi1) * Math.cos(phi2) * sinDLng * sinDLng;
  const delta = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));

  if (delta < 1e-6) {
    return { lat: lat1, lng: lng1, headingDeg: 0 };
  }

  const computePoint = (f: number) => {
    const a = Math.sin((1 - f) * delta) / Math.sin(delta);
    const b = Math.sin(f * delta) / Math.sin(delta);
    const x = a * Math.cos(phi1) * Math.cos(lam1) + b * Math.cos(phi2) * Math.cos(lam2);
    const y = a * Math.cos(phi1) * Math.sin(lam1) + b * Math.cos(phi2) * Math.sin(lam2);
    const z = a * Math.sin(phi1) + b * Math.sin(phi2);
    return {
      lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))),
      lng: toDeg(Math.atan2(y, x)),
    };
  };

  const curr = computePoint(clamped);
  const ahead = computePoint(Math.min(1, clamped + 0.01));

  // Initial bearing from curr -> ahead
  const p1 = toRad(curr.lat);
  const p2 = toRad(ahead.lat);
  const dLam = toRad(ahead.lng - curr.lng);
  const y = Math.sin(dLam) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLam);
  const headingDeg = (Math.round(toDeg(Math.atan2(y, x))) + 360) % 360;

  return { lat: curr.lat, lng: curr.lng, headingDeg };
}

export function latLngAltToEcefKm(
  lat: number,
  lng: number,
  altKm: number
): { x: number; y: number; z: number } {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const r = 6371 + altKm;
  const phi = toRad(lat);
  const lam = toRad(lng);
  return {
    x: Math.round(r * Math.cos(phi) * Math.cos(lam) * 10) / 10,
    y: Math.round(r * Math.cos(phi) * Math.sin(lam) * 10) / 10,
    z: Math.round(r * Math.sin(phi) * 10) / 10,
  };
}

export function computeSatelliteLinkVector(
  obsLat: number,
  obsLng: number,
  obsAltKm: number,
  satLat: number,
  satLng: number,
  satAltKm: number
): { slantRangeKm: number; elevationDeg: number; azimuthDeg: number } {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const obs = latLngAltToEcefKm(obsLat, obsLng, obsAltKm);
  const sat = latLngAltToEcefKm(satLat, satLng, satAltKm);
  const dx = sat.x - obs.x;
  const dy = sat.y - obs.y;
  const dz = sat.z - obs.z;
  const slantRangeKm = Math.round(Math.sqrt(dx * dx + dy * dy + dz * dz));

  const phi = toRad(obsLat);
  const lam = toRad(obsLng);
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  const sinL = Math.sin(lam);
  const cosL = Math.cos(lam);

  // Rotate ECEF delta into local ENU (East, North, Up) frame
  const east = -sinL * dx + cosL * dy;
  const north = -sinP * cosL * dx - sinP * sinL * dy + cosP * dz;
  const up = cosP * cosL * dx + cosP * sinL * dy + sinP * dz;

  const horiz = Math.sqrt(east * east + north * north);
  const elevationDeg = Math.round(toDeg(Math.atan2(up, horiz)) * 10) / 10;
  const azimuthDeg = (Math.round(toDeg(Math.atan2(east, north))) + 360) % 360;

  return { slantRangeKm, elevationDeg, azimuthDeg };
}

export function computeFlightProfile(t: number, totalDistanceKm: number): {
  phase: FlightTelemetrySnapshot['phase'];
  altitudeFt: number;
  altitudeKm: number;
  cruiseAltFt: number;
  flightLevel: string;
  verticalRateFpm: number;
  pitchDeg: number;
  speedKmh: number;
  speedKts: number;
  distanceFlownKm: number;
  distanceRemainingKm: number;
  etaText: string;
} {
  const clamped = Math.max(0, Math.min(1, t));
  const cruiseAlt = totalDistanceKm > 4500 ? 39000 : totalDistanceKm > 1800 ? 36000 : 31000;
  const cruiseSpeedKmh = totalDistanceKm > 4500 ? 890 : totalDistanceKm > 1800 ? 845 : 780;

  let phase: FlightTelemetrySnapshot['phase'] = 'CRUISE';
  let altFactor = 1;
  let speedFactor = 1;
  let verticalRateFpm = 0;

  if (clamped < 0.14) {
    phase = 'CLIMB';
    const p = clamped / 0.14;
    altFactor = Math.sin((p * Math.PI) / 2);
    speedFactor = 0.52 + 0.48 * p;
    verticalRateFpm = Math.round((Math.cos((p * Math.PI) / 2) * 2100 + 250) / 50) * 50;
  } else if (clamped > 0.88) {
    phase = 'APPROACH';
    const p = (1 - clamped) / 0.12;
    altFactor = Math.max(0.06, p * 0.48);
    speedFactor = 0.38 + 0.35 * p;
    verticalRateFpm = -Math.round((750 + p * 600) / 50) * 50;
  } else if (clamped > 0.78) {
    phase = 'DESCENT';
    const p = (clamped - 0.78) / 0.1;
    altFactor = 1 - p * 0.52;
    speedFactor = 1 - p * 0.27;
    verticalRateFpm = -Math.round((1350 + Math.sin(p * Math.PI) * 500) / 50) * 50;
  }

  const altitudeFt = Math.round((cruiseAlt * altFactor) / 100) * 100;
  const altitudeKm = Math.round(altitudeFt * 0.0003048 * 100) / 100;
  const flightLevel = `FL${String(Math.round(altitudeFt / 100)).padStart(3, '0')}`;
  const speedKmh = Math.round(cruiseSpeedKmh * speedFactor);
  const speedKts = Math.round(speedKmh * 0.539957);
  // Flight path angle in degrees: atan(vertical ft/min / horizontal ft/min)
  const horizFpm = (speedKmh * 3280.84) / 60;
  const pitchDeg = Math.round((Math.atan2(verticalRateFpm, Math.max(1, horizFpm)) * 180) / Math.PI * 10) / 10;
  const distanceFlownKm = Math.round(totalDistanceKm * clamped);
  const distanceRemainingKm = Math.max(0, totalDistanceKm - distanceFlownKm);
  const remainingMinutes = (distanceRemainingKm / Math.max(420, cruiseSpeedKmh)) * 60;

  return {
    phase,
    altitudeFt,
    altitudeKm,
    cruiseAltFt: cruiseAlt,
    flightLevel,
    verticalRateFpm,
    pitchDeg,
    speedKmh,
    speedKts,
    distanceFlownKm,
    distanceRemainingKm,
    etaText: clamped >= 0.99 ? 'Arrived' : formatDurationMinutes(remainingMinutes),
  };
}

export function evaluateWeatherAt(lat: number, lng: number): WeatherAdvisorySnapshot {
  let nearest: WeatherCellDef | null = null;
  let nearestKm = Infinity;
  let inside: WeatherCellDef | null = null;

  for (const cell of GLOBAL_WEATHER_CELLS) {
    const d = haversineDistanceKm(lat, lng, cell.lat, cell.lng);
    if (d < nearestKm) {
      nearestKm = d;
      nearest = cell;
    }
    if (d <= cell.radiusKm) {
      if (!inside || cell.severity === 'SEVERE') {
        inside = cell;
      }
    }
  }

  if (inside) {
    return {
      condition: `${inside.name} (${inside.kind.replace('_', ' ')})`,
      severity: inside.severity,
      windKts: inside.windKts,
      windDirDeg: inside.windDirDeg,
      turbulence:
        inside.severity === 'SEVERE'
          ? 'SEVERE'
          : inside.severity === 'MODERATE'
          ? 'MODERATE'
          : 'LIGHT',
      cellName: inside.name,
      distanceToCellKm: nearestKm,
      recommendedAtc: inside.recommendedInstruction,
    };
  }

  // Synthesize realistic background upper-level winds by latitude band
  const absLat = Math.abs(lat);
  const jetBand = absLat >= 30 && absLat <= 58;
  const bgWindKts = jetBand ? Math.round(62 + (absLat - 30) * 1.1) : Math.round(18 + (Math.abs(lng) % 19));
  const bgDir = lat >= 0 ? (absLat > 25 ? 260 : 85) : 250;

  return {
    condition:
      nearest && nearestKm < nearest.radiusKm * 1.5
        ? `Vicinity ${nearest.name}`
        : jetBand
        ? 'Upper Jet Stream Flow'
        : 'VMC / Clear Cruise Airspace',
    severity: nearest && nearestKm < nearest.radiusKm * 1.5 ? 'ADVISORY' : 'CLEAR',
    windKts: bgWindKts,
    windDirDeg: bgDir,
    turbulence: jetBand ? 'LIGHT' : 'NONE',
    cellName: nearest?.name ?? null,
    distanceToCellKm: Number.isFinite(nearestKm) ? nearestKm : null,
    recommendedAtc:
      nearest && nearestKm < nearest.radiusKm * 1.5
        ? `Monitor ${nearest.name}; maintain present heading & cruise flight level.`
        : 'Clear cruise corridor; maintain filed Mach & flight level.',
  };
}
