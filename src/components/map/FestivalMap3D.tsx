import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type StyleSpecification } from 'maplibre-gl';
import { motion } from 'motion/react';
import { Compass, Layers, LocateFixed } from 'lucide-react';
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
  currentGroupZoneId?: string;
  selectedZoneId?: string;
  routePreview?: ActiveRoutePreview;
  onSelectZone?: (zoneId: string) => void;
  className?: string;
  compact?: boolean;
}

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.32 };

function buildResortStyle(): StyleSpecification {
  return {
    version: 8,
    name: 'Solaria Coast 3D',
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png'],
        tileSize: 256,
        attribution: '&copy; OpenStreetMap contributors',
      },
      resortGround: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            // Black Sea shoreline polygon along eastern edge
            {
              type: 'Feature',
              properties: { surface: 'sea' },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [28.6494, 43.9595],
                    [28.656, 43.9595],
                    [28.656, 43.969],
                    [28.6502, 43.969],
                    [28.6494, 43.9595],
                  ],
                ],
              },
            },
            // Main festival resort deck footprint
            {
              type: 'Feature',
              properties: { surface: 'promenade' },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [28.6406, 43.9612],
                    [28.6493, 43.9612],
                    [28.6498, 43.9668],
                    [28.6412, 43.9668],
                    [28.6406, 43.9612],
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
        paint: { 'background-color': '#F2F4F7' },
      },
      {
        id: 'osm-tiles',
        type: 'raster',
        source: 'osm',
        paint: { 'raster-opacity': 0.72, 'raster-saturation': -0.25 },
      },
      {
        id: 'sea-water',
        type: 'fill',
        source: 'resortGround',
        filter: ['==', ['get', 'surface'], 'sea'],
        paint: { 'fill-color': '#DCE8F7', 'fill-opacity': 0.85 },
      },
      {
        id: 'resort-deck',
        type: 'fill',
        source: 'resortGround',
        filter: ['==', ['get', 'surface'], 'promenade'],
        paint: {
          'fill-color': '#FFFFFF',
          'fill-opacity': 0.68,
        },
      },
      {
        id: 'walkway-casing',
        type: 'line',
        source: 'walkways',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#CBD5E1',
          'line-width': 6,
          'line-opacity': 0.85,
        },
      },
      {
        id: 'walkway-inner',
        type: 'line',
        source: 'walkways',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#F8FAFC',
          'line-width': 3,
        },
      },
    ],
  };
}

export function FestivalMap3D({
  state,
  currentGroupZoneId,
  selectedZoneId,
  routePreview,
  onSelectZone,
  className,
  compact = false,
}: FestivalMap3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [is3D, setIs3D] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ZoneCategory>('all');

  // Compute live zone metadata (status label + semantic color)
  const zoneTelemetry = useMemo(() => {
    const map = new Map<
      string,
      { badgeText: string; statusColor: string; extrusionColor: string }
    >();

    for (const zone of state.zones) {
      const venue = state.venues.find((v) => v.zoneId === zone.id);
      const show = state.shows.find((s) => s.stageZoneId === zone.id);

      if (venue) {
        if (!venue.isOpen) {
          map.set(zone.id, {
            badgeText: 'Închis',
            statusColor: '#868E9C',
            extrusionColor: '#94A3B8',
          });
        } else if (venue.mode === 'slot') {
          const slots = state.slots.filter((s) => s.venueId === venue.id);
          const free = slots.reduce((acc, s) => acc + getSlotRemainingCapacity(state, s), 0);
          const total = slots.reduce((acc, s) => acc + s.capacity, 0);
          map.set(zone.id, {
            badgeText: free > 0 ? `${free}/${total} libere` : `Plin (${total}/${total})`,
            statusColor: free > 0 ? '#15803D' : '#DC2626',
            extrusionColor: free > 0 ? '#2F5BD3' : '#475569',
          });
        } else {
          map.set(zone.id, {
            badgeText: `${venue.openSeats} loc · ${venue.queueWaitMinutes}m coadă`,
            statusColor:
              venue.openSeats === 0
                ? '#DC2626'
                : venue.queueWaitMinutes > 20
                  ? '#B45309'
                  : '#15803D',
            extrusionColor:
              venue.openSeats === 0
                ? '#64748B'
                : venue.queueWaitMinutes > 20
                  ? '#D97706'
                  : '#0F766E',
          });
        }
      } else if (show) {
        const start = show.startMinutes + show.delayMinutes;
        map.set(zone.id, {
          badgeText: `${formatHHMM(start)} · ${show.artist.split(' ')[0]}`,
          statusColor: '#14161A',
          extrusionColor: '#1E293B',
        });
      } else {
        map.set(zone.id, {
          badgeText: 'Hub pietonal',
          statusColor: '#525866',
          extrusionColor: '#94A3B8',
        });
      }
    }

    return map;
  }, [state]);

  // Initialize MapLibre 3D instance
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: buildResortStyle(),
        center: [MAP_CENTER.lng, MAP_CENTER.lat],
        zoom: compact ? 15.65 : 15.85,
        pitch: 54,
        bearing: -22,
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
            'fill-extrusion-opacity': 0.88,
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
            'line-color': '#2F5BD3',
            'line-width': 10,
            'line-opacity': 0.2,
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
              '#14161A',
              '#2F5BD3',
            ],
            'line-width': 4,
            'line-dasharray': [2, 1.4],
          },
        });

        setMapReady(true);
      });

      map.on('error', () => {
        // Keep map operational even if external tiles fail offline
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
  }, [compact]);

  // Update 3D extruded polygons whenever zones or telemetry change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource('zones-3d') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    const visibleZones = state.zones.filter(
      (z) => categoryFilter === 'all' || z.category === categoryFilter,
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
            height: isSelected ? zone.heightMeters + 4 : zone.heightMeters,
            color: isSelected
              ? '#2F5BD3'
              : (info?.extrusionColor ?? zone.colorHex),
          },
          geometry: {
            type: 'Polygon',
            coordinates: [zone.footprint],
          },
        };
      }),
    });
  }, [categoryFilter, mapReady, selectedZoneId, state.zones, zoneTelemetry]);

  // Update route line overlay when routePreview changes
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
  }, [mapReady, routePreview, state.zones]);

  // Render crisp interactive floating HTML markers over each 3D building
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const visibleZones = state.zones.filter(
      (z) => categoryFilter === 'all' || z.category === categoryFilter,
    );

    for (const zone of visibleZones) {
      const info = zoneTelemetry.get(zone.id);
      const isSelected = selectedZoneId === zone.id;
      const isCurrentHere = currentGroupZoneId === zone.id;

      const el = document.createElement('button');
      el.type = 'button';
      el.className = [
        'group flex flex-col items-start rounded-lg border px-2.5 py-1.5 text-left shadow-md cursor-pointer transition-transform duration-150 active:scale-95',
        isSelected
          ? 'border-accent bg-ink text-white z-30 scale-105'
          : 'border-border-strong/90 bg-white/92 backdrop-blur-md text-ink hover:border-accent',
      ].join(' ');

      const topRow = document.createElement('div');
      topRow.className = 'flex items-center gap-1.5';

      const dot = document.createElement('span');
      dot.style.width = '7px';
      dot.style.height = '7px';
      dot.style.borderRadius = '9999px';
      dot.style.backgroundColor = isSelected ? '#60A5FA' : (info?.statusColor ?? '#2F5BD3');
      topRow.appendChild(dot);

      const title = document.createElement('span');
      title.className = 'text-[11px] font-semibold leading-none whitespace-nowrap';
      title.textContent = isCurrentHere ? `${zone.shortName} (Aici)` : zone.shortName;
      topRow.appendChild(title);

      const sub = document.createElement('span');
      sub.className = [
        'mt-1 font-mono text-[10px] leading-none tabular-nums whitespace-nowrap',
        isSelected ? 'text-white/80' : 'text-ink-secondary',
      ].join(' ');
      sub.textContent = info?.badgeText ?? '';

      el.appendChild(topRow);
      el.appendChild(sub);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectZone?.(zone.id);
        map.easeTo({
          center: [zone.coordinates.lng, zone.coordinates.lat],
          duration: 520,
        });
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([zone.coordinates.lng, zone.coordinates.lat])
        .addTo(map);

      markersRef.current.push(marker);
    }
  }, [
    categoryFilter,
    currentGroupZoneId,
    mapReady,
    onSelectZone,
    selectedZoneId,
    state.zones,
    zoneTelemetry,
  ]);

  const toggle3D = (next3D: boolean) => {
    setIs3D(next3D);
    mapRef.current?.easeTo({
      pitch: next3D ? 54 : 0,
      bearing: next3D ? -22 : 0,
      duration: 600,
    });
  };

  const resetCamera = () => {
    mapRef.current?.easeTo({
      center: [MAP_CENTER.lng, MAP_CENTER.lat],
      zoom: compact ? 15.65 : 15.85,
      pitch: is3D ? 54 : 0,
      bearing: is3D ? -22 : 0,
      duration: 550,
    });
  };

  const routeSummary = useMemo(() => {
    if (!routePreview) return null;
    const fromZ = state.zones.find((z) => z.id === routePreview.fromZoneId);
    const viaZ = state.zones.find((z) => z.id === routePreview.viaZoneId);
    const toZ = routePreview.toZoneId
      ? state.zones.find((z) => z.id === routePreview.toZoneId)
      : undefined;
    if (!fromZ || !viaZ) return null;
    const leg1 = getWalkMinutes(fromZ.id, viaZ.id, state.zones);
    const leg2 = toZ ? getWalkMinutes(viaZ.id, toZ.id, state.zones) : undefined;
    return { fromZ, viaZ, toZ, leg1, leg2 };
  }, [routePreview, state.zones]);

  const filterTabs: Array<{ id: 'all' | ZoneCategory; label: string }> = [
    { id: 'all', label: 'Toate' },
    { id: 'stage', label: 'Scene' },
    { id: 'booth', label: 'Standuri' },
    { id: 'restaurant', label: 'Restaurante' },
    { id: 'attraction', label: 'Atracții' },
  ];

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-border bg-surface-subtle shadow-sm',
        compact ? 'h-[320px]' : 'h-[430px] sm:h-[480px]',
        className,
      )}
    >
      {/* Top-Left Category Filter Bar */}
      <div className="translucent-pill absolute top-3 left-3 z-20 flex max-w-[calc(100%-125px)] items-center gap-0.5 overflow-x-auto rounded-lg border border-border/80 p-1 shadow-sm">
        {filterTabs.map((tab) => {
          const active = categoryFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={cn(
                'relative rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors',
                active ? 'text-ink' : 'text-ink-secondary hover:text-ink',
              )}
            >
              {active ? (
                <motion.span
                  layoutId="map-filter-pill"
                  transition={SPRING}
                  className="absolute inset-0 rounded-md bg-surface shadow-sm border border-border/70"
                />
              ) : null}
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Top-Right 3D / 2D Switcher & Recenter */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
        <div className="translucent-pill flex items-center rounded-lg border border-border/80 p-1 shadow-sm">
          {(['3D', '2D'] as const).map((mode) => {
            const active = (mode === '3D') === is3D;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => toggle3D(mode === '3D')}
                className={cn(
                  'relative rounded-md px-2 py-1 font-mono text-[11px] font-semibold cursor-pointer',
                  active ? 'text-ink' : 'text-ink-secondary hover:text-ink',
                )}
              >
                {active ? (
                  <motion.span
                    layoutId="map-dimension-pill"
                    transition={SPRING}
                    className="absolute inset-0 rounded-md bg-surface shadow-sm border border-border/70"
                  />
                ) : null}
                <span className="relative z-10">{mode}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={resetCamera}
          aria-label="Recenter festival map"
          className="translucent-pill inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/80 text-ink-secondary shadow-sm hover:text-ink active:scale-95 transition-transform cursor-pointer"
        >
          <LocateFixed className="h-3.5 w-3.5" strokeWidth={1.85} />
        </button>
      </div>

      {/* Bottom Floating Route Telemetry Pill */}
      {routeSummary ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING}
          className="translucent-pill absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/90 px-3 py-2 text-xs shadow-md sm:right-auto"
        >
          <div className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
            <Compass className="h-3.5 w-3.5 text-accent" strokeWidth={1.85} />
            <span>{routeSummary.fromZ.shortName}</span>
            <span className="font-mono text-[11px] text-accent">
              → {routeSummary.leg1}m →
            </span>
            <span className="font-semibold text-accent">{routeSummary.viaZ.shortName}</span>
            {routeSummary.toZ && routeSummary.leg2 !== undefined ? (
              <>
                <span className="font-mono text-[11px] text-ink-secondary">
                  → {routeSummary.leg2}m →
                </span>
                <span>{routeSummary.toZ.shortName}</span>
              </>
            ) : null}
          </div>
        </motion.div>
      ) : (
        <div className="translucent-pill pointer-events-none absolute bottom-3 left-3 z-20 hidden items-center gap-1.5 rounded-md border border-border/80 px-2.5 py-1 text-[11px] text-ink-secondary sm:inline-flex">
          <Layers className="h-3 w-3 text-accent" strokeWidth={1.85} />
          <span>Solaria Coast Resort (Costinești–Tuzla) · Click pe o locație pentru detalii</span>
        </div>
      )}

      {webglFallback ? (
        <div className="flex h-full flex-col justify-center gap-3 p-6">
          <p className="text-sm font-semibold text-ink">Solaria Coast Zones</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {state.zones.map((zone) => {
              const info = zoneTelemetry.get(zone.id);
              return (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => onSelectZone?.(zone.id)}
                  className={cn(
                    'rounded-md border p-2.5 text-left text-xs cursor-pointer',
                    selectedZoneId === zone.id
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-border bg-surface text-ink',
                  )}
                >
                  <p className="font-semibold">{zone.shortName}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-ink-secondary">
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
