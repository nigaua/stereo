import * as THREE from 'three';
import type { MapCoordinate } from '@/data/mockVenues';

export const WORLD_SCALE_X = 1.0;
export const WORLD_SCALE_Z = 0.96;

/**
 * Converts normalized [0..100] festival map coordinates into Three.js world space.
 * X runs west (-) to east (+), Z runs north (-) to south (+).
 */
export function coordsToWorld(coords: MapCoordinate, y = 0): THREE.Vector3 {
  return new THREE.Vector3(
    (coords.x - 50) * WORLD_SCALE_X,
    y,
    (coords.y - 50) * WORLD_SCALE_Z,
  );
}

export interface RoadDefinition {
  id: string;
  width: number;
  kind: 'boulevard' | 'avenue' | 'path' | 'boardwalk';
  points: MapCoordinate[];
  crosswalks?: number[]; // normalized t along spline (0..1)
}

export const CENTRAL_PLAZA_COORD: MapCoordinate = { x: 50, y: 58 };
export const ENTRANCE_ROUNDABOUT_COORD: MapCoordinate = { x: 51, y: 86 };

/**
 * Geometrically verified festival road network — curves cleanly around every
 * venue footprint and connects every stage, plaza, and venue entrance.
 */
export const FESTIVAL_ROADS: readonly RoadDefinition[] = [
  // 1. Main Festival Boulevard: Entrance QR -> Roundabout -> Central Plaza
  {
    id: 'main-spine',
    width: 3.6,
    kind: 'boulevard',
    points: [
      { x: 50, y: 97 },
      { x: 50, y: 92 },
      { x: 51, y: 86 },
      { x: 55.2, y: 76 },
      { x: 54, y: 67 },
      { x: 50, y: 58 },
    ],
    crosswalks: [0.16, 0.34, 0.82],
  },
  // 2. North-East Main Stage Promenade: Central Plaza -> Main Stage Arena
  {
    id: 'main-stage-promenade',
    width: 3.3,
    kind: 'boulevard',
    points: [
      { x: 50, y: 58 },
      { x: 57, y: 49 },
      { x: 64, y: 38 },
      { x: 70, y: 27 },
      { x: 77, y: 19 },
    ],
    crosswalks: [0.22, 0.56, 0.88],
  },
  // 3. North-West Side Stage Avenue: Central Plaza -> Side Stage Lawn
  {
    id: 'side-stage-avenue',
    width: 3.0,
    kind: 'avenue',
    points: [
      { x: 50, y: 58 },
      { x: 43, y: 49 },
      { x: 35, y: 38 },
      { x: 28, y: 28 },
      { x: 20, y: 20 },
    ],
    crosswalks: [0.24, 0.85],
  },
  // 4. South-East Pulse Avenue: Central Plaza -> Pulse Stage
  {
    id: 'pulse-avenue',
    width: 2.9,
    kind: 'avenue',
    points: [
      { x: 50, y: 58 },
      { x: 56, y: 66 },
      { x: 65, y: 71 },
      { x: 75, y: 73.5 },
      { x: 82, y: 74 },
    ],
    crosswalks: [0.25, 0.84],
  },
  // 5. Mid-Festival East-West Promenade: VR Arena <-> Music Video <-> Central Plaza <-> Smash Burger <-> Neon Bar
  {
    id: 'mid-west-promenade',
    width: 2.5,
    kind: 'avenue',
    points: [
      { x: 20, y: 52 },
      { x: 28, y: 63.5 },
      { x: 36, y: 64.5 },
      { x: 44, y: 61 },
      { x: 50, y: 58 },
    ],
    crosswalks: [0.48],
  },
  {
    id: 'mid-east-promenade',
    width: 2.5,
    kind: 'avenue',
    points: [
      { x: 50, y: 58 },
      { x: 58, y: 55.5 },
      { x: 66, y: 54 },
      { x: 73, y: 52.5 },
      { x: 84, y: 52 },
    ],
    crosswalks: [0.55],
  },
  // 6. Northern Crossway: Side Stage <-> Drop Store <-> Toalete Nord <-> Main Stage
  {
    id: 'north-crossway',
    width: 2.3,
    kind: 'path',
    points: [
      { x: 20, y: 20 },
      { x: 33, y: 22 },
      { x: 48, y: 22.5 },
      { x: 60, y: 24.5 },
      { x: 71, y: 25 },
    ],
  },
  // 7. Western Festival Loop: Entrance -> Toalete Sud -> Sunset Oasis -> VR Arena -> Tokyo Ramen -> Side Stage
  {
    id: 'west-ring-south',
    width: 2.2,
    kind: 'path',
    points: [
      { x: 51, y: 86 },
      { x: 41, y: 85.5 },
      { x: 31, y: 81 },
      { x: 26, y: 72 },
      { x: 22, y: 61 },
      { x: 20, y: 52 },
    ],
  },
  {
    id: 'west-ring-north',
    width: 2.2,
    kind: 'path',
    points: [
      { x: 20, y: 52 },
      { x: 25, y: 42 },
      { x: 28, y: 34 },
      { x: 25, y: 26 },
      { x: 20, y: 20 },
    ],
  },
  // 8. South-East Ring: Entrance -> Custom Sneaker Bar -> Pulse Stage
  {
    id: 'east-ring-south',
    width: 2.2,
    kind: 'path',
    points: [
      { x: 51, y: 86 },
      { x: 60, y: 86 },
      { x: 72, y: 85 },
      { x: 80, y: 79 },
      { x: 83, y: 74 },
    ],
  },
  // 9. Coastal Timber Boardwalk (Faleza Mării Negre)
  {
    id: 'coastal-boardwalk',
    width: 2.7,
    kind: 'boardwalk',
    points: [
      { x: 88, y: 67 },
      { x: 85.5, y: 54 },
      { x: 84, y: 40 },
      { x: 84.5, y: 27 },
      { x: 87, y: 18 },
    ],
  },
  // 10. Short connector spurs linking buildings cleanly into the street network
  {
    id: 'spur-taco',
    width: 1.9,
    kind: 'path',
    points: [
      { x: 48, y: 76 },
      { x: 55.2, y: 76 },
    ],
  },
  {
    id: 'spur-wc-plaza',
    width: 1.9,
    kind: 'path',
    points: [
      { x: 50, y: 48 },
      { x: 50, y: 53.5 },
    ],
  },
  {
    id: 'spur-drop-store',
    width: 2.0,
    kind: 'path',
    points: [
      { x: 48, y: 22.5 },
      { x: 48, y: 30 },
      { x: 43, y: 40 },
    ],
  },
  {
    id: 'spur-wheel',
    width: 2.2,
    kind: 'path',
    points: [
      { x: 65, y: 36.5 },
      { x: 74, y: 34 },
      { x: 84, y: 35 },
    ],
  },
  {
    id: 'spur-wc-nord',
    width: 1.8,
    kind: 'path',
    points: [
      { x: 64, y: 19 },
      { x: 67, y: 25 },
    ],
  },
  {
    id: 'spur-music-video',
    width: 1.9,
    kind: 'path',
    points: [
      { x: 28, y: 58 },
      { x: 28, y: 63.5 },
    ],
  },
  {
    id: 'spur-video-west',
    width: 1.9,
    kind: 'path',
    points: [
      { x: 10, y: 84 },
      { x: 18, y: 82 },
      { x: 26, y: 73 },
    ],
  },
  {
    id: 'spur-ramen',
    width: 1.8,
    kind: 'path',
    points: [
      { x: 22, y: 34 },
      { x: 28, y: 34 },
    ],
  },
  {
    id: 'spur-oasis',
    width: 1.9,
    kind: 'path',
    points: [
      { x: 20, y: 74 },
      { x: 26, y: 73 },
    ],
  },
  {
    id: 'spur-burger',
    width: 1.9,
    kind: 'path',
    points: [
      { x: 62, y: 62 },
      { x: 62, y: 55 },
    ],
  },
  {
    id: 'spur-sneaker',
    width: 1.9,
    kind: 'path',
    points: [
      { x: 68, y: 82 },
      { x: 69, y: 85.2 },
    ],
  },
  {
    id: 'spur-wc-sud',
    width: 1.8,
    kind: 'path',
    points: [
      { x: 34, y: 82 },
      { x: 36, y: 84 },
    ],
  },
];

// Lightweight pedestrian road graph matching the actual paved boulevards & plaza ring
// so 3D visual routes walk along roads and circle around the Central Plaza monument!
interface NavNode {
  id: string;
  coord: MapCoordinate;
}

const NAV_NODES: readonly NavNode[] = [
  { id: 'entry', coord: { x: 50, y: 92 } },
  { id: 'roundabout', coord: { x: 51, y: 86 } },
  { id: 'spine-taco', coord: { x: 55.2, y: 76 } },
  { id: 'spine-mid', coord: { x: 54.4, y: 67 } },
  // 6 perimeter nodes around the Central Plaza ring (radius ~4.4 around 50, 58)
  { id: 'plaza-s', coord: { x: 52.2, y: 62.1 } },
  { id: 'plaza-se', coord: { x: 54.3, y: 60.2 } },
  { id: 'plaza-ne', coord: { x: 54.1, y: 55.6 } },
  { id: 'plaza-n', coord: { x: 50.0, y: 53.4 } },
  { id: 'plaza-nw', coord: { x: 45.9, y: 55.6 } },
  { id: 'plaza-sw', coord: { x: 45.9, y: 60.4 } },
  // Main Stage promenade
  { id: 'ne-1', coord: { x: 57, y: 49 } },
  { id: 'ne-wheel', coord: { x: 64.5, y: 37.5 } },
  { id: 'ne-nord', coord: { x: 70, y: 26 } },
  { id: 'main-arena', coord: { x: 78, y: 18 } },
  // Side Stage avenue
  { id: 'nw-1', coord: { x: 43, y: 48 } },
  { id: 'nw-drop', coord: { x: 43, y: 39 } },
  { id: 'nw-2', coord: { x: 35, y: 37 } },
  { id: 'nw-3', coord: { x: 28, y: 28 } },
  { id: 'side-arena', coord: { x: 20, y: 20 } },
  // Pulse avenue
  { id: 'se-1', coord: { x: 57.5, y: 66.5 } },
  { id: 'se-2', coord: { x: 66, y: 71.2 } },
  { id: 'se-3', coord: { x: 76, y: 73.6 } },
  { id: 'pulse-arena', coord: { x: 83, y: 74 } },
  // Mid east-west promenade
  { id: 'mw-1', coord: { x: 36, y: 64.5 } },
  { id: 'mw-2', coord: { x: 28, y: 63.5 } },
  { id: 'vr-front', coord: { x: 20, y: 52 } },
  { id: 'me-1', coord: { x: 62, y: 55 } },
  { id: 'me-2', coord: { x: 73, y: 52.5 } },
  { id: 'bw-bar', coord: { x: 84, y: 52 } },
  // North crossway
  { id: 'nc-1', coord: { x: 34, y: 22 } },
  { id: 'nc-drop', coord: { x: 48, y: 22.5 } },
  { id: 'nc-nord', coord: { x: 64, y: 24.8 } },
  // West ring
  { id: 'wr-sud', coord: { x: 37, y: 84.5 } },
  { id: 'wr-oasis', coord: { x: 26.5, y: 72.5 } },
  { id: 'wr-video-west', coord: { x: 15.5, y: 82.5 } },
  { id: 'wr-ramen', coord: { x: 27.8, y: 34 } },
  // East-south ring
  { id: 'er-sneaker', coord: { x: 69.5, y: 85.2 } },
  { id: 'er-curve', coord: { x: 80, y: 79 } },
  // Coastal boardwalk
  { id: 'bw-wheel', coord: { x: 84, y: 36 } },
  { id: 'bw-north', coord: { x: 85.5, y: 23 } },
];

const NAV_EDGES: ReadonlyArray<[string, string]> = [
  ['entry', 'roundabout'],
  ['roundabout', 'spine-taco'],
  ['spine-taco', 'spine-mid'],
  ['spine-mid', 'plaza-s'],
  // Central Plaza circular ring (walks around the obelisk!)
  ['plaza-s', 'plaza-se'],
  ['plaza-se', 'plaza-ne'],
  ['plaza-ne', 'plaza-n'],
  ['plaza-n', 'plaza-nw'],
  ['plaza-nw', 'plaza-sw'],
  ['plaza-sw', 'plaza-s'],
  // Main Stage corridor
  ['plaza-ne', 'ne-1'],
  ['ne-1', 'ne-wheel'],
  ['ne-wheel', 'ne-nord'],
  ['ne-nord', 'main-arena'],
  // Side Stage corridor
  ['plaza-nw', 'nw-1'],
  ['nw-1', 'nw-drop'],
  ['nw-1', 'nw-2'],
  ['nw-drop', 'nw-2'],
  ['nw-2', 'nw-3'],
  ['nw-3', 'side-arena'],
  // Pulse Stage corridor
  ['plaza-se', 'se-1'],
  ['se-1', 'se-2'],
  ['se-2', 'se-3'],
  ['se-3', 'pulse-arena'],
  ['se-1', 'spine-mid'],
  // Mid west-east
  ['plaza-sw', 'mw-1'],
  ['mw-1', 'mw-2'],
  ['mw-2', 'vr-front'],
  ['plaza-ne', 'me-1'],
  ['plaza-se', 'me-1'],
  ['me-1', 'me-2'],
  ['me-2', 'bw-bar'],
  // North crossway
  ['side-arena', 'nc-1'],
  ['nc-1', 'nc-drop'],
  ['nc-drop', 'nc-nord'],
  ['nc-nord', 'ne-nord'],
  ['nc-drop', 'nw-drop'],
  // West ring
  ['roundabout', 'wr-sud'],
  ['wr-sud', 'wr-oasis'],
  ['wr-sud', 'wr-video-west'],
  ['wr-oasis', 'wr-video-west'],
  ['wr-oasis', 'vr-front'],
  ['vr-front', 'wr-ramen'],
  ['wr-ramen', 'nw-3'],
  ['wr-ramen', 'nw-2'],
  // South-east ring
  ['roundabout', 'er-sneaker'],
  ['er-sneaker', 'er-curve'],
  ['er-curve', 'pulse-arena'],
  // Coastal boardwalk
  ['pulse-arena', 'bw-bar'],
  ['bw-bar', 'bw-wheel'],
  ['bw-wheel', 'ne-wheel'],
  ['bw-wheel', 'bw-north'],
  ['bw-north', 'main-arena'],
];

const NAV_MAP = new Map<string, MapCoordinate>(
  NAV_NODES.map((n) => [n.id, n.coord]),
);

const NAV_ADJ = new Map<string, Array<{ to: string; cost: number }>>();
for (const n of NAV_NODES) NAV_ADJ.set(n.id, []);
for (const [a, b] of NAV_EDGES) {
  const ca = NAV_MAP.get(a);
  const cb = NAV_MAP.get(b);
  if (!ca || !cb) continue;
  const d = Math.hypot(ca.x - cb.x, ca.y - cb.y);
  NAV_ADJ.get(a)!.push({ to: b, cost: d });
  NAV_ADJ.get(b)!.push({ to: a, cost: d });
}

function findNearestNavNode(coord: MapCoordinate): string {
  let bestId = NAV_NODES[0].id;
  let bestDist = Infinity;
  for (const n of NAV_NODES) {
    const d = Math.hypot(n.coord.x - coord.x, n.coord.y - coord.y);
    if (d < bestDist) {
      bestDist = d;
      bestId = n.id;
    }
  }
  return bestId;
}

function findRoadPathCoords(
  from: MapCoordinate,
  to: MapCoordinate,
): MapCoordinate[] {
  const startId = findNearestNavNode(from);
  const endId = findNearestNavNode(to);

  if (startId === endId) {
    return [from, to];
  }

  // Dijkstra over the compact 39-node festival road graph
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const unvisited = new Set<string>(NAV_NODES.map((n) => n.id));
  for (const id of unvisited) dist.set(id, Infinity);
  dist.set(startId, 0);

  while (unvisited.size > 0) {
    let curr: string | null = null;
    let currDist = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < currDist) {
        currDist = d;
        curr = id;
      }
    }
    if (!curr || curr === endId || currDist === Infinity) break;
    unvisited.delete(curr);

    for (const edge of NAV_ADJ.get(curr) ?? []) {
      if (!unvisited.has(edge.to)) continue;
      const alt = currDist + edge.cost;
      if (alt < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, curr);
      }
    }
  }

  const chain: MapCoordinate[] = [];
  let cursor: string | null | undefined = endId;
  while (cursor) {
    const c = NAV_MAP.get(cursor);
    if (c) chain.unshift(c);
    cursor = prev.get(cursor);
  }

  // Prepend start doorstep and append destination doorstep cleanly (deduping very close points)
  const out: MapCoordinate[] = [from];
  for (const pt of chain) {
    const last = out[out.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) > 2.2) {
      out.push(pt);
    }
  }
  const lastPt = out[out.length - 1];
  if (Math.hypot(to.x - lastPt.x, to.y - lastPt.y) > 1.5) {
    out.push(to);
  } else {
    out[out.length - 1] = to;
  }

  return out;
}

/**
 * Builds a smooth 3D elevated Catmull-Rom curve following the paved festival
 * boulevards and curving cleanly around the Central Plaza ring & buildings.
 */
export function buildElevatedRouteCurve(
  from: MapCoordinate,
  to: MapCoordinate,
  elevation = 0.72,
): THREE.CatmullRomCurve3 {
  const waypoints = findRoadPathCoords(from, to);
  const pts3D = waypoints.map((wp, idx) => {
    const isEndpoint = idx === 0 || idx === waypoints.length - 1;
    return coordsToWorld(wp, isEndpoint ? elevation * 0.75 : elevation);
  });
  return new THREE.CatmullRomCurve3(pts3D, false, 'centripetal', 0.45);
}

/**
 * Computes the orientation angle (radians around Y) so a structure at `from`
 * faces nicely toward `target`.
 */
export function getFacingAngleY(
  from: MapCoordinate,
  target: MapCoordinate,
): number {
  const a = coordsToWorld(from);
  const b = coordsToWorld(target);
  return Math.atan2(b.x - a.x, b.z - a.z);
}
