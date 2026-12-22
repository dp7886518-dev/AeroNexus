import crypto from 'node:crypto';
import { getDb } from '../db.ts';
import { APP_CONFIG } from '../config.ts';

interface AirportCoords {
  iata_code: string;
  icao_code: string;
  latitude: number;
  longitude: number;
  city: string;
}

export type LiveFlightPhase = 'CLIMBING' | 'CRUISE' | 'DESCENDING' | 'ON_GROUND';

export interface LiveAirspaceFlight {
  icao24: string;
  callsign: string;
  registration: string | null;
  aircraftType: string | null;
  originCountry: string;
  latitude: number | null;
  longitude: number | null;
  altitudeFt: number | null;
  altitudeM: number | null;
  groundSpeedKts: number | null;
  velocityMs: number | null;
  headingDeg: number | null;
  verticalRateFpm: number | null;
  squawk: string | null;
  distanceNm: number | null;
  bearingDeg: number | null;
  onGround: boolean;
  flightPhase: LiveFlightPhase;
  sourceFeed: 'ADS-B.lol' | 'OpenSky';
  seenSecondsAgo: number | null;
}

export interface LiveWeatherTelemetry {
  dataSource: 'LIVE' | 'UNAVAILABLE';
  provider: string;
  statusNote: string;
  fetchedAt: string;
  rawMetar: string | null;
  flightCategory: string | null;
  condition: string | null;
  description: string | null;
  tempC: number | null;
  dewpointC: number | null;
  humidityPct: number | null;
  windSpeedKts: number | null;
  windSpeedMs: number | null;
  windDeg: number | null;
  visibilityKm: number | null;
  visibilityM: number | null;
  pressureHpa: number | null;
  cloudsSummary: string | null;
}

export interface LiveAirspaceResult {
  airportCode: string;
  icaoCode: string;
  city: string;
  radiusNm: number;
  dataSource: 'LIVE' | 'UNAVAILABLE';
  provider: string;
  statusNote: string;
  fetchedAt: string;
  aircraftCount: number;
  airborneCount: number;
  groundCount: number;
  flights: LiveAirspaceFlight[];
  weather: LiveWeatherTelemetry;
}

const LIVE_CACHE_TTL_MS = 12_000;
const SNAPSHOT_PERSIST_INTERVAL_MS = 60_000;

const liveCache = new Map<string, { cachedAt: number; payload: LiveAirspaceResult }>();
const lastSnapshotPersistAt = new Map<string, number>();

function haversineNmAndBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): { distanceNm: number; bearingDeg: number } {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distanceNm = Math.round(3440.065 * c * 10) / 10;

  const y = Math.sin(dLon) * Math.cos(lat2 * toRad);
  const x =
    Math.cos(lat1 * toRad) * Math.sin(lat2 * toRad) -
    Math.sin(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.cos(dLon);
  const bearingDeg = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);

  return { distanceNm, bearingDeg };
}

function classifyPhase(
  onGround: boolean,
  altitudeFt: number | null,
  verticalRateFpm: number | null
): LiveFlightPhase {
  if (onGround || (altitudeFt !== null && altitudeFt <= 150)) return 'ON_GROUND';
  if (verticalRateFpm !== null && verticalRateFpm >= 350) return 'CLIMBING';
  if (verticalRateFpm !== null && verticalRateFpm <= -350) return 'DESCENDING';
  return 'CRUISE';
}

function wmoWeatherDescription(code: number | null | undefined): { condition: string; description: string } {
  if (code === undefined || code === null) return { condition: 'Clear', description: 'Live atmospheric reading' };
  if (code === 0) return { condition: 'Clear', description: 'Clear sky' };
  if (code <= 3) return { condition: 'Clouds', description: code === 1 ? 'Mainly clear' : code === 2 ? 'Partly cloudy' : 'Overcast' };
  if (code === 45 || code === 48) return { condition: 'Fog', description: 'Fog / reduced visibility' };
  if (code >= 51 && code <= 67) return { condition: 'Rain', description: 'Drizzle / rain showers' };
  if (code >= 71 && code <= 77) return { condition: 'Snow', description: 'Snow / wintry mix' };
  if (code >= 80 && code <= 82) return { condition: 'Showers', description: 'Rain showers' };
  if (code >= 95) return { condition: 'Thunderstorm', description: 'Convective thunderstorm activity' };
  return { condition: 'Haze', description: 'Variable sky condition' };
}

function inferFlightCategory(visibilityKm: number | null, condition: string | null): string {
  if (visibilityKm !== null) {
    if (visibilityKm < 1.6) return 'LIFR';
    if (visibilityKm < 5.0) return 'IFR';
    if (visibilityKm < 8.0) return 'MVFR';
  }
  if (condition && /fog|thunderstorm/i.test(condition)) return 'IFR';
  return 'VFR';
}

interface AdsbLolAircraft {
  hex?: string;
  flight?: string;
  r?: string;
  t?: string;
  alt_baro?: number | 'ground';
  alt_geom?: number;
  gs?: number;
  track?: number;
  true_heading?: number;
  mag_heading?: number;
  baro_rate?: number;
  geom_rate?: number;
  squawk?: string;
  lat?: number;
  lon?: number;
  seen_pos?: number;
  seen?: number;
}

async function fetchAdsbLolTracks(ap: AirportCoords, radiusNm: number): Promise<LiveAirspaceFlight[] | null> {
  const safeRadius = Math.max(25, Math.min(250, Math.round(radiusNm)));
  const url = `https://api.adsb.lol/v2/lat/${ap.latitude.toFixed(4)}/lon/${ap.longitude.toFixed(4)}/dist/${safeRadius}`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6500),
      headers: { Accept: 'application/json', 'User-Agent': 'AeroNexus-AOCC/1.0' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ac?: AdsbLolAircraft[] };
    const list = Array.isArray(json.ac) ? json.ac : [];

    const mapped: LiveAirspaceFlight[] = list.map((a) => {
      const onGround = a.alt_baro === 'ground';
      const altBaroFt = typeof a.alt_baro === 'number' ? Math.round(a.alt_baro) : null;
      const altGeomFt = typeof a.alt_geom === 'number' ? Math.round(a.alt_geom) : null;
      const altitudeFt = onGround ? 0 : altBaroFt ?? altGeomFt;
      const altitudeM = altitudeFt !== null ? Math.round(altitudeFt * 0.3048) : null;
      const groundSpeedKts = typeof a.gs === 'number' ? Math.round(a.gs) : null;
      const velocityMs = groundSpeedKts !== null ? Math.round(groundSpeedKts * 0.514444) : null;
      const headingRaw = a.track ?? a.true_heading ?? a.mag_heading;
      const headingDeg = typeof headingRaw === 'number' ? Math.round(((headingRaw % 360) + 360) % 360) : null;
      const verticalRateFpm =
        typeof a.baro_rate === 'number'
          ? Math.round(a.baro_rate)
          : typeof a.geom_rate === 'number'
          ? Math.round(a.geom_rate)
          : null;
      const lat = typeof a.lat === 'number' ? a.lat : null;
      const lon = typeof a.lon === 'number' ? a.lon : null;
      const dist = lat !== null && lon !== null ? haversineNmAndBearing(ap.latitude, ap.longitude, lat, lon) : null;
      const callsign = (a.flight || '').trim() || (a.r || '').trim() || String(a.hex || 'UNKNOWN').toUpperCase();

      return {
        icao24: String(a.hex || '').toLowerCase(),
        callsign,
        registration: a.r ? String(a.r).trim() : null,
        aircraftType: a.t ? String(a.t).trim() : null,
        originCountry: 'Live ADS-B',
        latitude: lat,
        longitude: lon,
        altitudeFt,
        altitudeM,
        groundSpeedKts,
        velocityMs,
        headingDeg,
        verticalRateFpm,
        squawk: a.squawk ? String(a.squawk).trim() : null,
        distanceNm: dist?.distanceNm ?? null,
        bearingDeg: dist?.bearingDeg ?? null,
        onGround,
        flightPhase: classifyPhase(onGround, altitudeFt, verticalRateFpm),
        sourceFeed: 'ADS-B.lol',
        seenSecondsAgo:
          typeof a.seen_pos === 'number'
            ? Math.round(a.seen_pos)
            : typeof a.seen === 'number'
            ? Math.round(a.seen)
            : null,
      };
    });

    // Prioritize airborne traffic sorted closest to airport first
    mapped.sort((x, y) => {
      if (x.onGround !== y.onGround) return x.onGround ? 1 : -1;
      return (x.distanceNm ?? 999) - (y.distanceNm ?? 999);
    });
    return mapped.slice(0, 60);
  } catch {
    return null;
  }
}

async function fetchOpenSkyTracks(ap: AirportCoords): Promise<LiveAirspaceFlight[] | null> {
  const lamin = (ap.latitude - 1.2).toFixed(4);
  const lamax = (ap.latitude + 1.2).toFixed(4);
  const lomin = (ap.longitude - 1.2).toFixed(4);
  const lomax = (ap.longitude + 1.2).toFixed(4);
  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { states?: Array<Array<unknown>> | null };
    const rawStates = Array.isArray(json.states) ? json.states : [];

    const mapped: LiveAirspaceFlight[] = rawStates.slice(0, 60).map((s) => {
      const lon = typeof s[5] === 'number' ? s[5] : null;
      const lat = typeof s[6] === 'number' ? s[6] : null;
      const altM = typeof s[7] === 'number' ? Math.round(s[7]) : null;
      const altitudeFt = altM !== null ? Math.round(altM * 3.28084) : null;
      const onGround = Boolean(s[8]);
      const velocityMs = typeof s[9] === 'number' ? Math.round(s[9]) : null;
      const groundSpeedKts = velocityMs !== null ? Math.round(velocityMs * 1.94384) : null;
      const headingDeg = typeof s[10] === 'number' ? Math.round(s[10]) : null;
      const verticalRateFpm = typeof s[11] === 'number' ? Math.round(s[11] * 196.85) : null;
      const dist = lat !== null && lon !== null ? haversineNmAndBearing(ap.latitude, ap.longitude, lat, lon) : null;

      return {
        icao24: String(s[0] ?? ''),
        callsign: String(s[1] ?? '').trim() || 'UNKNOWN',
        registration: null,
        aircraftType: null,
        originCountry: String(s[2] ?? 'Live'),
        latitude: lat,
        longitude: lon,
        altitudeFt,
        altitudeM: altM,
        groundSpeedKts,
        velocityMs,
        headingDeg,
        verticalRateFpm,
        squawk: s[14] ? String(s[14]) : null,
        distanceNm: dist?.distanceNm ?? null,
        bearingDeg: dist?.bearingDeg ?? null,
        onGround,
        flightPhase: classifyPhase(onGround, altitudeFt, verticalRateFpm),
        sourceFeed: 'OpenSky',
        seenSecondsAgo: null,
      };
    });

    mapped.sort((x, y) => {
      if (x.onGround !== y.onGround) return x.onGround ? 1 : -1;
      return (x.distanceNm ?? 999) - (y.distanceNm ?? 999);
    });
    return mapped;
  } catch {
    return null;
  }
}

async function fetchLiveMetarOrWeather(ap: AirportCoords): Promise<LiveWeatherTelemetry> {
  const fetchedAt = new Date().toISOString();

  // 1. Official Aviation Weather Center METAR (key-free, ICAO airport level)
  if (ap.icao_code) {
    try {
      const metarUrl = `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(ap.icao_code)}&format=json`;
      const res = await fetch(metarUrl, {
        signal: AbortSignal.timeout(5500),
        headers: { Accept: 'application/json', 'User-Agent': 'AeroNexus-AOCC/1.0' },
      });
      if (res.ok) {
        const list = (await res.json()) as Array<{
          icaoId?: string;
          temp?: number;
          dewp?: number;
          wdir?: number;
          wspd?: number;
          visib?: number | string;
          altim?: number;
          wxString?: string;
          rawOb?: string;
          cover?: string;
          clouds?: Array<{ cover?: string; base?: number }>;
          fltCat?: string;
        }>;
        const m = Array.isArray(list) ? list[0] : undefined;
        if (m) {
          const visibMi = typeof m.visib === 'number' ? m.visib : Number.parseFloat(String(m.visib ?? ''));
          const visibilityKm = Number.isFinite(visibMi) ? Math.round(visibMi * 1.60934 * 10) / 10 : null;
          const visibilityM = visibilityKm !== null ? Math.round(visibilityKm * 1000) : null;
          const windSpeedKts = typeof m.wspd === 'number' ? Math.round(m.wspd) : null;
          const windSpeedMs = windSpeedKts !== null ? Math.round(windSpeedKts * 0.514444 * 10) / 10 : null;
          const cloudsSummary =
            Array.isArray(m.clouds) && m.clouds.length > 0
              ? m.clouds
                  .slice(0, 3)
                  .map((c) => `${c.cover || ''}${c.base ? ` ${c.base}ft` : ''}`.trim())
                  .join(' · ')
              : m.cover || null;

          return {
            dataSource: 'LIVE',
            provider: 'AviationWeather METAR',
            statusNote: `Official METAR retrieved for ${ap.icao_code} (${ap.city}).`,
            fetchedAt,
            rawMetar: m.rawOb || null,
            flightCategory: m.fltCat || inferFlightCategory(visibilityKm, m.wxString || null),
            condition: m.wxString || m.cover || 'VFR',
            description: m.wxString ? `Active weather: ${m.wxString}` : `Sky ${m.cover || 'clear'}`,
            tempC: typeof m.temp === 'number' ? m.temp : null,
            dewpointC: typeof m.dewp === 'number' ? m.dewp : null,
            humidityPct: null,
            windSpeedKts,
            windSpeedMs,
            windDeg: typeof m.wdir === 'number' ? m.wdir : null,
            visibilityKm,
            visibilityM,
            pressureHpa: typeof m.altim === 'number' ? Math.round(m.altim) : null,
            cloudsSummary,
          };
        }
      }
    } catch {
      // Fall through to OpenWeatherMap / Open-Meteo
    }
  }

  // 2. OpenWeatherMap if API key configured
  if (APP_CONFIG.openWeatherApiKey) {
    try {
      const url = `https://api.openweathermap.org/data/2.5/weather?lat=${ap.latitude}&lon=${ap.longitude}&units=metric&appid=${encodeURIComponent(APP_CONFIG.openWeatherApiKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
      if (res.ok) {
        const json = (await res.json()) as {
          weather?: Array<{ main?: string; description?: string }>;
          main?: { temp?: number; humidity?: number; pressure?: number };
          wind?: { speed?: number; deg?: number };
          visibility?: number;
        };
        const visibilityM = typeof json.visibility === 'number' ? json.visibility : null;
        const visibilityKm = visibilityM !== null ? Math.round((visibilityM / 1000) * 10) / 10 : null;
        const windSpeedMs = typeof json.wind?.speed === 'number' ? json.wind.speed : null;
        const windSpeedKts = windSpeedMs !== null ? Math.round(windSpeedMs * 1.94384) : null;
        const condition = json.weather?.[0]?.main ?? 'Unknown';

        return {
          dataSource: 'LIVE',
          provider: 'OpenWeatherMap',
          statusNote: `Live surface weather retrieved for ${ap.city}.`,
          fetchedAt,
          rawMetar: null,
          flightCategory: inferFlightCategory(visibilityKm, condition),
          condition,
          description: json.weather?.[0]?.description ?? '',
          tempC: json.main?.temp ?? null,
          dewpointC: null,
          humidityPct: json.main?.humidity ?? null,
          windSpeedKts,
          windSpeedMs,
          windDeg: json.wind?.deg ?? null,
          visibilityKm,
          visibilityM,
          pressureHpa: json.main?.pressure ?? null,
          cloudsSummary: null,
        };
      }
    } catch {
      // Fall through to Open-Meteo
    }
  }

  // 3. Key-free Open-Meteo live atmospheric telemetry fallback
  try {
    const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${ap.latitude.toFixed(4)}&longitude=${ap.longitude.toFixed(4)}&current=temperature_2m,relative_humidity_2m,surface_pressure,wind_speed_10m,wind_direction_10m,visibility,weather_code`;
    const res = await fetch(meteoUrl, { signal: AbortSignal.timeout(5500) });
    if (res.ok) {
      const json = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          surface_pressure?: number;
          wind_speed_10m?: number;
          wind_direction_10m?: number;
          visibility?: number;
          weather_code?: number;
        };
      };
      const cur = json.current;
      if (cur) {
        const visibilityM = typeof cur.visibility === 'number' ? Math.round(cur.visibility) : null;
        const visibilityKm = visibilityM !== null ? Math.round((visibilityM / 1000) * 10) / 10 : null;
        const windSpeedMs = typeof cur.wind_speed_10m === 'number' ? Math.round((cur.wind_speed_10m / 3.6) * 10) / 10 : null;
        const windSpeedKts = windSpeedMs !== null ? Math.round(windSpeedMs * 1.94384) : null;
        const wmo = wmoWeatherDescription(cur.weather_code);

        return {
          dataSource: 'LIVE',
          provider: 'Open-Meteo Live',
          statusNote: `Live atmospheric telemetry retrieved for ${ap.city}.`,
          fetchedAt,
          rawMetar: null,
          flightCategory: inferFlightCategory(visibilityKm, wmo.condition),
          condition: wmo.condition,
          description: wmo.description,
          tempC: cur.temperature_2m ?? null,
          dewpointC: null,
          humidityPct: cur.relative_humidity_2m ?? null,
          windSpeedKts,
          windSpeedMs,
          windDeg: cur.wind_direction_10m ?? null,
          visibilityKm,
          visibilityM,
          pressureHpa: typeof cur.surface_pressure === 'number' ? Math.round(cur.surface_pressure) : null,
          cloudsSummary: wmo.description,
        };
      }
    }
  } catch {
    // Unavailable
  }

  return {
    dataSource: 'UNAVAILABLE',
    provider: 'None',
    statusNote: 'Live weather feeds temporarily unreachable.',
    fetchedAt,
    rawMetar: null,
    flightCategory: null,
    condition: null,
    description: null,
    tempC: null,
    dewpointC: null,
    humidityPct: null,
    windSpeedKts: null,
    windSpeedMs: null,
    windDeg: null,
    visibilityKm: null,
    visibilityM: null,
    pressureHpa: null,
    cloudsSummary: null,
  };
}

function persistFeedSnapshotsIfDue(airportCode: string, result: LiveAirspaceResult, force: boolean): void {
  const nowMs = Date.now();
  const prevMs = lastSnapshotPersistAt.get(airportCode) || 0;
  if (!force && nowMs - prevMs < SNAPSHOT_PERSIST_INTERVAL_MS) return;

  lastSnapshotPersistAt.set(airportCode, nowMs);
  const db = getDb();

  const skyPayload = {
    aircraftCount: result.aircraftCount,
    airborneCount: result.airborneCount,
    groundCount: result.groundCount,
    provider: result.provider,
    radiusNm: result.radiusNm,
    states: result.flights.slice(0, 35),
  };

  db.prepare(`
    INSERT INTO external_feed_snapshots (id, airport_code, feed_type, data_source, payload_json, status_note, fetched_at)
    VALUES (?, ?, 'OPENSKY', ?, ?, ?, ?)
  `).run(
    `feed_${crypto.randomUUID()}`,
    airportCode,
    result.dataSource,
    JSON.stringify(skyPayload),
    result.statusNote,
    result.fetchedAt
  );

  db.prepare(`
    INSERT INTO external_feed_snapshots (id, airport_code, feed_type, data_source, payload_json, status_note, fetched_at)
    VALUES (?, ?, 'WEATHER', ?, ?, ?, ?)
  `).run(
    `feed_${crypto.randomUUID()}`,
    airportCode,
    result.weather.dataSource,
    JSON.stringify(result.weather),
    result.weather.statusNote,
    result.weather.fetchedAt
  );
}

export async function fetchLiveAirspaceSnapshot(
  airportCode: string,
  options?: { force?: boolean; radiusNm?: number }
): Promise<LiveAirspaceResult> {
  const db = getDb();
  const ap = db
    .prepare('SELECT iata_code, icao_code, latitude, longitude, city FROM airports WHERE iata_code = ?')
    .get(airportCode) as AirportCoords | undefined;
  if (!ap) throw new Error('Airport not found.');

  const radiusNm = Math.max(40, Math.min(250, Math.round(options?.radiusNm || 120)));
  const cacheKey = `${airportCode}:${radiusNm}`;
  const cached = liveCache.get(cacheKey);
  if (!options?.force && cached && Date.now() - cached.cachedAt < LIVE_CACHE_TTL_MS) {
    return cached.payload;
  }

  const [adsbFlights, weather] = await Promise.all([
    fetchAdsbLolTracks(ap, radiusNm),
    fetchLiveMetarOrWeather(ap),
  ]);

  let flights = adsbFlights;
  let provider = 'ADS-B.lol Live Radar';
  if (flights === null) {
    flights = await fetchOpenSkyTracks(ap);
    provider = flights !== null ? 'OpenSky Network' : 'Radar Feed';
  }

  const fetchedAt = new Date().toISOString();
  const dataSource: 'LIVE' | 'UNAVAILABLE' = flights !== null ? 'LIVE' : 'UNAVAILABLE';
  const safeFlights = flights ?? [];
  const airborneCount = safeFlights.filter((f) => !f.onGround).length;
  const groundCount = safeFlights.length - airborneCount;

  const statusNote =
    dataSource === 'LIVE'
      ? `Tracking ${airborneCount} live airborne and ${groundCount} ground transponder flight(s) within ${radiusNm} NM of ${ap.iata_code}.`
      : `Live ADS-B and OpenSky transponder feeds are temporarily unreachable for ${ap.iata_code}.`;

  const result: LiveAirspaceResult = {
    airportCode: ap.iata_code,
    icaoCode: ap.icao_code,
    city: ap.city,
    radiusNm,
    dataSource,
    provider,
    statusNote,
    fetchedAt,
    aircraftCount: safeFlights.length,
    airborneCount,
    groundCount,
    flights: safeFlights,
    weather,
  };

  liveCache.set(cacheKey, { cachedAt: Date.now(), payload: result });
  persistFeedSnapshotsIfDue(ap.iata_code, result, Boolean(options?.force));
  return result;
}

export async function fetchOpenSkySnapshot(airportCode: string): Promise<{
  id: string;
  dataSource: 'LIVE' | 'UNAVAILABLE';
  statusNote: string;
  payload: Record<string, unknown>;
  fetchedAt: string;
}> {
  const live = await fetchLiveAirspaceSnapshot(airportCode, { force: true });
  return {
    id: `feed_${crypto.randomUUID()}`,
    dataSource: live.dataSource,
    statusNote: live.statusNote,
    payload: {
      provider: live.provider,
      radiusNm: live.radiusNm,
      aircraftCount: live.aircraftCount,
      airborneCount: live.airborneCount,
      groundCount: live.groundCount,
      states: live.flights,
    },
    fetchedAt: live.fetchedAt,
  };
}

export async function fetchWeatherSnapshot(airportCode: string): Promise<{
  id: string;
  dataSource: 'LIVE' | 'UNAVAILABLE';
  statusNote: string;
  payload: Record<string, unknown>;
  fetchedAt: string;
}> {
  const db = getDb();
  const ap = db
    .prepare('SELECT iata_code, icao_code, latitude, longitude, city FROM airports WHERE iata_code = ?')
    .get(airportCode) as AirportCoords | undefined;
  if (!ap) throw new Error('Airport not found.');

  const weather = await fetchLiveMetarOrWeather(ap);
  const id = `feed_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO external_feed_snapshots (id, airport_code, feed_type, data_source, payload_json, status_note, fetched_at)
    VALUES (?, ?, 'WEATHER', ?, ?, ?, ?)
  `).run(id, airportCode, weather.dataSource, JSON.stringify(weather), weather.statusNote, weather.fetchedAt);

  return {
    id,
    dataSource: weather.dataSource,
    statusNote: weather.statusNote,
    payload: { ...weather },
    fetchedAt: weather.fetchedAt,
  };
}
