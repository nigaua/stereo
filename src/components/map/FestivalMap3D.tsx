import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import { LocateFixed } from 'lucide-react';
import {
  formatHHMM,
  getWalkMinutes,
  MAP_CENTER,
  WALKWAY_PATHS,
} from '@/data/festivalMapGeo';
import { getSlotRemainingCapacity } from '@/engine/routingSolver';
import type { FestivalState, ZoneCategory } from '@/types/festival';
import { cn } from '@/lib/cn';

export interface ActiveRoutePreview {
  fromZoneId: string;
  viaZoneId: string;
  toZoneId?: string;
}

export interface FestivalMap3DProps {
  state: FestivalState;
  theme?: 'night' | 'light';
  fullScreen?: boolean;
  currentGroupZoneId?: string;
  selectedZoneId?: string;
  categoryFilter?: 'all' | ZoneCategory;
  routePreview?: ActiveRoutePreview;
  onSelectZone?: (zoneId: string) => void;
  className?: string;
  compact?: boolean;
}

function buildResortStyle(theme: 'night' | 'light'): StyleSpecification {
  const isNight = theme === 'night';
  return {
    version: 8,
    name: isNight ? 'Solaria Night Festival 3D' : 'Solaria Operations 3D',
    sources: {
      osm: {
        type: 'raster',
        tiles: [
          isNight
            ? 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'
            : 'https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
        ],
        tileSize: 256,
        attribution: '&copy; OpenStreetMap',
      },
      resortGround: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { surface: 'sea' },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [28.6494, 43.9595],
                    [28.657, 43.9595],
                    [28.657, 43.9695],
                    [28.6502, 43.9695],
                    [28.6494, 43.9595],
                  ],
                ],
              },
            },
            {
              type: 'Feature',
              properties: { surface: 'promenade' },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [28.6404, 43.961],
                    [28.6493, 43.961],
                    [28.6499, 43.9669],
                    [28.641, 43.9669],
                    [28.6404, 43.961],
                  ],
                ],
              },
            },
          ],
        },
      },
      walkways: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: WALKWAY_PATHS.map((coords) => ({
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: coords,
            },
          })),
        },
      },
    },
    layers: [
      {
        id: 'base-background',
        type: 'background',
        paint: { 'background-color': isNight ? '#07090F' : '#F2F4F7' },
      },
      {
        id: 'osm-tiles',
        type: 'raster',
        source: 'osm',
        paint: {
          'raster-opacity': isNight ? 0.62 : 0.72,
          'raster-saturation': -0.35,
        },
      },
      {
        id: 'sea-water',
        type: 'fill',
        source: 'resortGround',
        filter: ['==', ['get', 'surface'], 'sea'],
        paint: {
          'fill-color': isNight ? '#050B18' : '#DCE8F7',
          'fill-opacity': 0.92,
        },
      },
      {
        id: 'resort-deck',
        type: 'fill',
        source: 'resortGround',
        filter: ['==', ['get', 'surface'], 'promenade'],
        paint: {
          'fill-color': isNight ? '#0E1322' : '#FFFFFF',
          'fill-opacity': isNight ? 0.8 : 0.68,
        },
      },
      {
        id: 'walkway-casing',
        type: 'line',
        source: 'walkways',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isNight ? '#1E293B' : '#CBD5E1',
          'line-width': 8,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'walkway-inner',
        type: 'line',
        source: 'walkways',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': isNight ? '#334155' : '#F8FAFC',
          'line-width': 3,
        },
      },
    ],
  };
}

export function FestivalMap3D({
  state,
  theme = 'night',
  fullScreen = false,
  currentGroupZoneId,
  selectedZoneId,
  categoryFilter = 'all',
  routePreview,
  onSelectZone,
  className,
  compact = false,
}: FestivalMap3DProps) {
  const isNight = theme === 'night';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [is3D, setIs3D] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);

  const zoneTelemetry = useMemo(() => {
    const map = new Map<
      string,
      { badgeText: string; dotColor: string; extrusionColor: string }
    >();

    for (const zone of state.zones) {
      const venue = state.venues.find((v) => v.zoneId === zone.id);
      const show = state.shows.find((s) => s.stageZoneId === zone.id);
      const walkMin = currentGroupZoneId
        ? getWalkMinutes(currentGroupZoneId, zone.id, state.zones)
        : undefined;
      const walkPrefix = walkMin && walkMin > 0 ? `${walkMin}m · ` : '';

      if (venue) {
        if (!venue.isOpen) {
          map.set(zone.id, {
            badgeText: 'Închis',
            dotColor: '#64748B',
            extrusionColor: isNight ? '#1E2434' : '#94A3B8',
          });
        } else if (venue.mode === 'slot') {
          const slots = state.slots.filter((s) => s.venueId === venue.id);
          const free = slots.reduce((acc, s) => acc + getSlotRemainingCapacity(state, s), 0);
          map.set(zone.id, {
            badgeText: free > 0 ? `${walkPrefix}${free} locuri` : `${walkPrefix}Plin`,
            dotColor: free > 0 ? '#10B981' : '#F59E0B',
            extrusionColor:
              free > 0
                ? isNight
                  ? '#2563EB'
                  : '#2F5BD3'
                : isNight
                  ? '#283147'
                  : '#475569',
          });
        } else {
          map.set(zone.id, {
            badgeText:
              venue.openSeats > 0
                ? `${walkPrefix}${venue.queueWaitMinutes}m coadă`
                : `${walkPrefix}Plin`,
            dotColor:
              venue.openSeats === 0
                ? '#EF4444'
                : venue.queueWaitMinutes > 20
                  ? '#F59E0B'
                  : '#10B981',
            extrusionColor:
              venue.openSeats === 0
                ? '#262E42'
                : venue.queueWaitMinutes > 20
                  ? '#B45309'
                  : '#0D9488',
          });
        }
      } else if (show) {
        const start = show.startMinutes + show.delayMinutes;
        map.set(zone.id, {
          badgeText: `${formatHHMM(start)} · ${show.artist.split(' ')[0]}`,
          dotColor: '#F59E0B',
          extrusionColor: isNight ? '#312546' : '#1E293B',
        });
      } else {
        map.set(zone.id, {
          badgeText: walkMin ? `${walkMin}m pe jos` : 'Promenadă',
          dotColor: '#3B82F6',
          extrusionColor: isNight ? '#1D2537' : '#94A3B8',
        });
      }
    }

    return map;
  }, [currentGroupZoneId, isNight, state]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenterZone = currentGroupZoneId
      ? state.zones.find((z) => z.id === currentGroupZoneId)
      : undefined;

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: buildResortStyle(theme),
        center: initialCenterZone
          ? [initialCenterZone.coordinates.lng, initialCenterZone.coordinates.lat - 0.0007]
          : [MAP_CENTER.lng, MAP_CENTER.lat],
        zoom: fullScreen ? 15.9 : compact ? 15.6 : 15.8,
        pitch: 56,
        bearing: -20,
        maxZoom: 18.5,
        minZoom: 14.2,
      });

      mapRef.current = map;

      map.on('load', () => {
        map.addSource('zones-3d', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });

        map.addLayer({
          id: 'zones-3d-extrusion',
          type: 'fill-extrusion',
          source: 'zones-3d',
          paint: {
            'fill-extrusion-color': ['get', 'color'],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': isNight ? 0.92 : 0.88,
          },
        });

        map.addSource('active-route', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });

        map.addLayer({
          id: 'active-route-halo',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': [
              'case',
              ['==', ['get', 'leg'], 'onward'],
              '#F59E0B',
              '#3B82F6',
            ],
            'line-width': 13,
            'line-opacity': isNight ? 0.28 : 0.2,
          },
        });

        map.addLayer({
          id: 'active-route-line',
          type: 'line',
          source: 'active-route',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': [
              'case',
              ['==', ['get', 'leg'], 'onward'],
              isNight ? '#FBBF24' : '#14161A',
              isNight ? '#60A5FA' : '#2F5BD3',
            ],
            'line-width': 4,
            'line-dasharray': [2, 1.3],
          },
        });

        setMapReady(true);
      });

      map.on('error', () => {
        // Resilient offline GeoJSON layers still render
      });
    } catch {
      setWebglFallback(true);
    }

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, fullScreen, theme]);

  // Update 3D extruded footprints
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource('zones-3d') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    const visibleZones = state.zones.filter(
      (z) =>
        categoryFilter === 'all' ||
        z.category === categoryFilter ||
        z.id === currentGroupZoneId ||
        z.id === routePreview?.toZoneId,
    );

    source.setData({
      type: 'FeatureCollection',
      features: visibleZones.map((zone) => {
        const info = zoneTelemetry.get(zone.id);
        const isSelected = selectedZoneId === zone.id;
        return {
          type: 'Feature',
          properties: {
            id: zone.id,
            name: zone.shortName,
            height: isSelected ? zone.heightMeters + 5 : zone.heightMeters,
            color: isSelected
              ? '#3B82F6'
              : (info?.extrusionColor ?? zone.colorHex),
          },
          geometry: {
            type: 'Polygon',
            coordinates: [zone.footprint],
          },
        };
      }),
    });
  }, [
    categoryFilter,
    currentGroupZoneId,
    mapReady,
    routePreview?.toZoneId,
    selectedZoneId,
    state.zones,
    zoneTelemetry,
  ]);

  // Update route lines & gently frame the selected venue
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    if (!routePreview) {
      source.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const fromZ = state.zones.find((z) => z.id === routePreview.fromZoneId);
    const viaZ = state.zones.find((z) => z.id === routePreview.viaZoneId);
    const toZ = routePreview.toZoneId
      ? state.zones.find((z) => z.id === routePreview.toZoneId)
      : undefined;

    const features: GeoJSON.Feature[] = [];
    if (fromZ && viaZ) {
      features.push({
        type: 'Feature',
        properties: { leg: 'to-venue' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [fromZ.coordinates.lng, fromZ.coordinates.lat],
            [viaZ.coordinates.lng, viaZ.coordinates.lat],
          ],
        },
      });
    }
    if (viaZ && toZ) {
      features.push({
        type: 'Feature',
        properties: { leg: 'onward' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [viaZ.coordinates.lng, viaZ.coordinates.lat],
            [toZ.coordinates.lng, toZ.coordinates.lat],
          ],
        },
      });
    }

    source.setData({ type: 'FeatureCollection', features });

    if (viaZ && fullScreen) {
      // Offset latitude slightly south so venue renders cleanly in the upper visible map half above the mobile bottom sheet
      const isMobile = window.innerWidth < 768;
      map.easeTo({
        center: [
          viaZ.coordinates.lng,
          isMobile ? viaZ.coordinates.lat - 0.0011 : viaZ.coordinates.lat,
        ],
        duration: 580,
      });
    }
  }, [fullScreen, mapReady, routePreview, state.zones]);

  // Render floating festival pins & pulsing totem beacon
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const visibleZones = state.zones.filter(
      (z) =>
        categoryFilter === 'all' ||
        z.category === categoryFilter ||
        z.id === currentGroupZoneId ||
        z.id === routePreview?.toZoneId,
    );

    for (const zone of visibleZones) {
      const info = zoneTelemetry.get(zone.id);
      const isSelected = selectedZoneId === zone.id;
      const isCurrentHere = currentGroupZoneId === zone.id;

      const el = document.createElement('button');
      el.type = 'button';

      if (isNight) {
        el.className = [
          'flex flex-col items-start rounded-xl border px-2.5 py-1.5 text-left shadow-lg cursor-pointer transition-transform duration-150 active:scale-95',
          isSelected
            ? 'border-[#60A5FA] bg-[#1E3A8A]/95 text-white z-30 scale-105'
            : isCurrentHere
              ? 'border-[#3B82F6] bg-[#0F172A]/95 text-white z-20'
              : 'border-white/15 bg-[#0E121D]/88 backdrop-blur-md text-[#F8FAFC] hover:border-white/30',
        ].join(' ');
      } else {
        el.className = [
          'flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left shadow-md cursor-pointer transition-transform duration-150 active:scale-95',
          isSelected
            ? 'border-accent bg-ink text-white z-30 scale-105'
            : 'border-border-strong/90 bg-white/92 backdrop-blur-md text-ink hover:border-accent',
        ].join(' ');
      }

      const topRow = document.createElement('div');
      topRow.className = 'flex items-center gap-1.5';

      const dot = document.createElement('span');
      dot.style.width = '7px';
      dot.style.height = '7px';
      dot.style.borderRadius = '9999px';
      dot.style.backgroundColor = isCurrentHere
        ? '#3B82F6'
        : isSelected
          ? '#93C5FD'
          : (info?.dotColor ?? '#3B82F6');
      if (isCurrentHere) {
        dot.style.boxShadow = '0 0 0 4px rgba(59, 130, 246, 0.32)';
      }
      topRow.appendChild(dot);

      const title = document.createElement('span');
      title.className = 'text-[11px] font-semibold leading-none whitespace-nowrap';
      title.textContent = isCurrentHere ? `Ești aici · ${zone.shortName}` : zone.shortName;
      topRow.appendChild(title);

      const sub = document.createElement('span');
      sub.className = [
        'mt-1 font-mono text-[10px] leading-none tabular-nums whitespace-nowrap',
        isNight ? 'text-[#94A3B8]' : isSelected ? 'text-white/80' : 'text-ink-secondary',
      ].join(' ');
      sub.textContent = info?.badgeText ?? '';

      el.appendChild(topRow);
      el.appendChild(sub);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectZone?.(zone.id);
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([zone.coordinates.lng, zone.coordinates.lat])
        .addTo(map);

      markersRef.current.push(marker);
    }
  }, [
    categoryFilter,
    currentGroupZoneId,
    isNight,
    mapReady,
    onSelectZone,
    routePreview?.toZoneId,
    selectedZoneId,
    state.zones,
    zoneTelemetry,
  ]);

  const toggle3D = () => {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({
      pitch: next ? 56 : 0,
      bearing: next ? -20 : 0,
      duration: 550,
    });
  };

  const resetCamera = () => {
    const focusZone = currentGroupZoneId
      ? state.zones.find((z) => z.id === currentGroupZoneId)
      : undefined;
    mapRef.current?.easeTo({
      center: focusZone
        ? [focusZone.coordinates.lng, focusZone.coordinates.lat - (fullScreen ? 0.0009 : 0)]
        : [MAP_CENTER.lng, MAP_CENTER.lat],
      zoom: fullScreen ? 15.9 : compact ? 15.6 : 15.8,
      pitch: is3D ? 56 : 0,
      bearing: is3D ? -20 : 0,
      duration: 550,
    });
  };

  return (
    <div
      className={cn(
        'relative overflow-hidden',
        fullScreen
          ? 'h-dvh w-full bg-night-bg'
          : cn(
              'rounded-xl border border-border bg-surface-subtle shadow-sm',
              compact ? 'h-[320px]' : 'h-[440px]',
            ),
        className,
      )}
    >
      {/* Discreet Floating Camera Controls (3D/2D + Recenter) */}
      <div
        className={cn(
          'absolute right-3 z-20 flex flex-col gap-2',
          fullScreen ? 'top-20' : 'top-3',
        )}
      >
        <button
          type="button"
          onClick={toggle3D}
          className={cn(
            'inline-flex h-10 w-10 items-center justify-center rounded-full border font-mono text-xs font-semibold shadow-lg transition-transform active:scale-95 cursor-pointer',
            isNight
              ? 'night-pill text-night-ink'
              : 'translucent-pill border-border text-ink',
          )}
        >
          {is3D ? '3D' : '2D'}
        </button>

        <button
          type="button"
          onClick={resetCamera}
          aria-label="Centrează pe poziția ta"
          className={cn(
            'inline-flex h-10 w-10 items-center justify-center rounded-full border shadow-lg transition-transform active:scale-95 cursor-pointer',
            isNight
              ? 'night-pill text-night-ink'
              : 'translucent-pill border-border text-ink',
          )}
        >
          <LocateFixed className="h-4 w-4" strokeWidth={1.85} />
        </button>
      </div>

      {webglFallback ? (
        <div
          className={cn(
            'flex h-full flex-col justify-center gap-3 p-6',
            isNight ? 'bg-night-bg text-night-ink' : 'bg-canvas text-ink',
          )}
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {state.zones.map((zone) => {
              const info = zoneTelemetry.get(zone.id);
              return (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => onSelectZone?.(zone.id)}
                  className="night-card rounded-xl p-3 text-left text-xs cursor-pointer"
                >
                  <p className="font-semibold text-night-ink">{zone.shortName}</p>
                  <p className="mt-1 font-mono text-[11px] text-night-secondary">
                    {info?.badgeText}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div ref={containerRef} className="h-full w-full" />
      )}
    </div>
  );
}
