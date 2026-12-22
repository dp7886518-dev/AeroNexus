import crypto from 'node:crypto';
import { getDb } from '../db.ts';
import { APP_CONFIG } from '../config.ts';

interface AirportCoords {
  iata_code: string;
  latitude: number;
  longitude: number;
  city: string;
}

export async function fetchOpenSkySnapshot(airportCode: string): Promise<{
  id: string;
  dataSource: 'LIVE' | 'UNAVAILABLE';
  statusNote: string;
  payload: Record<string, unknown>;
  fetchedAt: string;
}> {
  const db = getDb();
  const ap = db
    .prepare('SELECT iata_code, latitude, longitude, city FROM airports WHERE iata_code = ?')
    .get(airportCode) as AirportCoords | undefined;
  if (!ap) throw new Error('Airport not found.');

  const fetchedAt = new Date().toISOString();
  const lamin = (ap.latitude - 0.65).toFixed(4);
  const lamax = (ap.latitude + 0.65).toFixed(4);
  const lomin = (ap.longitude - 0.65).toFixed(4);
  const lomax = (ap.longitude + 0.65).toFixed(4);

  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;

  let dataSource: 'LIVE' | 'UNAVAILABLE' = 'UNAVAILABLE';
  let statusNote = '';
  let payload: Record<string, unknown> = { aircraftCount: 0, states: [] };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timeout);

    if (!res.ok) {
      statusNote = `OpenSky responded HTTP ${res.status}. No live aircraft data fabricated.`;
    } else {
      const json = (await res.json()) as { time?: number; states?: Array<Array<unknown>> | null };
      const rawStates = Array.isArray(json.states) ? json.states : [];
      const mapped = rawStates.slice(0, 25).map((s) => ({
        icao24: String(s[0] ?? ''),
        callsign: String(s[1] ?? '').trim() || 'UNKNOWN',
        originCountry: String(s[2] ?? ''),
        longitude: typeof s[5] === 'number' ? s[5] : null,
        latitude: typeof s[6] === 'number' ? s[6] : null,
        altitudeM: typeof s[7] === 'number' ? Math.round(s[7]) : null,
        onGround: Boolean(s[8]),
        velocityMs: typeof s[9] === 'number' ? Math.round(s[9]) : null,
      }));
      dataSource = 'LIVE';
      statusNote = `Fetched ${mapped.length} live transponder tracks within 0.65° bounding box.`;
      payload = {
        time: json.time ?? null,
        boundingBox: { lamin, lomin, lamax, lomax },
        aircraftCount: rawStates.length,
        states: mapped,
      };
    }
  } catch (err) {
    statusNote =
      err instanceof Error
        ? `OpenSky unreachable (${err.name === 'AbortError' ? 'timeout' : err.message}). Showing database snapshot only.`
        : 'OpenSky unreachable.';
  }

  const id = `feed_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO external_feed_snapshots (id, airport_code, feed_type, data_source, payload_json, status_note, fetched_at)
    VALUES (?, ?, 'OPENSKY', ?, ?, ?, ?)
  `).run(id, airportCode, dataSource, JSON.stringify(payload), statusNote, fetchedAt);

  return { id, dataSource, statusNote, payload, fetchedAt };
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
    .prepare('SELECT iata_code, latitude, longitude, city FROM airports WHERE iata_code = ?')
    .get(airportCode) as AirportCoords | undefined;
  if (!ap) throw new Error('Airport not found.');

  const fetchedAt = new Date().toISOString();
  let dataSource: 'LIVE' | 'UNAVAILABLE' = 'UNAVAILABLE';
  let statusNote = '';
  let payload: Record<string, unknown> = {};

  if (!APP_CONFIG.openWeatherApiKey) {
    statusNote =
      'OPENWEATHER_API_KEY is not configured in server secrets. Configure it to enable live METAR/weather pulls.';
  } else {
    const url = `https://api.openweathermap.org/data/2.5/weather?lat=${ap.latitude}&lon=${ap.longitude}&units=metric&appid=${encodeURIComponent(APP_CONFIG.openWeatherApiKey)}`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok) {
        statusNote = `OpenWeatherMap responded HTTP ${res.status}.`;
      } else {
        const json = (await res.json()) as {
          weather?: Array<{ main?: string; description?: string }>;
          main?: { temp?: number; humidity?: number; pressure?: number };
          wind?: { speed?: number; deg?: number };
          visibility?: number;
        };
        dataSource = 'LIVE';
        statusNote = `Live surface weather retrieved for ${ap.city}.`;
        payload = {
          condition: json.weather?.[0]?.main ?? 'Unknown',
          description: json.weather?.[0]?.description ?? '',
          tempC: json.main?.temp ?? null,
          humidityPct: json.main?.humidity ?? null,
          pressureHpa: json.main?.pressure ?? null,
          windSpeedMs: json.wind?.speed ?? null,
          windDeg: json.wind?.deg ?? null,
          visibilityM: json.visibility ?? null,
        };
      }
    } catch (err) {
      statusNote =
        err instanceof Error
          ? `OpenWeatherMap fetch failed (${err.name === 'AbortError' ? 'timeout' : err.message}).`
          : 'OpenWeatherMap fetch failed.';
    }
  }

  const id = `feed_${crypto.randomUUID()}`;
  db.prepare(`
    INSERT INTO external_feed_snapshots (id, airport_code, feed_type, data_source, payload_json, status_note, fetched_at)
    VALUES (?, ?, 'WEATHER', ?, ?, ?, ?)
  `).run(id, airportCode, dataSource, JSON.stringify(payload), statusNote, fetchedAt);

  return { id, dataSource, statusNote, payload, fetchedAt };
}
