import { lightDistrict } from './nightArchitecture';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Compass, Maximize2, Minimize2, Minus, Plus, RotateCcw } from 'lucide-react';
import {
  ALL_STAGE_ANCHORS,
  getWalkMinutesBetweenCoords,
  STAGE_ANCHORS,
  type LiveVenue,
  type MapAnchorPoint,
  type MapCoordinate,
  type VenueCategoryFilter,
} from '@/data/mockVenues';
import type { ActiveWindowContext, RankedVenueOption } from '@/utils/routeCalculator';
import { cn } from '@/lib/cn';
import { CATEGORY_BRAND, STAGE_BRAND } from '@/design/brand';
import { IconPin, IconStage, IconWalk, LiveBeacon } from '@/components/brand/RoadIcons';
import { buildElevatedRouteCurve, coordsToWorld, FESTIVAL_ROADS } from './mapCoords';
import { createRouteFlowTexture } from './mapTextures';
import { buildFestivalEnvironment, type EnvironmentHandles } from './buildFestivalEnvironment';
import { buildFestivalModels, type FestivalModelsResult } from './buildVenueModels';

const MIN_CAMERA_DISTANCE = 12;
const MAX_CAMERA_DISTANCE = 260;
const DEFAULT_TARGET = new THREE.Vector3(0, 0, -4);

/**
 * Computes an ideal framing camera position based on canvas aspect ratio so all
 * 3 stages, the Entrance QR arch, and the full coastline fit cleanly inside
 * safe margins clear of HUD controls.
 */
function getDefaultCameraPosition(aspect: number): THREE.Vector3 {
  const baseDist = THREE.MathUtils.clamp(140 / Math.max(0.7, aspect), 115, 190);
  const pitch = THREE.MathUtils.degToRad(aspect > 1.2 ? 39 : 47);
  const yaw = THREE.MathUtils.degToRad(-19);
  const horiz = baseDist * Math.cos(pitch);
  return new THREE.Vector3(
    DEFAULT_TARGET.x + Math.sin(yaw) * horiz,
    baseDist * Math.sin(pitch),
    DEFAULT_TARGET.z + Math.cos(yaw) * horiz,
  );
}

function disposeObject3D(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      if (obj.geometry) geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        materials.add(m);
        for (const val of Object.values(m)) {
          if (val instanceof THREE.Texture) {
            textures.add(val);
          }
        }
      }
    }
  });

  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());
}

export interface FestivalMap3DViewProps {
  fly?: { id: string } | null;
  allVenues: LiveVenue[];
  candidateOptions: RankedVenueOption[];
  activeCategory: VenueCategoryFilter | null;
  startPoint: MapAnchorPoint;
  chainedStops: LiveVenue[];
  alternativeStops?: LiveVenue[];
  previewVenueId: string | null;
  cameraFocusVenueId?: string | null;
  routeConfirmed: boolean;
  windowContext: ActiveWindowContext | null;
  onSelectVenue: (venueId: string) => void;
}

interface SceneController {
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  env: EnvironmentHandles;
  models: FestivalModelsResult;
  routeGroup: THREE.Group;
  routeTextures: THREE.CanvasTexture[];
  routeDraws: Array<{ geo: THREE.TubeGeometry; perSeg: number; segs: number; start: number }>;
  intro: { from: THREE.Vector3; to: THREE.Vector3; t0: number } | null;
  startMarkerGroup: THREE.Group;
  startRadarA: THREE.Mesh;
  startRadarB: THREE.Mesh;
  desiredDistance: number | null;
  desiredCameraPos: THREE.Vector3 | null;
  desiredTarget: THREE.Vector3 | null;
  requestRender: () => void;
}

export function FestivalMap3DView({
  fly,
  allVenues,
  candidateOptions,
  activeCategory,
  startPoint,
  chainedStops,
  alternativeStops,
  previewVenueId,
  cameraFocusVenueId = null,
  routeConfirmed,
  windowContext,
  onSelectVenue,
}: FestivalMap3DViewProps) {
  const [bird, setBird] = useState(false);
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hoveredVenueId, setHoveredVenueId] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<SceneController | null>(null);
  const autoOrbitRef = useRef(autoOrbit);
  const onSelectVenueRef = useRef(onSelectVenue);
  const venuesByIdRef = useRef<Map<string, LiveVenue>>(new Map());
  const chainedIdSetRef = useRef<Set<string>>(new Set());

  // Direct DOM refs for 60fps 3D-to-2D projected badges (zero React re-renders per frame)
  const venuePinRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const stagePinRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const entryPinRef = useRef<HTMLDivElement | null>(null);

  autoOrbitRef.current = autoOrbit;
  onSelectVenueRef.current = onSelectVenue;

  const rankedById = useMemo(() => {
    const map = new Map<string, RankedVenueOption>();
    for (const r of candidateOptions) {
      map.set(r.venue.id, r);
    }
    return map;
  }, [candidateOptions]);

  const stopIndexById = useMemo(() => {
    const map = new Map<string, number>();
    chainedStops.forEach((s, idx) => map.set(s.id, idx + 1));
    return map;
  }, [chainedStops]);

  useEffect(() => {
    const map = new Map<string, LiveVenue>();
    for (const v of allVenues) map.set(v.id, v);
    venuesByIdRef.current = map;
  }, [allVenues]);

  useEffect(() => {
    chainedIdSetRef.current = new Set(chainedStops.map((s) => s.id));
  }, [chainedStops]);

  const previewOption = previewVenueId ? (rankedById.get(previewVenueId) ?? null) : null;
  const previewVenue = useMemo(() => {
    if (!previewVenueId || stopIndexById.has(previewVenueId)) return null;
    if (previewOption) return previewOption.venue;
    const direct = allVenues.find((v) => v.id === previewVenueId);
    return direct && direct.isLive ? direct : null;
  }, [previewVenueId, stopIndexById, previewOption, allVenues]);

  const nextStageAnchor = windowContext ? STAGE_ANCHORS[windowContext.toStage] : null;

  const liveCount = allVenues.filter((v) => v.isLive).length;

  // Close expanded fullscreen map cleanly with Escape key & gently refit framing
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      if (!isExpanded && (ctrl.intro || ctrl.desiredCameraPos)) return;
      setBird(false);
      const aspect = ctrl.camera.aspect || 1;
      ctrl.desiredDistance = null;
      ctrl.desiredCameraPos = getDefaultCameraPosition(aspect);
      ctrl.desiredTarget = DEFAULT_TARGET.clone();
      ctrl.requestRender();
    }, 60);
    if (!isExpanded) return () => window.clearTimeout(timer);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isExpanded]);

  // Initialize Three.js WebGL scene once on mount
  useEffect(() => {
    const container = stageWrapRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const isMobile =
      typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();

    const rect = container.getBoundingClientRect();
    const initW = Math.max(1, rect.width);
    const initH = Math.max(1, rect.height);
    const aspect = initW / initH;

    const camera = new THREE.PerspectiveCamera(42, aspect, 1, 520);
    const defaultPos = getDefaultCameraPosition(aspect);
    camera.position.copy(defaultPos);
    renderer.setSize(initW, initH, false);

    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = true;
    controls.dampingFactor = 0.085;
    controls.enableZoom = true;
    controls.zoomSpeed = 1.15;
    controls.enablePan = true;
    controls.screenSpacePanning = false;
    controls.panSpeed = 0.85;
    controls.rotateSpeed = 0.72;
    controls.minDistance = MIN_CAMERA_DISTANCE;
    controls.maxDistance = MAX_CAMERA_DISTANCE;
    controls.minPolarAngle = 0.1; // Allows top-down bird's-eye overview
    controls.maxPolarAngle = Math.PI / 2.22; // Dramatic low-angle architectural horizon without dipping underground
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.update();

    // Build coastal terrain, roads, trees, streetlamps & bespoke 3D models
    const env = buildFestivalEnvironment(scene, allVenues);
    const models = buildFestivalModels(scene, allVenues);
    const animateDistrict = lightDistrict(scene, models);

    // Route container group
    const routeGroup = new THREE.Group();
    routeGroup.name = 'active-routes';
    scene.add(routeGroup);

    // 3D Pulsing Start Pin Beacon
    const startMarkerGroup = new THREE.Group();
    startMarkerGroup.position.copy(coordsToWorld(startPoint.coords, 0));

    const pinDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.68, 14, 14),
      new THREE.MeshBasicMaterial({ color: '#ff7128' }),
    );
    pinDot.position.y = 1.35;
    startMarkerGroup.add(pinDot);

    const pinStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.02, 1.35, 8),
      new THREE.MeshBasicMaterial({ color: '#FFD1E3' }),
    );
    pinStem.position.y = 0.68;
    startMarkerGroup.add(pinStem);

    const makeRadarRing = () => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(1.15, 1.48, 32),
        new THREE.MeshBasicMaterial({
          color: '#ff7128',
          transparent: true,
          opacity: 0.8,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.25;
      return m;
    };
    const startRadarA = makeRadarRing();
    const startRadarB = makeRadarRing();
    startMarkerGroup.add(startRadarA, startRadarB);
    scene.add(startMarkerGroup);

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = reducedMotionQuery.matches;
    const onMotionPrefChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
    };
    reducedMotionQuery.addEventListener('change', onMotionPrefChange);

    let needsRender = true;
    const requestRender = () => {
      needsRender = true;
    };

    const ctrl: SceneController = {
      camera,
      controls,
      renderer,
      scene,
      env,
      models,
      routeGroup,
      routeTextures: [],
      routeDraws: [],
      intro: null,
      startMarkerGroup,
      startRadarA,
      startRadarB,
      desiredDistance: null,
      desiredCameraPos: null,
      desiredTarget: null,
      requestRender,
    };
    controllerRef.current = ctrl;

    // Intro fly-over: start high & rotated, swoop down to the default framing
    if (!reducedMotion) {
      const to = defaultPos.clone();
      const from = to.clone().sub(DEFAULT_TARGET).multiplyScalar(1.85);
      from.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.95);
      from.y += 60;
      from.add(DEFAULT_TARGET);
      camera.position.copy(from);
      ctrl.intro = { from, to, t0: performance.now() + 120 };
    }

    // Pause rendering while the map is scrolled off-screen
    let onScreen = true;
    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        onScreen = entries[0]?.isIntersecting ?? true;
        if (onScreen) needsRender = true;
      },
      { threshold: 0.01 },
    );
    visibilityObserver.observe(container);

    // Cancel auto-orbit and programmatic zoom when the user grabs the canvas
    const onControlsStart = () => {
      if (autoOrbitRef.current) {
        setAutoOrbit(false);
      }
      if (ctrl.intro) {
        ctrl.intro = null;
      }
      ctrl.desiredDistance = null;
      ctrl.desiredCameraPos = null;
      ctrl.desiredTarget = null;
    };
    const onControlsChange = () => {
      needsRender = true;
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    // Direct 3D Building Click/Hover via Raycasting
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverId: string | null = null;

    const pickVenueAt = (clientX: number, clientY: number): string | null => {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return null;
      pointerNdc.x = ((clientX - bounds.left) / bounds.width) * 2 - 1;
      pointerNdc.y = -((clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(models.root.children, true);
      for (const hit of hits) {
        const vid = hit.object.userData?.venueId as string | undefined;
        if (vid) return vid;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 7) return; // Dragged to orbit/pan, not a tap
      const vid = pickVenueAt(e.clientX, e.clientY);
      if (!vid) return;
      const v = venuesByIdRef.current.get(vid);
      if (v && (v.isLive || chainedIdSetRef.current.has(vid))) {
        onSelectVenueRef.current(vid);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (e.buttons !== 0) return;
      const vid = pickVenueAt(e.clientX, e.clientY);
      if (vid !== lastHoverId) {
        lastHoverId = vid;
        setHoveredVenueId(vid);
        const v = vid ? venuesByIdRef.current.get(vid) : undefined;
        canvas.style.cursor = v && (v.isLive || chainedIdSetRef.current.has(v.id)) ? 'pointer' : 'grab';
      }
    };

    const onPointerLeave = () => {
      if (lastHoverId !== null) {
        lastHoverId = null;
        setHoveredVenueId(null);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);

    // Responsive ResizeObserver handles container sizing & fullscreen expand seamlessly
    let canvasW = initW;
    let canvasH = initH;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.round(entry.contentRect.width));
      const h = Math.max(1, Math.round(entry.contentRect.height));
      if (w === canvasW && h === canvasH) return;
      canvasW = w;
      canvasH = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      needsRender = true;
    });
    resizeObserver.observe(container);

    // Reusable vector for 60fps 3D -> 2D pin projection with zoom-aware badge scaling
    const projVec = new THREE.Vector3();
    const projectEl = (
      el: HTMLElement | null | undefined,
      worldPos: THREE.Vector3,
      badgeScale: number,
    ) => {
      if (!el) return;
      projVec.copy(worldPos).project(camera);
      const visible =
        projVec.z >= -1 &&
        projVec.z <= 1 &&
        projVec.x >= -1.08 &&
        projVec.x <= 1.08 &&
        projVec.y >= -1.08 &&
        projVec.y <= 1.08;

      if (!visible) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }

      let sx = (projVec.x * 0.5 + 0.5) * canvasW;
      let sy = (-projVec.y * 0.5 + 0.5) * canvasH;
      if (el.classList.contains('stage-anchor')) {
        const half = 62 * badgeScale;
        sx = Math.max(half, Math.min(canvasW - half, sx));
        if (sx > canvasW - 216 && sy < 145) sy = 145;
        if (sx < 175 && sy < 110) sy = 110;
      }
      const selected = el.dataset.focused === 'true';
      if (selected) {
        sx = Math.max(68, Math.min(canvasW - 68, sx));
        sy = Math.max(canvasH < 300 ? 80 : 150, Math.min(canvasH - 22, sy));
      }
      const outside =
        !selected &&
        (sy > canvasH - 15 ||
          sy < 25 ||
          sx < 12 ||
          sx > canvasW - 12 ||
          (sy < 140 && sx > canvasW - 164) ||
          (sy < 107 && sx < 151));
      el.style.visibility = outside ? 'hidden' : 'visible';
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%) scale(${badgeScale.toFixed(3)})`;
      el.style.opacity = '';
      el.style.pointerEvents = '';
    };

    // Main Render Loop
    let rafId = 0;
    const startTs = performance.now();
    let prevTs = startTs;
    let lastReportedZoom = 100;

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      if (now - prevTs < (isMobile ? 28 : 14)) return;
      const dt = Math.min(0.05, (now - prevTs) / 1000);
      prevTs = now;
      const elapsedSec = (now - startTs) / 1000;

      if (!onScreen) return;

      // Intro fly-over (eased swoop + quarter orbit)
      if (ctrl.intro) {
        const raw = THREE.MathUtils.clamp((now - ctrl.intro.t0) / 1700, 0, 1);
        const e = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
        const pos = ctrl.intro.from.clone().lerp(ctrl.intro.to, e);
        const offset = pos.sub(DEFAULT_TARGET);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), (1 - e) * -0.35);
        camera.position.copy(DEFAULT_TARGET).add(offset);
        if (raw >= 1) {
          camera.position.copy(ctrl.intro.to);
          ctrl.intro = null;
        }
        needsRender = true;
      }

      // Route draw-on: grow each tube along its length
      if (ctrl.routeDraws.length > 0) {
        let pending = false;
        for (const d of ctrl.routeDraws) {
          const p = THREE.MathUtils.clamp((now - d.start) / 750, 0, 1);
          const eased = 1 - Math.pow(1 - p, 3);
          d.geo.setDrawRange(0, Math.max(d.perSeg, Math.floor(d.segs * eased) * d.perSeg));
          if (p < 1) pending = true;
        }
        if (!pending) ctrl.routeDraws = [];
        needsRender = true;
      }

      // Programmatic smooth Reset camera interpolation
      if (ctrl.desiredCameraPos && ctrl.desiredTarget) {
        const lerpAlpha = reducedMotion ? 1 : Math.min(1, dt * 8);
        camera.position.lerp(ctrl.desiredCameraPos, lerpAlpha);
        controls.target.lerp(ctrl.desiredTarget, lerpAlpha);
        if (
          camera.position.distanceTo(ctrl.desiredCameraPos) < 0.25 &&
          controls.target.distanceTo(ctrl.desiredTarget) < 0.15
        ) {
          camera.position.copy(ctrl.desiredCameraPos);
          controls.target.copy(ctrl.desiredTarget);
          ctrl.desiredCameraPos = null;
          ctrl.desiredTarget = null;
        }
        needsRender = true;
      }

      // Programmatic smooth +/- Zoom interpolation
      if (ctrl.desiredDistance !== null) {
        const offset = camera.position.clone().sub(controls.target);
        const currDist = offset.length();
        const nextDist = THREE.MathUtils.lerp(currDist, ctrl.desiredDistance, Math.min(1, dt * 10));
        offset.setLength(nextDist);
        camera.position.copy(controls.target).add(offset);
        if (Math.abs(nextDist - ctrl.desiredDistance) < 0.25) {
          ctrl.desiredDistance = null;
        }
        needsRender = true;
      }

      // Auto-orbit rotation when 3D Orbit toggle is active
      if (autoOrbitRef.current) {
        const offset = camera.position.clone().sub(controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.26);
        camera.position.copy(controls.target).add(offset);
        needsRender = true;
      }

      controls.update();

      // Clamp pan target gently to the NIBIRU coastal grounds so user never gets lost
      controls.target.x = THREE.MathUtils.clamp(controls.target.x, -46, 46);
      controls.target.z = THREE.MathUtils.clamp(controls.target.z, -44, 46);
      controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0, 4);

      // Update animated environment, Ferris Wheel, stage spotlights & route textures
      if (!reducedMotion) {
        env.update(elapsedSec, false);
        models.update(elapsedSec, false);
        animateDistrict(elapsedSec);

        for (const rt of ctrl.routeTextures) {
          rt.offset.x = -(elapsedSec * 1.35) % 1;
        }

        // Expanding dual radar rings at start pin
        const pulseA = (elapsedSec * 0.55) % 1;
        const pulseB = (elapsedSec * 0.55 + 0.5) % 1;
        startRadarA.scale.setScalar(0.65 + pulseA * 2.1);
        (startRadarA.material as THREE.MeshBasicMaterial).opacity = (1 - pulseA) * 0.78;
        startRadarB.scale.setScalar(0.65 + pulseB * 2.1);
        (startRadarB.material as THREE.MeshBasicMaterial).opacity = (1 - pulseB) * 0.78;
        pinDot.position.y = 1.35 + Math.sin(elapsedSec * 3.2) * 0.16;

        needsRender = true;
      }

      if (needsRender) {
        renderer.render(scene, camera);
        needsRender = false;

        // Sync zoom indicator badge relative to default reference distance (130)
        const dist = camera.position.distanceTo(controls.target);
        const pct = Math.round((130 / Math.max(MIN_CAMERA_DISTANCE, dist)) * 100);
        if (Math.abs(pct - lastReportedZoom) >= 3) {
          lastReportedZoom = pct;
          setZoomPercent(pct);
        }

        // Gently scale badges down when zoomed far out so labels stay uncluttered
        const badgeScale = THREE.MathUtils.clamp(dist > 145 ? 145 / dist : 1, 0.66, 1);

        // Project 3D anchor points to crisp HTML overlays
        projectEl(entryPinRef.current, models.entryAnchor, badgeScale);
        models.stageHandles.forEach((sh, id) => {
          projectEl(stagePinRefs.current.get(id), sh.labelAnchor, badgeScale);
        });
        models.venueHandles.forEach((vh, id) => {
          projectEl(venuePinRefs.current.get(id), vh.labelAnchor, badgeScale);
        });
      }
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      reducedMotionQuery.removeEventListener('change', onMotionPrefChange);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      controllerRef.current = null;
    };
    // Mount WebGL scene once; live prop changes update scene objects in dedicated effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync venue live/offline/highlighted/chained/filtered visual states into 3D meshes
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    for (const venue of allVenues) {
      const handle = ctrl.models.venueHandles.get(venue.id);
      if (!handle) continue;
      const isChained = stopIndexById.has(venue.id);
      const isPreview =
        previewVenueId === venue.id ||
        Boolean(alternativeStops?.some((v) => v.id === venue.id) && !stopIndexById.has(venue.id));
      const matchesCategory =
        activeCategory === null || activeCategory === 'all' || venue.category === activeCategory;
      const isDimmed = !isChained && (!venue.isLive || (activeCategory !== null && !matchesCategory));

      handle.setVisualState({
        isLive: venue.isLive,
        isChained,
        isPreview,
        isDimmed,
      });
    }

    // Highlight active start / target stages & entrance gate
    ctrl.models.setEntryHighlighted(startPoint.id === 'ENTRY_QR');
    for (const stage of ALL_STAGE_ANCHORS) {
      const sh = ctrl.models.stageHandles.get(stage.id);
      if (!sh) continue;
      const isHl = windowContext?.toStage === stage.id || startPoint.id === stage.id;
      sh.setHighlighted(isHl);
    }

    // Move 3D pulsing start beacon to current startPoint
    ctrl.startMarkerGroup.position.copy(coordsToWorld(startPoint.coords, 0));
    ctrl.requestRender();
  }, [
    allVenues,
    activeCategory,
    previewVenueId,
    stopIndexById,
    startPoint,
    windowContext?.toStage,
    alternativeStops,
  ]);

  // Incoming queue snapshots recreate venue objects. A stable path keeps the draw animation running.
  const pathSignature = JSON.stringify([
    startPoint.coords,
    chainedStops.map((s) => s.coords),
    alternativeStops?.map((s) => s.coords),
    previewVenue?.coords,
    previewOption?.fitsInBudget,
    nextStageAnchor?.coords,
    routeConfirmed,
  ]);
  // Rebuild elevated 3D animated route ribbons whenever stops/preview/onward target change
  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    // Clear previous route geometries & textures cleanly
    disposeObject3D(ctrl.routeGroup);
    ctrl.routeGroup.clear();
    ctrl.routeTextures = [];
    ctrl.routeDraws = [];
    const drawStart = performance.now();
    const animateDraw = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const registerDraw = (geo: THREE.TubeGeometry, segs: number, radial: number, delay: number) => {
      if (!animateDraw) return;
      const perSeg = radial * 6;
      geo.setDrawRange(0, perSeg);
      ctrl.routeDraws.push({ geo, perSeg, segs, start: drawStart + delay });
    };
    let drawOrder = 0;

    const addAnimatedRouteRibbon = (
      from: MapCoordinate,
      to: MapCoordinate,
      primaryHex: string,
      brightHex: string,
      radius: number,
      elevation: number,
      dashed = false,
    ) => {
      const curve = buildElevatedRouteCurve(from, to, elevation);
      const len = curve.getLength();
      const segs = Math.max(24, Math.round(len * 2.2));

      // Outer translucent additive halo tube
      const haloGeo = new THREE.TubeGeometry(curve, segs, radius * 2.05, 8, false);
      const delay = drawOrder * 260;
      drawOrder += 1;
      registerDraw(haloGeo, segs, 8, delay);
      const haloMat = new THREE.MeshBasicMaterial({
        color: primaryHex,
        transparent: true,
        opacity: dashed ? 0.16 : 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      ctrl.routeGroup.add(new THREE.Mesh(haloGeo, haloMat));

      // Inner luminous directional chevron tube
      const flowTex = createRouteFlowTexture(primaryHex, brightHex);
      flowTex.repeat.set(Math.max(2, Math.round(len / 5.5)), 1);
      ctrl.routeTextures.push(flowTex);

      const coreGeo = new THREE.TubeGeometry(curve, segs, radius, 10, false);
      registerDraw(coreGeo, segs, 10, delay);
      const coreMat = new THREE.MeshBasicMaterial({
        map: flowTex,
        transparent: dashed,
        opacity: dashed ? 0.88 : 1,
      });
      ctrl.routeGroup.add(new THREE.Mesh(coreGeo, coreMat));
    };

    // 1. Multi-stop chained segments (Start -> Stop 1 -> Stop 2 -> ...)
    let prevCoord = startPoint.coords;
    for (const stop of chainedStops) {
      addAnimatedRouteRibbon(
        prevCoord,
        stop.coords,
        routeConfirmed ? '#1F9A3B' : '#ff7128',
        routeConfirmed ? '#EAFFF0' : '#C8F2D2',
        0.34,
        0.72,
        false,
      );
      prevCoord = stop.coords;
    }

    const lastChainedCoords =
      chainedStops.length > 0 ? chainedStops[chainedStops.length - 1].coords : startPoint.coords;

    if (alternativeStops) {
      let point = startPoint.coords;
      for (const end of [
        ...alternativeStops.map((stop) => stop.coords),
        ...(nextStageAnchor ? [nextStageAnchor.coords] : []),
      ]) {
        if (point.x !== end.x || point.y !== end.y)
          addAnimatedRouteRibbon(point, end, '#9b5bff', '#e1baff', 0.32, 1.48, true);
        point = end;
      }
    }
    // 2. Preview candidate segment
    if (previewVenue) {
      const infeasible = Boolean(previewOption && !previewOption.fitsInBudget);
      addAnimatedRouteRibbon(
        lastChainedCoords,
        previewVenue.coords,
        routeConfirmed ? '#1F9A3B' : infeasible ? '#FF5A1F' : '#ff7128',
        infeasible ? '#FFD9C9' : '#FFD1E3',
        0.28,
        0.66,
        false,
      );
    }

    // 3. Onward segment to next concert stage
    const finalEndpoint = previewVenue
      ? previewVenue.coords
      : chainedStops.length > 0
        ? chainedStops[chainedStops.length - 1].coords
        : null;

    if (finalEndpoint && nextStageAnchor) {
      const infeasible = Boolean(previewOption && !previewOption.fitsInBudget);
      addAnimatedRouteRibbon(
        finalEndpoint,
        nextStageAnchor.coords,
        routeConfirmed ? '#1F9A3B' : infeasible ? '#FF5A1F' : '#ff7128',
        infeasible ? '#FFD9C9' : '#C8F2D2',
        0.22,
        0.88,
        true,
      );
    }

    ctrl.requestRender();
  }, [pathSignature]);

  const viewFrom = useCallback((fromAbove: boolean, focus?: THREE.Vector3) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    setBird(fromAbove);
    setAutoOrbit(false);
    ctrl.intro = null;
    ctrl.desiredDistance = null;
    const target = focus ? focus.clone() : DEFAULT_TARGET.clone();
    target.y = focus ? 4 : 0;
    const distance = Math.max(142, 140 / Math.max(0.72, ctrl.camera.aspect));
    ctrl.desiredTarget = target;
    ctrl.desiredCameraPos = focus
      ? target.clone().add(new THREE.Vector3(-18, 37, 42))
      : fromAbove
        ? new THREE.Vector3(0, distance, 11)
        : getDefaultCameraPosition(ctrl.camera.aspect);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      ctrl.camera.position.copy(ctrl.desiredCameraPos);
      ctrl.controls.target.copy(target);
    }
    ctrl.requestRender();
  }, []);
  useEffect(() => {
    const id = fly?.id ?? cameraFocusVenueId;
    if (!id) return;
    setIsExpanded(false);
    const v = venuesByIdRef.current.get(id);
    if (v) viewFrom(false, coordsToWorld(v.coords));
  }, [fly, cameraFocusVenueId, viewFrom]);
  const resetCamera = useCallback(() => {
    setBird(false);
    setAutoOrbit(false);
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.intro = null;
    const aspect = ctrl.camera.aspect || 1;
    ctrl.desiredDistance = null;
    ctrl.desiredCameraPos = getDefaultCameraPosition(aspect);
    ctrl.desiredTarget = DEFAULT_TARGET.clone();
    ctrl.requestRender();
  }, []);

  const adjustZoom = useCallback((direction: 'in' | 'out') => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.intro = null;
    ctrl.desiredCameraPos = null;
    ctrl.desiredTarget = null;
    const currentDist = ctrl.desiredDistance ?? ctrl.camera.position.distanceTo(ctrl.controls.target);
    const factor = direction === 'in' ? 0.72 : 1.38;
    ctrl.desiredDistance = THREE.MathUtils.clamp(
      currentDist * factor,
      MIN_CAMERA_DISTANCE,
      MAX_CAMERA_DISTANCE,
    );
    ctrl.requestRender();
  }, []);

  const hoveredVenue = hoveredVenueId ? (allVenues.find((v) => v.id === hoveredVenueId) ?? null) : null;

  if (webglFailed) {
    return (
      <section className="relative flat-plan" aria-label="Plan interactiv NIBIRU">
        <div>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            {FESTIVAL_ROADS.map((road) => (
              <polyline
                key={road.id}
                points={road.points.map((p) => p.x + ',' + p.y).join(' ')}
                stroke="#44454d"
                strokeWidth={road.width * 0.56}
                strokeLinejoin="round"
                fill="none"
              />
            ))}
          </svg>
          {ALL_STAGE_ANCHORS.map((stage) => (
            <span key={stage.id} style={{ left: stage.coords.x + '%', top: stage.coords.y + '%' }}>
              {stage.shortLabel}
            </span>
          ))}
          {allVenues.map((v) => (
            <button
              key={v.id}
              title={v.name}
              aria-label={v.name}
              aria-pressed={previewVenueId === v.id || chainedStops.some((stop) => stop.id === v.id)}
              disabled={!v.isLive}
              style={{
                left: v.coords.x + '%',
                top: v.coords.y + '%',
                color: CATEGORY_BRAND[v.category].hex,
              }}
              onClick={() => onSelectVenue(v.id)}
            >
              <i />
            </button>
          ))}
        </div>
        <p>Plan 2D · Alege o locație</p>
      </section>
    );
  }
  return (
    <section
      aria-label="Hartă interactivă 3D NIBIRU"
      className={cn(
        'overflow-hidden bg-[#0E1E38] select-none touch-none transition-[border-radius] duration-200',
        isExpanded
          ? 'fixed inset-0 z-50 h-dvh w-screen rounded-none'
          : 'sticker relative h-[52dvh] min-h-[380px] max-h-[520px] w-full rounded-[20px]',
      )}
    >
      {/* Interactive Three.js WebGL stage */}
      <div ref={stageWrapRef} className="relative h-full w-full cursor-grab active:cursor-grabbing">
        <canvas ref={canvasRef} className="block h-full w-full outline-none" />

        {/* Projected 3D-to-2D pins & landmark labels */}
        {!webglFailed ? (
          <div className="map-labels pointer-events-none absolute inset-0 overflow-hidden">
            <div
              ref={entryPinRef}
              className="pointer-events-none absolute top-0 left-0 will-change-transform"
              style={{ opacity: 0 }}
            >
              <span
                className={cn(
                  'inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] px-2 py-1 text-[12px] font-extrabold shadow-[0_6px_12px_-4px_rgb(0_0_0/0.7)]',
                  startPoint.id === 'ENTRY_QR'
                    ? 'bg-pink text-ink ring-2 ring-paper'
                    : 'bg-paper text-ink',
                )}
              >
                <IconPin size={13} />
                Intrarea Principală (QR)
              </span>
            </div>

            {ALL_STAGE_ANCHORS.map((stage) => {
              const isNextTarget = windowContext?.toStage === stage.id;
              const brand = STAGE_BRAND[stage.id as keyof typeof STAGE_BRAND];
              return (
                <div
                  key={stage.id}
                  ref={(el) => {
                    if (el) stagePinRefs.current.set(stage.id, el);
                    else stagePinRefs.current.delete(stage.id);
                  }}
                  className="stage-anchor pointer-events-auto absolute top-0 left-0 will-change-transform"
                  style={{ opacity: 0 }}
                >
                  <button
                    type="button"
                    aria-label={'Vezi ' + stage.shortLabel}
                    onClick={() => viewFrom(false, coordsToWorld(stage.coords))}
                    className={cn(
                      'road-sign inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1 text-[12px] font-extrabold tracking-[0.06em] uppercase',
                      `sign-${brand.tone}`,
                      isNextTarget && 'ring-[3px] ring-arrow',
                    )}
                  >
                    {isNextTarget ? <IconStage size={13} /> : null}
                    {stage.shortLabel}
                  </button>
                </div>
              );
            })}

            {allVenues.map((venue) => {
              const brand = CATEGORY_BRAND[venue.category];
              const ranked = rankedById.get(venue.id);
              const stopNumber = stopIndexById.get(venue.id);
              const isChained = stopNumber !== undefined;
              const isPreview =
                previewVenueId === venue.id ||
                Boolean(
                  alternativeStops?.some((v) => v.id === venue.id) && !stopIndexById.has(venue.id),
                );
              const isHovered = hoveredVenueId === venue.id;

              const showRankedPill =
                !isChained &&
                venue.isLive &&
                ranked &&
                (isPreview || ranked.rank <= 3 || activeCategory !== null);

              const showZoomedName =
                !isChained &&
                !showRankedPill &&
                (isPreview || isHovered || (zoomPercent >= 165 && venue.isLive));

              return (
                <button
                  key={venue.id}
                  ref={(el) => {
                    if (el) venuePinRefs.current.set(venue.id, el);
                    else venuePinRefs.current.delete(venue.id);
                  }}
                  type="button"
                  id={`map-venue-pin-${venue.id}`}
                  data-comparison={
                    alternativeStops
                      ? isChained
                        ? 'current'
                        : isPreview
                          ? 'alternative'
                          : undefined
                      : undefined
                  }
                  data-focused={isPreview || isChained}
                  aria-label={`${venue.name}${venue.isLive ? ' (Live)' : ' (Fără date)'}`}
                  disabled={!venue.isLive && !isChained}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (venue.isLive || isChained) {
                      onSelectVenue(venue.id);
                    }
                  }}
                  style={{ opacity: 0 }}
                  className={cn(
                    'absolute top-0 left-0 will-change-transform',
                    isChained ? 'z-30' : isPreview || isHovered ? 'z-20' : 'z-10',
                    venue.isLive || isChained
                      ? 'pointer-events-auto cursor-pointer'
                      : 'pointer-events-none',
                  )}
                >
                  {isChained ? (
                    <span
                      data-testid={`map-stop-badge-${stopNumber}`}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-arrow py-1 pr-2.5 pl-1 text-[12px] font-extrabold text-ink ring-2 ring-ink shadow-[0_6px_14px_-4px_rgb(0_0_0/0.75)]"
                    >
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-ink font-mono text-[11px] text-arrow">
                        {stopNumber}
                      </span>
                      <span className="max-w-[96px] truncate">{venue.name}</span>
                    </span>
                  ) : showRankedPill && ranked ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-[12px] font-bold tabular-nums shadow-[0_6px_14px_-4px_rgb(0_0_0/0.75)] transition-transform active:scale-95',
                        isPreview
                          ? 'scale-110 bg-pink text-ink ring-2 ring-paper'
                          : !ranked.fitsInBudget
                            ? 'bg-stop text-ink ring-2 ring-ink'
                            : 'bg-paper text-ink ring-2 ring-ink',
                      )}
                    >
                      <span>#{ranked.rank}</span>
                      <span className="opacity-50">·</span>
                      <span>{ranked.legFinishMinutes}m</span>
                    </span>
                  ) : showZoomedName ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-bold text-ink shadow-[0_6px_14px_-4px_rgb(0_0_0/0.75)]',
                        isPreview ? 'bg-pink ring-2 ring-paper' : 'bg-paper',
                      )}
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-ink"
                        style={{ backgroundColor: venue.isLive ? brand.hex : '#8A857C' }}
                      />
                      <span className="max-w-[132px] truncate">{venue.name}</span>
                    </span>
                  ) : venue.isLive ? (
                    <span
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full ring-[3px] ring-ink shadow-[0_3px_8px_rgb(0_0_0/0.6)] transition-transform hover:scale-125"
                      style={{ backgroundColor: brand.hex }}
                    />
                  ) : (
                    <span className="offline-dot" />
                  )}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Bottom-left status sign */}
      <div
        role="status"
        className="map-status pointer-events-none absolute bottom-3 left-3 z-20 max-w-[calc(100%-1.5rem)] rounded-[12px] bg-paper px-3 py-2 text-ink shadow-[0_8px_16px_-6px_rgb(0_0_0/0.7)] sm:max-w-[60%]"
      >
        {chainedStops.length > 0 ? (
          <>
            <p className="truncate text-[13px] font-extrabold">
              Rută: {chainedStops.length} {chainedStops.length === 1 ? 'oprire' : 'opriri'}
              {windowContext ? ` → ${windowContext.toStage}` : ''}
            </p>
            <p className="truncate font-mono text-[11px] font-semibold text-ink/70">
              {chainedStops.map((s, i) => `${i + 1}. ${s.name}`).join(' → ')}
            </p>
          </>
        ) : liveCount === 0 ? (
          <>
            <p className="flex items-center gap-1.5 truncate text-[13px] font-extrabold">
              <LiveBeacon live={false} /> 0 locații LIVE încă
            </p>
            <p className="truncate text-[11px] font-semibold text-ink/70">
              Așteptăm date live din /staff
            </p>
          </>
        ) : previewOption ? (
          <>
            <p className="truncate text-[13px] font-extrabold">
              #{previewOption.rank} {previewOption.venue.name}
            </p>
            <p className="flex items-center gap-1 truncate font-mono text-[11px] font-semibold text-ink/75 tabular-nums">
              <IconWalk size={12} /> {previewOption.walkToVenueMinutes}m
              {windowContext
                ? ` · +${previewOption.walkToConcertMinutes}m → ${windowContext.toStage}`
                : ` · gata în ${previewOption.legFinishMinutes}m`}
            </p>
          </>
        ) : previewVenue ? (
          <>
            <p className="truncate text-[13px] font-extrabold">{previewVenue.name}</p>
            <p className="flex items-center gap-1 truncate font-mono text-[11px] font-semibold text-ink/75 tabular-nums">
              <IconWalk size={12} />{' '}
              {getWalkMinutesBetweenCoords(
                chainedStops.length > 0
                  ? chainedStops[chainedStops.length - 1].coords
                  : startPoint.coords,
                previewVenue.coords,
              )}
              m drum · tură {previewVenue.serviceMinutes}m (max {previewVenue.batchCapacity} pers.)
            </p>
          </>
        ) : hoveredVenue ? (
          <>
            <p className="truncate text-[13px] font-extrabold">{hoveredVenue.name}</p>
            <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-ink/70">
              <LiveBeacon live={hoveredVenue.isLive} />
              {hoveredVenue.isLive ? 'LIVE · apasă pentru detalii' : 'Offline · fără date live'}
            </p>
          </>
        ) : (
          <>
            <p className="flex items-center gap-1.5 truncate text-[13px] font-extrabold">
              <LiveBeacon live /> {liveCount} {liveCount === 1 ? 'locație' : 'locații'} LIVE
            </p>
            <p className="truncate text-[11px] font-semibold text-ink/70">
              Alege o categorie sau apasă pe hartă
            </p>
          </>
        )}
      </div>

      <div className="view-tabs">
        <button aria-pressed={!bird} onClick={() => viewFrom(false)}>
          3D
        </button>
        <button aria-pressed={bird} onClick={() => viewFrom(true)}>
          Plan
        </button>
      </div>
      {/* Top-right orbit / reset / expand / zoom controls */}
      <div className="map-buttons absolute top-3 right-3 z-20 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            id="map-3d-orbit-btn"
            onClick={() => {
              setBird(false);
              setAutoOrbit((prev) => !prev);
            }}
            aria-label="Rotire automată"
            aria-pressed={autoOrbit}
            className={cn(
              'inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2.5 text-[12px] font-extrabold transition cursor-pointer active:scale-95 shadow-[0_6px_12px_-6px_rgb(0_0_0/0.8)]',
              autoOrbit ? 'bg-arrow text-ink' : 'bg-paper text-ink hover:bg-white',
            )}
          >
            <Compass className="h-4 w-4" />
            <span>3D Orbit</span>
          </button>

          <button
            type="button"
            id="map-3d-reset-btn"
            onClick={resetCamera}
            aria-label="Reset View"
            title="Reset View"
            className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-paper text-ink shadow-[0_6px_12px_-6px_rgb(0_0_0/0.8)] hover:bg-white active:scale-95 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            id="map-3d-expand-btn"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-label={isExpanded ? 'Micșorează harta' : 'Extinde harta'}
            title={isExpanded ? 'Micșorează harta' : 'Extinde harta'}
            className={cn(
              'inline-flex h-10 w-10 items-center justify-center rounded-[10px] shadow-[0_6px_12px_-6px_rgb(0_0_0/0.8)] transition active:scale-95 cursor-pointer',
              isExpanded ? 'bg-pink text-ink' : 'bg-paper text-ink hover:bg-white',
            )}
          >
            {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="pointer-events-none rounded-[8px] bg-ink/85 px-2 py-1 font-mono text-[11px] font-bold text-lane tabular-nums">
            {zoomPercent}%
          </span>
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => adjustZoom('out')}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-paper text-ink shadow-[0_6px_12px_-6px_rgb(0_0_0/0.8)] hover:bg-white active:scale-95 cursor-pointer"
          >
            <Minus className="h-4 w-4" strokeWidth={3} />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => adjustZoom('in')}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-paper text-ink shadow-[0_6px_12px_-6px_rgb(0_0_0/0.8)] hover:bg-white active:scale-95 cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={3} />
          </button>
        </div>
      </div>

      {/* Gesture hint (desktop only; on phones the status sign owns the bottom) */}
      <div className="pointer-events-none absolute right-3 bottom-3 z-10 hidden sm:block">
        <span className="rounded-full bg-ink/80 px-2.5 py-1 text-[11px] font-semibold text-lane">
          Trage pentru rotire · Scroll pentru zoom
        </span>
      </div>
    </section>
  );
}
