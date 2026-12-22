import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { X } from 'lucide-react';
import type { AirportRecord } from '../types.ts';

export interface LeafletMarkerSelection {
  id: string;
  position: { lat: number; lng: number };
  title: string;
  subtitle: string;
  detail: string;
  sourceLabel: 'SIMULATED' | 'LIVE' | 'HUB' | 'INDIA' | 'INTERNATIONAL';
  airportCode?: string;
}

interface LeafletAirportMapProps {
  center: { lat: number; lng: number };
  zoom: number;
  mapTypeId: 'hybrid' | 'satellite' | 'roadmap';
  airportCode: string;
  primaryCodes: Set<string>;
  visibleAirports: AirportRecord[];
  gateMarkers: LeafletMarkerSelection[];
  skyMarkers: LeafletMarkerSelection[];
  selectedMarker: LeafletMarkerSelection | null;
  onSelectMarker: (marker: LeafletMarkerSelection | null) => void;
  onSelectAirport: (code: string) => void;
  onFocusAirport: (airport: AirportRecord) => void;
}

const TILE_URLS = {
  roadmap: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  hybrid: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
} as const;

const LABEL_OVERLAY_URL =
  'https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png';

function gateDotColor(subtitle: string): string {
  if (subtitle.startsWith('AVAILABLE')) return '#10b981';
  if (subtitle.startsWith('OCCUPIED')) return '#0ea5e9';
  if (subtitle.startsWith('RESERVED')) return '#818cf8';
  return '#f59e0b';
}

export function LeafletAirportMap({
  center,
  zoom,
  mapTypeId,
  airportCode,
  primaryCodes,
  visibleAirports,
  gateMarkers,
  skyMarkers,
  selectedMarker,
  onSelectMarker,
  onSelectAirport,
  onFocusAirport,
}: LeafletAirportMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const labelLayerRef = useRef<L.TileLayer | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: Math.max(2, Math.round(zoom)),
      minZoom: 2,
      maxZoom: 18,
      worldCopyJump: true,
      attributionControl: true,
    });

    tileLayerRef.current = L.tileLayer(TILE_URLS[mapTypeId], {
      maxZoom: 19,
      attribution:
        mapTypeId === 'roadmap'
          ? '&copy; OpenStreetMap &copy; CARTO'
          : 'Tiles &copy; Esri',
    }).addTo(map);

    if (mapTypeId === 'hybrid') {
      labelLayerRef.current = L.tileLayer(LABEL_OVERLAY_URL, {
        maxZoom: 19,
        opacity: 0.9,
      }).addTo(map);
    }

    markerLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on('click', () => {
      onSelectMarker(null);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      labelLayerRef.current = null;
      markerLayerRef.current = null;
    };
  }, []);

  // Update tile layer when map style changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    if (labelLayerRef.current) {
      map.removeLayer(labelLayerRef.current);
      labelLayerRef.current = null;
    }

    tileLayerRef.current = L.tileLayer(TILE_URLS[mapTypeId], {
      maxZoom: 19,
      attribution:
        mapTypeId === 'roadmap'
          ? '&copy; OpenStreetMap &copy; CARTO'
          : 'Tiles &copy; Esri',
    }).addTo(map);

    if (mapTypeId === 'hybrid') {
      labelLayerRef.current = L.tileLayer(LABEL_OVERLAY_URL, {
        maxZoom: 19,
        opacity: 0.9,
      }).addTo(map);
    }
  }, [mapTypeId]);

  // Smoothly pan/zoom on camera preset changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([center.lat, center.lng], Math.max(2, Math.round(zoom)), {
      animate: true,
      duration: 0.5,
    });
  }, [center.lat, center.lng, zoom]);

  // Render airports, gates, and live OpenSky markers
  useEffect(() => {
    const layer = markerLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const ap of visibleAirports) {
      const isActive = ap.iataCode === airportCode;
      const isPrimary = primaryCodes.has(ap.iataCode);
      const isIndia = ap.country === 'India';

      const color = isActive
        ? '#00D9FF'
        : isPrimary
        ? '#8665FF'
        : isIndia
        ? '#22C98A'
        : '#2785FF';

      const marker = L.circleMarker([ap.latitude, ap.longitude], {
        radius: isActive ? 8 : isPrimary ? 6.5 : 5,
        fillColor: color,
        color: '#070B14',
        weight: isActive ? 2 : 1.25,
        opacity: 1,
        fillOpacity: 0.92,
      });

      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectMarker({
          id: `ap-${ap.iataCode}`,
          position: { lat: ap.latitude, lng: ap.longitude },
          title: `${ap.iataCode} — ${ap.city}`,
          subtitle: `${ap.name} · ${ap.country}`,
          detail: `ICAO ${ap.icaoCode} · ${ap.runwayStatus.replace('_', ' ')} · ${ap.weatherMode} · ${ap.slotCapacityPerHour} slots/hr`,
          sourceLabel: isPrimary ? 'HUB' : isIndia ? 'INDIA' : 'INTERNATIONAL',
          airportCode: ap.iataCode,
        });
      });

      marker.bindTooltip(`${ap.iataCode}`, {
        direction: 'top',
        offset: [0, -6],
        permanent: isActive || isPrimary,
      });

      marker.addTo(layer);
    }

    for (const gate of gateMarkers) {
      const marker = L.circleMarker([gate.position.lat, gate.position.lng], {
        radius: 5,
        fillColor: gateDotColor(gate.subtitle),
        color: '#070B14',
        weight: 1.5,
        opacity: 1,
        fillOpacity: 0.95,
      });

      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectMarker(gate);
      });

      marker.addTo(layer);
    }

    for (const sky of skyMarkers) {
      const marker = L.circleMarker([sky.position.lat, sky.position.lng], {
        radius: 4.5,
        fillColor: '#67E8F9',
        color: '#083344',
        weight: 1.5,
        opacity: 1,
        fillOpacity: 0.95,
      });

      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        onSelectMarker(sky);
      });

      marker.addTo(layer);
    }
  }, [visibleAirports, gateMarkers, skyMarkers, airportCode, primaryCodes, onSelectMarker]);

  const matchedAirport = selectedMarker?.airportCode
    ? visibleAirports.find((a) => a.iataCode === selectedMarker.airportCode) || null
    : null;

  return (
    <div className="relative rounded-xl overflow-hidden border border-[#1D2B44] bg-[#0D1422] w-full h-[560px]">
      <div ref={containerRef} className="w-full h-full z-0" />

      <div className="pointer-events-none absolute top-3 right-3 z-[400] px-2.5 py-1 rounded-md bg-[#070B14]/88 border border-[#1D2B44] text-[10px] font-mono text-[#91A0B5]">
        Interactive Open Map · No API key required
      </div>

      {selectedMarker && (
        <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-[340px] z-[500] rounded-xl bg-[#0B1220]/96 border border-[#2B3F63] p-4 shadow-xl backdrop-blur-md text-[#F4F7FC]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-mono text-[#00D9FF]">{selectedMarker.sourceLabel}</p>
              <h3 className="mt-0.5 text-sm font-display font-semibold text-[#F4F7FC] truncate">
                {selectedMarker.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onSelectMarker(null)}
              aria-label="Close marker details"
              className="w-6 h-6 rounded-md text-[#91A0B5] hover:text-[#F4F7FC] hover:bg-[#162338] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="mt-1.5 text-xs text-[#CBD6E6]">{selectedMarker.subtitle}</p>
          <p className="mt-1 text-[11px] font-mono text-[#91A0B5]">{selectedMarker.detail}</p>
          {matchedAirport && (
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onSelectAirport(matchedAirport.iataCode);
                  onFocusAirport(matchedAirport);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#00D9FF]/15 hover:bg-[#00D9FF]/25 border border-[#00D9FF]/50 text-[#00D9FF] text-xs font-medium cursor-pointer"
              >
                Focus &amp; Set Active Hub
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
