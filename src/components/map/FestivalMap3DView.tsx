import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Minus, Plus, RotateCcw } from 'lucide-react';
import {
  ALL_STAGE_ANCHORS,
  CATEGORY_META,
  ENTRY_QR_ANCHOR,
  STAGE_ANCHORS,
  type MapAnchorPoint,
  type MapCoordinate,
  type VenueCategoryFilter,
  type VenueItem,
} from '@/data/mockVenues';
import type {
  ActiveWindowContext,
  RankedVenueResult,
} from '@/utils/activityCalculator';
import { cn } from '@/lib/cn';

const GROUND_W = 400;
const GROUND_H = 340;
const DEFAULT_CAMERA = { pitch: 54, bearing: -18, zoom: 0.74 };

function toPx(coords: MapCoordinate): { left: number; top: number } {
  return {
    left: (coords.x / 100) * GROUND_W,
    top: (coords.y / 100) * GROUND_H,
  };
}

/** Smoothly bends walking routes slightly toward central promenade for natural campus pathing */
function buildWalkCurvePath(from: MapCoordinate, to: MapCoordinate): string {
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  const cx = midX + (50 - midX) * 0.22;
  const cy = midY + (58 - midY) * 0.22;
  return `M ${from.x} ${from.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to.x} ${to.y}`;
}

interface PrismFacesProps {
  w: number;
  d: number;
  h: number;
  topColor: string;
  frontColor: string;
  sideColor: string;
  glowColor?: string;
  highlighted?: boolean;
  dimmed?: boolean;
}

function ExtrudedPrism({
  w,
  d,
  h,
  topColor,
  frontColor,
  sideColor,
  glowColor,
  highlighted = false,
  dimmed = false,
}: PrismFacesProps) {
  const effectiveH = highlighted ? h + 8 : h;
  const borderColor = highlighted
    ? 'rgba(255,255,255,0.65)'
    : 'rgba(255,255,255,0.16)';

  return (
    <div
      style={{
        transformStyle: 'preserve-3d',
        pointerEvents: 'none',
        opacity: dimmed ? 0.24 : 1,
        transition: 'opacity 220ms ease',
      }}
    >
      {/* Ground Shadow */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: w + 10,
          height: d + 10,
          left: -(w + 10) / 2,
          top: -(d + 10) / 2,
          borderRadius: 6,
          background:
            highlighted && glowColor
              ? `radial-gradient(circle, ${glowColor}66 0%, rgba(0,0,0,0.55) 70%)`
              : 'rgba(0, 0, 0, 0.52)',
          filter: highlighted ? 'blur(5px)' : 'blur(3px)',
          transform: 'translateZ(0.5px)',
        }}
      />

      {/* South (Front) Wall */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: w,
          height: effectiveH,
          backgroundColor: frontColor,
          border: `1px solid ${borderColor}`,
          transformOrigin: '0 0',
          transform: `translate3d(${-w / 2}px, ${d / 2}px, ${effectiveH}px) rotateX(-90deg)`,
          transition: 'height 220ms ease, transform 220ms ease',
        }}
      />

      {/* North (Back) Wall */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: w,
          height: effectiveH,
          backgroundColor: sideColor,
          border: `1px solid ${borderColor}`,
          transformOrigin: '0 0',
          transform: `translate3d(${-w / 2}px, ${-d / 2}px, ${effectiveH}px) rotateX(-90deg)`,
          transition: 'height 220ms ease, transform 220ms ease',
        }}
      />

      {/* East (Right) Wall */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: d,
          height: effectiveH,
          backgroundColor: sideColor,
          border: `1px solid ${borderColor}`,
          transformOrigin: '0 0',
          transform: `translate3d(${w / 2}px, ${-d / 2}px, ${effectiveH}px) rotateZ(90deg) rotateX(-90deg)`,
          transition: 'height 220ms ease, transform 220ms ease',
        }}
      />

      {/* West (Left) Wall */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: d,
          height: effectiveH,
          backgroundColor: frontColor,
          border: `1px solid ${borderColor}`,
          transformOrigin: '0 0',
          transform: `translate3d(${-w / 2}px, ${-d / 2}px, ${effectiveH}px) rotateZ(90deg) rotateX(-90deg)`,
          transition: 'height 220ms ease, transform 220ms ease',
        }}
      />

      {/* Roof (Top Face) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: w,
          height: d,
          backgroundColor: topColor,
          border: `1px solid ${borderColor}`,
          boxShadow:
            highlighted && glowColor
              ? `0 0 20px ${glowColor}99, inset 0 1px 0 rgba(255,255,255,0.4)`
              : 'inset 0 1px 0 rgba(255,255,255,0.22)',
          transform: `translate3d(${-w / 2}px, ${-d / 2}px, ${effectiveH}px)`,
          transition: 'transform 220ms ease, box-shadow 220ms ease',
        }}
      />
    </div>
  );
}

export interface FestivalMap3DViewProps {
  allVenues: VenueItem[];
  rankedVenues: RankedVenueResult[];
  activeCategory: VenueCategoryFilter;
  startPoint: MapAnchorPoint;
  selectedVenueId: string | null;
  lockedVenueId: string | null;
  windowContext: ActiveWindowContext | null;
  onSelectVenue: (venueId: string) => void;
}

export function FestivalMap3DView({
  allVenues,
  rankedVenues,
  activeCategory,
  startPoint,
  selectedVenueId,
  lockedVenueId,
  windowContext,
  onSelectVenue,
}: FestivalMap3DViewProps) {
  const [camera, setCamera] = useState(DEFAULT_CAMERA);
  const [autoOrbit, setAutoOrbit] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startBearing: number;
    startPitch: number;
    moved: boolean;
  } | null>(null);

  // Smooth gentle auto-orbit mode when toggled
  useEffect(() => {
    if (!autoOrbit) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(48, now - lastTs);
      lastTs = now;
      setCamera((prev) => ({
        ...prev,
        bearing: prev.bearing + dt * 0.018,
      }));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [autoOrbit]);

  const rankedById = useMemo(() => {
    const map = new Map<string, RankedVenueResult>();
    for (const r of rankedVenues) {
      map.set(r.venue.id, r);
    }
    return map;
  }, [rankedVenues]);

  const selectedRanked = selectedVenueId
    ? rankedById.get(selectedVenueId) ?? null
    : null;
  const selectedVenue = selectedRanked?.venue ?? null;
  const nextStageAnchor = windowContext
    ? STAGE_ANCHORS[windowContext.toStage]
    : null;

  const primaryPathD = selectedVenue
    ? buildWalkCurvePath(startPoint.coords, selectedVenue.coords)
    : null;

  const onwardPathD =
    selectedVenue && nextStageAnchor
      ? buildWalkCurvePath(selectedVenue.coords, nextStageAnchor.coords)
      : null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    setAutoOrbit(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startBearing: camera.bearing,
      startPitch: camera.pitch,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    setCamera((prev) => ({
      ...prev,
      bearing: drag.startBearing + dx * 0.35,
      pitch: Math.max(32, Math.min(68, drag.startPitch - dy * 0.25)),
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    }
  };

  const resetCamera = () => {
    setAutoOrbit(false);
    setCamera(DEFAULT_CAMERA);
  };

  const adjustZoom = (delta: number) => {
    setCamera((prev) => ({
      ...prev,
      zoom: Math.max(0.66, Math.min(1.22, Number((prev.zoom + delta).toFixed(2)))),
    }));
  };

  const billboardInverse = `rotateZ(${-camera.bearing}deg) rotateX(${-camera.pitch}deg)`;
  const startPos = toPx(startPoint.coords);
  const entryPos = toPx(ENTRY_QR_ANCHOR.coords);

  return (
    <section
      aria-label="Hartă interactivă 3D NIBIRU"
      className="relative h-[43dvh] min-h-[305px] max-h-[410px] w-full overflow-hidden rounded-3xl border border-white/12 bg-[#070B14] select-none touch-none shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Subtle Coastal Horizon Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_78%_14%,rgba(14,165,233,0.16),transparent_45%),radial-gradient(circle_at_50%_92%,rgba(16,185,129,0.12),transparent_48%)]"
      />

      {/* Interactive 3D Perspective Stage */}
      <div
        className="absolute inset-0 flex items-center justify-center cursor-grab active:cursor-grabbing"
        style={{ perspective: '980px' }}
      >
        <div
          style={{
            position: 'relative',
            width: GROUND_W,
            height: GROUND_H,
            transformStyle: 'preserve-3d',
            transform: `translate3d(0px, 16px, 0px) scale(${camera.zoom}) rotateX(${camera.pitch}deg) rotateZ(${camera.bearing}deg)`,
            transition: dragRef.current?.active
              ? 'none'
              : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* Base Extruded Coastal Grounds Slab */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-[26px] border border-white/15 bg-[#0D1322]"
            style={{
              boxShadow:
                '0 22px 46px rgba(0, 0, 0, 0.78), inset 0 0 36px rgba(15, 23, 42, 0.9)',
            }}
          />

          {/* Ground-Plane Coastal Map & Animated Route Lines */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full rounded-[26px]"
            style={{ transform: 'translateZ(1.5px)' }}
          >
            {/* Coastal Black Sea Strip along top-right edge */}
            <path
              d="M 62 0 L 100 0 L 100 40 Q 86 24 62 0 Z"
              fill="rgba(14, 165, 233, 0.14)"
            />

            {/* Main Pedestrian Promenades connecting Gate, Hub, Stages */}
            <g
              stroke="rgba(148, 163, 184, 0.18)"
              strokeWidth="1.8"
              strokeLinecap="round"
              fill="none"
            >
              <path d="M 50 91 L 50 58 L 80 14" />
              <path d="M 50 58 L 18 18" />
              <path d="M 50 58 L 84 74" />
              <path d="M 18 52 Q 50 62 78 54" />
              <path d="M 24 34 L 74 34" />
            </g>

            {/* Central Plaza Ring */}
            <circle
              cx="50"
              cy="56"
              r="7.5"
              fill="rgba(59, 130, 246, 0.08)"
              stroke="rgba(148, 163, 184, 0.22)"
              strokeWidth="0.6"
            />

            {/* Secondary Onward Route: Selected Venue -> Next Concert Stage */}
            {onwardPathD ? (
              <path
                d={onwardPathD}
                fill="none"
                stroke={
                  selectedRanked?.fitsInWindow ? '#10B981' : '#F59E0B'
                }
                strokeWidth="1.25"
                strokeDasharray="2.4 2.4"
                strokeLinecap="round"
                opacity="0.88"
              />
            ) : null}

            {/* Primary Glowing Animated Route: Start Point -> Selected Venue */}
            {primaryPathD ? (
              <>
                <path
                  d={primaryPathD}
                  fill="none"
                  stroke={lockedVenueId === selectedVenue?.id ? '#10B981' : '#38BDF8'}
                  strokeWidth="3.6"
                  strokeLinecap="round"
                  opacity="0.28"
                />
                <path
                  d={primaryPathD}
                  fill="none"
                  stroke={lockedVenueId === selectedVenue?.id ? '#34D399' : '#38BDF8'}
                  strokeWidth="1.5"
                  strokeDasharray="4 2.4"
                  strokeLinecap="round"
                  className="animate-route-flow"
                />
              </>
            ) : null}
          </svg>

          {/* Pulsing Start Pin (Default: ENTRY_QR, or active Stage if toggled) */}
          <div
            style={{
              position: 'absolute',
              left: startPos.left,
              top: startPos.top,
              transformStyle: 'preserve-3d',
              transform: 'translateZ(2px)',
              pointerEvents: 'none',
            }}
          >
            <span
              aria-hidden="true"
              className="animate-pin-radar absolute left-0 top-0 h-8 w-8 rounded-full border-2 border-cyan-400 bg-cyan-400/20"
            />
            <span
              aria-hidden="true"
              className="absolute left-0 top-0 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-cyan-400 shadow-[0_0_14px_#22D3EE]"
            />
          </div>

          {/* Entrance Gate Arch 3D Block (ENTRY_QR) */}
          <div
            style={{
              position: 'absolute',
              left: entryPos.left,
              top: entryPos.top,
              transformStyle: 'preserve-3d',
            }}
          >
            <ExtrudedPrism
              w={42}
              d={14}
              h={ENTRY_QR_ANCHOR.heightPx}
              topColor="#06B6D4"
              frontColor="#0E7490"
              sideColor="#155E75"
              glowColor="#22D3EE"
              highlighted={startPoint.id === 'ENTRY_QR'}
            />
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `translate3d(0px, 14px, 12px) ${billboardInverse} translate3d(-50%, 0%, 0px)`,
                pointerEvents: 'none',
              }}
            >
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-cyan-300/60 bg-[#071D26]/95 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-200 shadow-lg">
                📍 Intrarea Principală (QR)
              </span>
            </div>
          </div>

          {/* 3 Extruded Festival Stages */}
          {ALL_STAGE_ANCHORS.map((stage) => {
            const pos = toPx(stage.coords);
            const isNextTarget = windowContext?.toStage === stage.id;
            const isStartStage = startPoint.id === stage.id;
            const palette =
              stage.id === 'Main Stage'
                ? { top: '#F59E0B', front: '#B45309', side: '#78350F', pill: 'border-amber-400/50 text-amber-200' }
                : stage.id === 'Side Stage'
                  ? { top: '#38BDF8', front: '#0369A1', side: '#0C4A6E', pill: 'border-sky-400/50 text-sky-200' }
                  : { top: '#10B981', front: '#047857', side: '#064E3B', pill: 'border-emerald-400/50 text-emerald-200' };

            return (
              <div
                key={stage.id}
                style={{
                  position: 'absolute',
                  left: pos.left,
                  top: pos.top,
                  transformStyle: 'preserve-3d',
                }}
              >
                <ExtrudedPrism
                  w={stage.id === 'Main Stage' ? 54 : 42}
                  d={stage.id === 'Main Stage' ? 30 : 24}
                  h={stage.heightPx}
                  topColor={palette.top}
                  frontColor={palette.front}
                  sideColor={palette.side}
                  glowColor={palette.top}
                  highlighted={isNextTarget || isStartStage}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    transform: `translate3d(0px, 0px, ${stage.heightPx + 12}px) ${billboardInverse} translate3d(-50%, -100%, 0px)`,
                    pointerEvents: 'none',
                  }}
                >
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 whitespace-nowrap rounded-lg border bg-[#0A0F1C]/92 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide shadow-md',
                      palette.pill,
                      isNextTarget && 'ring-1 ring-white/50',
                    )}
                  >
                    {stage.shortLabel}
                    {isNextTarget ? ' • NEXT' : ''}
                  </span>
                </div>
              </div>
            );
          })}

          {/* 10 Extruded Interactive Venue Buildings */}
          {allVenues.map((venue) => {
            const pos = toPx(venue.coords);
            const cat = CATEGORY_META[venue.category];
            const ranked = rankedById.get(venue.id);
            const matchesFilter =
              activeCategory === 'all' || venue.category === activeCategory;
            const isSelected = selectedVenueId === venue.id;
            const isLocked = lockedVenueId === venue.id;
            const showBadge =
              matchesFilter &&
              ranked &&
              (isSelected || ranked.rank <= 4 || activeCategory !== 'all');

            return (
              <div
                key={venue.id}
                style={{
                  position: 'absolute',
                  left: pos.left,
                  top: pos.top,
                  transformStyle: 'preserve-3d',
                  zIndex: isSelected ? 40 : matchesFilter ? 20 : 5,
                }}
              >
                <ExtrudedPrism
                  w={venue.widthPx}
                  d={venue.depthPx}
                  h={venue.heightPx}
                  topColor={cat.topHex}
                  frontColor={cat.frontHex}
                  sideColor={cat.sideHex}
                  glowColor={isLocked ? '#10B981' : cat.accentHex}
                  highlighted={isSelected || isLocked}
                  dimmed={!matchesFilter}
                />

                {/* Interactive Hit Target & Floating Billboard Badge */}
                <button
                  type="button"
                  id={`map-venue-pin-${venue.id}`}
                  aria-label={`${venue.name}${ranked ? ` — gata în ${ranked.totalCompletionMinutes} min` : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectVenue(venue.id);
                  }}
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    transform: `translate3d(0px, 0px, ${(isSelected ? venue.heightPx + 8 : venue.heightPx) + 14}px) ${billboardInverse} translate3d(-50%, -100%, 0px)`,
                  }}
                  className={cn(
                    'group cursor-pointer focus:outline-none',
                    !matchesFilter && 'opacity-30 hover:opacity-75',
                  )}
                >
                  {showBadge && ranked ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums shadow-lg transition-transform active:scale-95',
                        isLocked
                          ? 'border-emerald-300 bg-emerald-600 text-white shadow-[0_0_18px_rgba(16,185,129,0.75)]'
                          : isSelected
                            ? 'border-white bg-night-cobalt text-white scale-110 shadow-[0_0_20px_rgba(59,130,246,0.85)]'
                            : !ranked.fitsInWindow
                              ? 'border-amber-400/50 bg-[#1B130B]/95 text-amber-200'
                              : 'border-white/25 bg-[#0D1424]/95 text-white hover:border-white/60',
                      )}
                    >
                      <span>#{ranked.rank}</span>
                      <span className="opacity-60">•</span>
                      <span>{ranked.totalCompletionMinutes} min</span>
                    </span>
                  ) : (
                    <span
                      className="inline-block h-4 w-4 rounded-full border-2 border-white/60 shadow-md"
                      style={{ backgroundColor: cat.accentHex }}
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top-Left Live Route Legend Overlay */}
      {selectedRanked ? (
        <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 max-w-[54%] rounded-xl border border-white/12 bg-[#0A0F1D]/92 px-2.5 py-1.5 backdrop-blur-md">
          <p className="truncate text-[11px] font-semibold text-white">
            #{selectedRanked.rank} {selectedRanked.venue.name}
          </p>
          <p className="truncate font-mono text-[10px] text-cyan-300 tabular-nums">
            🚶 {selectedRanked.walkMinutes}m
            {selectedRanked.walkToNextStageMinutes !== null && windowContext
              ? ` • +${selectedRanked.walkToNextStageMinutes}m → ${windowContext.toStage}`
              : ` • gata în ${selectedRanked.totalCompletionMinutes}m`}
          </p>
        </div>
      ) : null}

      {/* Top-Right 3D Orbit / Reset / Zoom Controls */}
      <div className="absolute top-3 right-3 z-20 flex flex-col gap-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            id="map-3d-orbit-btn"
            onClick={() => setAutoOrbit((prev) => !prev)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold backdrop-blur-md transition cursor-pointer active:scale-95',
              autoOrbit
                ? 'border-night-cobalt bg-night-cobalt text-white'
                : 'border-white/14 bg-[#0D1322]/90 text-night-ink hover:border-white/30',
            )}
          >
            <Compass className="h-3.5 w-3.5" />
            <span>3D Orbit</span>
          </button>

          <button
            type="button"
            id="map-3d-reset-btn"
            onClick={resetCamera}
            aria-label="Reset View"
            title="Reset View"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/14 bg-[#0D1322]/90 text-night-ink backdrop-blur-md hover:border-white/30 active:scale-95 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => adjustZoom(-0.1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/14 bg-[#0D1322]/90 text-night-secondary hover:text-white backdrop-blur-md active:scale-95 cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => adjustZoom(0.1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/14 bg-[#0D1322]/90 text-night-secondary hover:text-white backdrop-blur-md active:scale-95 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom Gesture Hint */}
      <div className="pointer-events-none absolute bottom-2.5 inset-x-3 z-10 flex items-center justify-between text-[10px] text-night-secondary/85">
        <span className="rounded-full bg-[#0A0F1D]/80 px-2.5 py-0.5 border border-white/10">
          Trage pentru a roti harta 3D • Atinge o clădire
        </span>
        <span className="hidden sm:inline rounded-full bg-[#0A0F1D]/80 px-2 py-0.5 font-mono border border-white/10">
          NIBIRU 3D
        </span>
      </div>
    </section>
  );
}
