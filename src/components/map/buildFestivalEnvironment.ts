import * as THREE from 'three';
import {
  ALL_STAGE_ANCHORS,
  ENTRY_QR_ANCHOR,
  type LiveVenue,
  type MapCoordinate,
} from '@/data/mockVenues';
import {
  CENTRAL_PLAZA_COORD,
  ENTRANCE_ROUNDABOUT_COORD,
  FESTIVAL_ROADS,
  coordsToWorld,
  type RoadDefinition,
} from './mapCoords';
import {
  createGlowTexture,
  createGrassTexture,
  createPlazaTexture,
  createRoadTexture,
  createSandTexture,
  createWaterTexture,
} from './mapTextures';

export interface EnvironmentHandles {
  root: THREE.Group;
  update: (elapsedSec: number, reducedMotion: boolean) => void;
}

/**
 * Builds a flat-lying ribbon BufferGeometry along a 3D spline with world-scaled V UVs.
 */
function createRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  y: number,
  segments: number,
  uvRepeatPerUnit = 0.25,
): THREE.BufferGeometry {
  const halfW = width / 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const up = new THREE.Vector3(0, 1, 0);
  const totalLen = curve.getLength();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();

    const leftPt = pt.clone().addScaledVector(right, -halfW);
    const rightPt = pt.clone().addScaledVector(right, halfW);

    positions.push(leftPt.x, y, leftPt.z);
    positions.push(rightPt.x, y, rightPt.z);

    normals.push(0, 1, 0, 0, 1, 0);
    const vCoord = t * totalLen * uvRepeatPerUnit;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < segments) {
      const base = i * 2;
      // Upward-facing (+Y) counter-clockwise winding so top surface renders cleanly
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

/**
 * Checks whether a candidate decoration coordinate is clear of all venues, stages,
 * central plazas, and roads so no tree/lamp ever spawns inside a road or building.
 */
function isClearForProp(
  x: number,
  y: number,
  roadSamplePoints: Array<{ x: number; y: number; halfW: number }>,
  venues: LiveVenue[],
  minBuildingDist = 7.2,
): boolean {
  // Keep clear of Central Plaza & Entrance Roundabout
  if (Math.hypot(x - CENTRAL_PLAZA_COORD.x, y - CENTRAL_PLAZA_COORD.y) < 8.5) {
    return false;
  }
  if (
    Math.hypot(x - ENTRANCE_ROUNDABOUT_COORD.x, y - ENTRANCE_ROUNDABOUT_COORD.y) <
    5.8
  ) {
    return false;
  }
  if (Math.hypot(x - ENTRY_QR_ANCHOR.coords.x, y - ENTRY_QR_ANCHOR.coords.y) < 7.5) {
    return false;
  }

  // Keep clear of all 3 stages
  for (const st of ALL_STAGE_ANCHORS) {
    if (Math.hypot(x - st.coords.x, y - st.coords.y) < 11.5) return false;
  }

  // Keep clear of all 13 venues
  for (const v of venues) {
    if (Math.hypot(x - v.coords.x, y - v.coords.y) < minBuildingDist) return false;
  }

  // Keep clear of road corridors
  for (const rp of roadSamplePoints) {
    if (Math.hypot(x - rp.x, y - rp.y) < rp.halfW + 1.55) return false;
  }

  return true;
}

/**
 * Creates the shaped coastal festival land polygon (in shape coordinates x, -z)
 * so the NE & E edges curve organically along the Black Sea coastline.
 */
function createFestivalLandShape(): THREE.Shape {
  const s = new THREE.Shape();
  // Shape coords use (worldX, -worldZ) so rotateX(-PI/2) aligns directly with (worldX, worldZ)
  const pts: Array<[number, number]> = [
    [-51, -44], // NW corner behind Side Stage
    [-46, -49],
    [10, -49],
    [28, -48], // Behind Main Stage headland
    [40, -44],
    [45, -34], // NE headland overlooking beach
    [41, -18], // Gentle coastal bay near Giant Wheel
    [41.5, -2], // Behind Neon Cocktail Bar
    [45.5, 16], // East edge near Pulse Stage
    [46.5, 32],
    [41, 45], // SE corner
    [20, 49.5],
    [-20, 49.5], // South Entrance Blvd edge
    [-44, 46.5], // SW corner
    [-51.5, 36],
    [-52.5, 0],
    [-51, -44],
  ];

  s.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = (prev[0] + curr[0]) / 2;
    const midY = (-prev[1] + -curr[1]) / 2;
    s.quadraticCurveTo(prev[0], -prev[1], midX, midY);
  }
  s.closePath();
  return s;
}

/**
 * Creates the sandy beach shelf extending along the N/NE/E coastline into the Black Sea.
 */
function createBeachShape(): THREE.Shape {
  const s = new THREE.Shape();
  const pts: Array<[number, number]> = [
    [-12, -49],
    [26, -54],
    [48, -50],
    [55, -34],
    [52, -16],
    [53, 4],
    [56, 25],
    [52, 44],
    [34, 49],
    [34, 15],
    [31, -24],
    [16, -42],
    [-12, -49],
  ];

  s.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = (prev[0] + curr[0]) / 2;
    const midY = (-prev[1] + -curr[1]) / 2;
    s.quadraticCurveTo(prev[0], -prev[1], midX, midY);
  }
  s.closePath();
  return s;
}

/**
 * Constructs the entire NIBIRU coastal environment: lighting rig, twilight sky,
 * Black Sea water, sandy beach, sculpted island plateau, multi-tier road network,
 * crosswalks, Central Plaza obelisk, coastal pier, instanced palms/pines & streetlamps.
 */
export function buildFestivalEnvironment(
  scene: THREE.Scene,
  venues: LiveVenue[],
): EnvironmentHandles {
  const root = new THREE.Group();
  root.name = 'festival-environment';

  // 1. Coastal Twilight Atmosphere & High-Visibility Lighting Rig
  scene.background = new THREE.Color('#0c101b');
  scene.fog = new THREE.FogExp2('#131721', 0.00155);

  // Subtle twilight horizon sky dome (makes low-angle orbits look atmospheric)
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 16;
  skyCanvas.height = 256;
  const sctx = skyCanvas.getContext('2d');
  if (sctx) {
    const grad = sctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#071022');
    grad.addColorStop(0.42, '#102446');
    grad.addColorStop(0.55, '#1b2138');
    grad.addColorStop(0.66, '#27203c');
    grad.addColorStop(1, '#09162B');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 16, 256);
  }
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(280, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  root.add(skyDome);

  // Hemisphere light lifts shadows cleanly for crisp visibility everywhere
  const hemiLight = new THREE.HemisphereLight('#ccd6ff', '#3A4F6B', 1.15);
  hemiLight.position.set(0, 60, 0);
  root.add(hemiLight);

  // Primary moonlit key directional light with crisp architectural shadows
  const keyLight = new THREE.DirectionalLight('#e1ecff', 1.65);
  keyLight.position.set(-38, 68, 44);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 10;
  keyLight.shadow.camera.far = 185;
  const sBound = 62;
  keyLight.shadow.camera.left = -sBound;
  keyLight.shadow.camera.right = sBound;
  keyLight.shadow.camera.top = sBound;
  keyLight.shadow.camera.bottom = -sBound;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.04;
  root.add(keyLight);

  // Warm coastal fill/rim light from NE seafront
  const rimLight = new THREE.DirectionalLight('#ff9760', 0.85);
  rimLight.position.set(52, 34, -36);
  root.add(rimLight);

  // Strategic local festival ambiance pools (kept to 3 for high FPS on mobile)
  const plazaPoint = new THREE.PointLight('#ff581e', 22, 34, 1.5);
  const plazaWorld = coordsToWorld(CENTRAL_PLAZA_COORD, 5.5);
  plazaPoint.position.copy(plazaWorld);
  root.add(plazaPoint);

  const mainStagePoint = new THREE.PointLight('#ff7e22', 26, 36, 1.5);
  mainStagePoint.position.copy(coordsToWorld({ x: 82, y: 15 }, 7.5));
  root.add(mainStagePoint);

  const sideStagePoint = new THREE.PointLight('#6B70FF', 20, 32, 1.5);
  sideStagePoint.position.copy(coordsToWorld({ x: 17, y: 18 }, 6.5));
  root.add(sideStagePoint);

  // 2. Animated Black Sea Ocean Plane (no double-darkening tint!)
  const waterTex = createWaterTexture();
  const waterMat = new THREE.MeshStandardMaterial({
    map: waterTex,
    color: '#283344',
    roughness: 0.24,
    metalness: 0.25,
    emissive: '#061222',
    emissiveIntensity: 0.55,
  });
  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = -4.5;
  waterMesh.receiveShadow = true;
  root.add(waterMesh);

  // 3. Sculpted Golden Sandy Beach Shelf + Coastal Foam Line
  const sandTex = createSandTexture();
  const beachShape = createBeachShape();
  const beachGeo = new THREE.ExtrudeGeometry(beachShape, {
    depth: 1.0,
    bevelEnabled: true,
    bevelThickness: 0.25,
    bevelSize: 1.4,
    bevelSegments: 3,
  });
  beachGeo.rotateX(-Math.PI / 2);
  const beachMesh = new THREE.Mesh(
    beachGeo,
    new THREE.MeshStandardMaterial({
      map: sandTex,
      color: '#ac8c75',
      roughness: 0.88,
      metalness: 0.02,
      emissive: '#3B3022',
      emissiveIntensity: 0.22,
    }),
  );
  beachMesh.position.y = -4.65;
  beachMesh.receiveShadow = true;
  root.add(beachMesh);

  // Subtle glowing shoreline foam ring just outside the beach edge
  const foamLinePts = beachShape.getPoints(90);
  const foamCurvePts = foamLinePts
    .filter((p) => p.x > 26 || p.y > 42)
    .map((p) => new THREE.Vector3(p.x * 1.045, -4.46, -p.y * 1.03));
  let foamRibbon: THREE.Mesh | null = null;
  if (foamCurvePts.length > 4) {
    const foamCurve = new THREE.CatmullRomCurve3(foamCurvePts, false);
    const foamGeo = createRibbonGeometry(foamCurve, 1.5, -4.42, 80, 0.15);
    foamRibbon = new THREE.Mesh(
      foamGeo,
      new THREE.MeshBasicMaterial({
        color: '#BAE6FD',
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    root.add(foamRibbon);
  }

  // 4. Sculpted Festival Grounds Island Plateau & Architectural Seawall Edge
  const grassTex = createGrassTexture();
  const landShape = createFestivalLandShape();
  const landGeo = new THREE.ExtrudeGeometry(landShape, {
    depth: 5.2,
    bevelEnabled: true,
    bevelThickness: 0.22,
    bevelSize: 0.35,
    bevelSegments: 2,
  });
  landGeo.rotateX(-Math.PI / 2);

  // Top grass cap material + architectural seawall side material
  const grassTopMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    color: '#624876',
    roughness: 0.86,
    metalness: 0.02,
    emissive: '#142137',
    emissiveIntensity: 0.28,
  });
  const seawallSideMat = new THREE.MeshStandardMaterial({
    color: '#2f3340',
    roughness: 0.65,
    metalness: 0.18,
  });
  const landMesh = new THREE.Mesh(landGeo, [grassTopMat, seawallSideMat]);
  landMesh.position.y = -5.42;
  landMesh.receiveShadow = true;
  root.add(landMesh);
  const shore = new THREE.CatmullRomCurve3(landShape.getSpacedPoints(200).slice(0,-1).map(p=>new THREE.Vector3(p.x,-.4,-p.y)),true)
  for(const height of [-.38,-2.1,-3.3]){
    const band=new THREE.Mesh(new THREE.TubeGeometry(shore,270,.09,5,true),new THREE.MeshBasicMaterial({color:height===-.38?'#ffc18a':'#466e9a'}))
    band.scale.set(1.012,1,1.012)
    band.position.y=height
    root.add(band)
  }

  // Crisp top turf surface layer at y = 0 for clean shadow & UV mapping
  const topTurfGeo = new THREE.ShapeGeometry(landShape, 48);
  topTurfGeo.rotateX(-Math.PI / 2);
  // Normalize UVs cleanly across [-55..55]
  const posAttr = topTurfGeo.attributes.position;
  const uvArr = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    uvArr[i * 2] = (posAttr.getX(i) + 55) / 110;
    uvArr[i * 2 + 1] = (posAttr.getZ(i) + 55) / 110;
  }
  topTurfGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  const topTurf = new THREE.Mesh(
    topTurfGeo,
    new THREE.MeshStandardMaterial({
      map: grassTex,
      color: '#724e83',
      roughness: 0.86,
      metalness: 0.02,
      emissive: '#142137',
      emissiveIntensity: 0.28,
    }),
  );
  topTurf.position.y = 0.01;
  topTurf.receiveShadow = true;
  root.add(topTurf);

  // 5. Multi-Tier Paved Road Network, Raised Curbs, Crosswalks & Boardwalk
  const roadTextures = {
    boulevard: createRoadTexture('boulevard'),
    avenue: createRoadTexture('avenue'),
    path: createRoadTexture('path'),
    boardwalk: createRoadTexture('boardwalk'),
  };
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#8c7c71',
    roughness: 0.66,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: '#E2E8F0',
    roughness: 0.55,
    emissive: '#94A3B8',
    emissiveIntensity: 0.18,
  });

  const roadSamplePoints: Array<{ x: number; y: number; halfW: number }> = [];
  const streetLampPositions: THREE.Vector3[] = [];
  const boardwalkPostPositions: THREE.Vector3[] = [];

  const buildRoad = (road: RoadDefinition) => {
    const worldPts = road.points.map((p) => coordsToWorld(p, 0));
    const curve = new THREE.CatmullRomCurve3(worldPts, false, 'centripetal', 0.5);
    const length = curve.getLength();
    const segs = Math.max(12, Math.round(length * 1.4));

    // Sample road corridor for prop clearance & streetlamps
    const sampleSteps = Math.max(8, Math.round(length / 2.2));
    for (let i = 0; i <= sampleSteps; i++) {
      const t = i / sampleSteps;
      const p = curve.getPointAt(t);
      const normX = p.x / 1.0 + 50;
      const normY = p.z / 0.96 + 50;
      roadSamplePoints.push({ x: normX, y: normY, halfW: road.width * 0.6 });
    }

    // Raised curb base layer
    const curbWidth = road.kind === 'boardwalk' ? road.width + 0.45 : road.width + 0.75;
    const curbGeo = createRibbonGeometry(curve, curbWidth, 0.06, segs, 0.2);
    const curbMesh = new THREE.Mesh(
      curbGeo,
      road.kind === 'boardwalk'
        ? new THREE.MeshStandardMaterial({ color: '#3E2B1D', roughness: 0.85 })
        : curbMat,
    );
    curbMesh.receiveShadow = true;
    root.add(curbMesh);

    // Textured top road / boardwalk deck
    const surfaceY =
      road.kind === 'boulevard'
        ? 0.14
        : road.kind === 'boardwalk'
          ? 0.18
          : road.kind === 'avenue'
            ? 0.12
            : 0.1;
    const uvScale = road.kind === 'boardwalk' ? 0.45 : 0.24;
    const roadGeo = createRibbonGeometry(curve, road.width, surfaceY, segs, uvScale);
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTextures[road.kind],
      color: '#FFFFFF',
      roughness: road.kind === 'boardwalk' ? 0.76 : 0.64,
      metalness: road.kind === 'boardwalk' ? 0.05 : 0.12,
      emissive: road.kind === 'boardwalk' ? '#2A1D12' : '#18243A',
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.receiveShadow = true;
    root.add(roadMesh);

    // Pedestrian crosswalk stripes at major boulevard crossings
    if (road.crosswalks) {
      const up = new THREE.Vector3(0, 1, 0);
      for (const t of road.crosswalks) {
        const pt = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
        const angleY = Math.atan2(tangent.x, tangent.z);

        const stripeCount = 5;
        for (let s = 0; s < stripeCount; s++) {
          const offsetFrac = (s / (stripeCount - 1) - 0.5) * (road.width * 0.72);
          const stripe = new THREE.Mesh(
            new THREE.BoxGeometry(0.28, 0.03, 1.05),
            crosswalkMat,
          );
          stripe.position
            .copy(pt)
            .addScaledVector(right, offsetFrac)
            .setY(surfaceY + 0.02);
          stripe.rotation.y = angleY;
          root.add(stripe);
        }
      }
    }

    // Collect streetlamp coordinates along boulevards & avenues
    if (road.kind === 'boulevard' || road.kind === 'avenue') {
      const up = new THREE.Vector3(0, 1, 0);
      const spacing = road.kind === 'boulevard' ? 9.5 : 12.5;
      const count = Math.floor(length / spacing);
      for (let i = 1; i < count; i++) {
        const t = i / count;
        const pt = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
        const side = i % 2 === 0 ? 1 : -1;
        const lampPos = pt.clone().addScaledVector(right, side * (road.width * 0.5 + 0.72));
        streetLampPositions.push(lampPos);
      }
    }

    // Collect boardwalk timber handrail bollards along the seaside edge
    if (road.kind === 'boardwalk') {
      const up = new THREE.Vector3(0, 1, 0);
      const count = Math.floor(length / 4.2);
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const pt = curve.getPointAt(t);
        const tangent = curve.getTangentAt(t).normalize();
        const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
        // Seaward (east) side of boardwalk
        const postPos = pt.clone().addScaledVector(right, -(road.width * 0.5 + 0.05));
        boardwalkPostPositions.push(postPos);
      }
    }
  };

  for (const road of FESTIVAL_ROADS) {
    buildRoad(road);
  }

  // 6. Wooden Coastal Pier (Ponton Faleză) extending into the Black Sea
  const pierGroup = new THREE.Group();
  const pierStart = coordsToWorld({ x: 84.5, y: 36 }, 0.16);
  pierGroup.position.copy(pierStart);
  pierGroup.rotation.y = 0.24;
  const pierDeck = new THREE.Mesh(
    new THREE.BoxGeometry(17, 0.26, 3.2),
    new THREE.MeshStandardMaterial({
      map: roadTextures.boardwalk,
      roughness: 0.78,
    }),
  );
  pierDeck.position.set(8.5, 0, 0);
  pierDeck.castShadow = true;
  pierDeck.receiveShadow = true;
  pierGroup.add(pierDeck);

  // Pier end viewing platform
  const pierHead = new THREE.Mesh(
    new THREE.CylinderGeometry(2.8, 2.9, 0.28, 8),
    new THREE.MeshStandardMaterial({
      map: roadTextures.boardwalk,
      roughness: 0.78,
    }),
  );
  pierHead.position.set(17.5, 0, 0);
  pierHead.castShadow = true;
  pierHead.receiveShadow = true;
  pierGroup.add(pierHead);

  // Wooden pier pilings down into the Black Sea + warm bollards
  const pilingMat = new THREE.MeshStandardMaterial({ color: '#3E2B1E', roughness: 0.9 });
  const bollardBulbMat = new THREE.MeshBasicMaterial({ color: '#FDE68A' });
  for (let px = 2; px <= 16; px += 3.5) {
    for (const pz of [-1.45, 1.45]) {
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 2.4, 8), pilingMat);
      piling.position.set(px, -0.7, pz);
      pierGroup.add(piling);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), bollardBulbMat);
      cap.position.set(px, 0.62, pz);
      pierGroup.add(cap);
    }
  }
  root.add(pierGroup);

  // 7. Central Plaza Roundabout & Sculptural NIBIRU Starlight Obelisk
  const plazaGroup = new THREE.Group();
  plazaGroup.position.copy(coordsToWorld(CENTRAL_PLAZA_COORD, 0));

  const plazaTex = createPlazaTexture();
  const plazaBase = new THREE.Mesh(
    new THREE.CylinderGeometry(6.1, 6.45, 0.22, 40),
    new THREE.MeshStandardMaterial({
      map: plazaTex,
      roughness: 0.62,
      metalness: 0.16,
    }),
  );
  plazaBase.position.y = 0.08;
  plazaBase.receiveShadow = true;
  plazaGroup.add(plazaBase);

  // Glowing cyan plaza halo ring
  const plazaRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.35, 0.09, 10, 40),
    new THREE.MeshStandardMaterial({
      color: '#ff581e',
      emissive: '#ff581e',
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
  );
  plazaRing.rotation.x = Math.PI / 2;
  plazaRing.position.y = 0.28;
  plazaGroup.add(plazaRing);

  // Tiered central architectural fountain/pedestal
  const fountainBase = new THREE.Mesh(
    new THREE.CylinderGeometry(1.85, 2.2, 0.45, 12),
    new THREE.MeshStandardMaterial({ color: '#27354D', roughness: 0.5, metalness: 0.35 }),
  );
  fountainBase.position.y = 0.38;
  fountainBase.castShadow = true;
  plazaGroup.add(fountainBase);

  // Sculptural NIBIRU Starlight Obelisk beacon
  const obelisk = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.95, 0),
    new THREE.MeshStandardMaterial({
      color: '#ff9424',
      emissive: '#ff581e',
      emissiveIntensity: 1.15,
      roughness: 0.18,
      metalness: 0.65,
    }),
  );
  obelisk.scale.set(0.65, 2.35, 0.65);
  obelisk.position.y = 2.65;
  obelisk.castShadow = true;
  plazaGroup.add(obelisk);

  // Orbiting plaza halo ring
  const obeliskHalo = new THREE.Mesh(
    new THREE.TorusGeometry(1.42, 0.06, 8, 32),
    new THREE.MeshBasicMaterial({ color: '#ff8645' }),
  );
  obeliskHalo.position.y = 2.6;
  obeliskHalo.rotation.x = Math.PI / 2.6;
  plazaGroup.add(obeliskHalo);

  // 4 Curved Wooden Plaza Benches around the perimeter
  const benchWoodMat = new THREE.MeshStandardMaterial({ color: '#8A5E3B', roughness: 0.78 });
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.32, 0.58), benchWoodMat);
    bench.position.set(Math.cos(angle) * 4.45, 0.34, Math.sin(angle) * 4.45);
    bench.rotation.y = -angle + Math.PI / 2;
    bench.castShadow = true;
    plazaGroup.add(bench);
  }
  root.add(plazaGroup);

  // Entrance Roundabout island
  const entryCircle = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.6, 0.19, 28),
    new THREE.MeshStandardMaterial({ color: '#33435E', roughness: 0.68 }),
  );
  entryCircle.position.copy(coordsToWorld(ENTRANCE_ROUNDABOUT_COORD, 0.08));
  entryCircle.receiveShadow = true;
  root.add(entryCircle);

  const entryIsland = new THREE.Mesh(
    new THREE.CylinderGeometry(1.35, 1.5, 0.34, 16),
    new THREE.MeshStandardMaterial({ color: '#1F4B3E', roughness: 0.85 }),
  );
  entryIsland.position.copy(coordsToWorld(ENTRANCE_ROUNDABOUT_COORD, 0.2));
  root.add(entryIsland);

  // Paved concert crowd aprons in front of all 3 stages
  const stageAprons: Array<{ coord: MapCoordinate; radius: number; tint: string }> = [
    { coord: { x: 78, y: 18 }, radius: 6.4, tint: '#2B364B' }, // Main Stage pit
    { coord: { x: 20, y: 20 }, radius: 5.2, tint: '#26334A' }, // Side Stage pit
    { coord: { x: 82, y: 74 }, radius: 4.8, tint: '#223544' }, // Pulse Stage pit
  ];
  for (const ap of stageAprons) {
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(ap.radius, ap.radius + 0.25, 0.14, 28),
      new THREE.MeshStandardMaterial({ color: ap.tint, roughness: 0.74 }),
    );
    disc.position.copy(coordsToWorld(ap.coord, 0.06));
    disc.receiveShadow = true;
    root.add(disc);
  }

  // 8. Instanced Festival Streetlamps + Warm Pavement Glow Pools
  const filteredLamps = streetLampPositions.filter((pos) => {
    const nx = pos.x + 50;
    const ny = pos.z / 0.96 + 50;
    if (Math.hypot(nx - CENTRAL_PLAZA_COORD.x, ny - CENTRAL_PLAZA_COORD.y) < 6.4) {
      return false;
    }
    for (const v of venues) {
      if (Math.hypot(nx - v.coords.x, ny - v.coords.y) < 5.6) return false;
    }
    return true;
  });

  if (filteredLamps.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.065, 0.095, 2.75, 6);
    const poleMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.45,
      metalness: 0.65,
    });
    const bulbGeo = new THREE.SphereGeometry(0.22, 8, 8);
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#FEF08A' });

    const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, filteredLamps.length);
    const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, filteredLamps.length);
    const glowTex = createGlowTexture('rgba(253, 224, 130, 0.52)', 'rgba(251, 191, 36, 0.18)');
    const poolGeo = new THREE.PlaneGeometry(5.6, 5.6);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.68,
    });
    const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, filteredLamps.length);

    const dummy = new THREE.Object3D();
    filteredLamps.forEach((p, idx) => {
      dummy.position.set(p.x, 1.45, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 2.9, p.z);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 0.17, p.z);
      dummy.updateMatrix();
      poolInst.setMatrixAt(idx, dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    poolInst.instanceMatrix.needsUpdate = true;
    root.add(poleInst, bulbInst, poolInst);
  }

  // Boardwalk glowing timber bollards
  if (boardwalkPostPositions.length > 0) {
    const bwPole = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.08, 0.1, 0.78, 6),
      new THREE.MeshStandardMaterial({ color: '#5A3E28', roughness: 0.85 }),
      boardwalkPostPositions.length,
    );
    const bwLight = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.12, 6, 6),
      new THREE.MeshBasicMaterial({ color: '#FDE68A' }),
      boardwalkPostPositions.length,
    );
    const dummy = new THREE.Object3D();
    boardwalkPostPositions.forEach((p, idx) => {
      dummy.position.set(p.x, 0.48, p.z);
      dummy.updateMatrix();
      bwPole.setMatrixAt(idx, dummy.matrix);
      dummy.position.set(p.x, 0.92, p.z);
      dummy.updateMatrix();
      bwLight.setMatrixAt(idx, dummy.matrix);
    });
    bwPole.instanceMatrix.needsUpdate = true;
    bwLight.instanceMatrix.needsUpdate = true;
    root.add(bwPole, bwLight);
  }

  // 9. Instanced Coastal Palm Trees & Park Pine Trees (strictly road & building-free)
  const palmSpots: Array<{ x: number; z: number; scale: number; rot: number }> = [];
  const pineSpots: Array<{ x: number; z: number; scale: number; rot: number }> = [];

  let seed = 2026;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Coastal palms along the eastern beach, Sunset Oasis, and entrance avenue
  const curatedPalmZones: Array<[number, number]> = [
    [90, 26], [91, 42], [90, 56], [91, 64], [89, 48], [89, 20],
    [13, 78], [14, 68], [26, 82], [29, 68], // Around Sunset Oasis
    [43, 91], [57, 91], [44, 82], [59, 80], // Around Entrance
    [82, 42], [79, 28], [67, 46], [58, 38],
    [39, 71], [42, 39], [60, 74], [74, 63],
    [32, 47], [40, 26], [56, 15], [70, 12],
  ];

  for (const [cx, cy] of curatedPalmZones) {
    if (isClearForProp(cx, cy, roadSamplePoints, venues, 6.3)) {
      const wp = coordsToWorld({ x: cx, y: cy }, 0);
      palmSpots.push({
        x: wp.x,
        z: wp.z,
        scale: 0.85 + rand() * 0.45,
        rot: rand() * Math.PI * 2,
      });
    }
  }

  // Additional scattered park pines & palms across open festival lawns
  for (let i = 0; i < 160; i++) {
    const nx = 6 + rand() * 82;
    const ny = 8 + rand() * 86;
    if (!isClearForProp(nx, ny, roadSamplePoints, venues, 7.2)) continue;
    // Don't double-pack existing trees
    const wp = coordsToWorld({ x: nx, y: ny }, 0);
    const tooClose =
      palmSpots.some((t) => Math.hypot(t.x - wp.x, t.z - wp.z) < 3.4) ||
      pineSpots.some((t) => Math.hypot(t.x - wp.x, t.z - wp.z) < 3.4);
    if (tooClose) continue;

    // Palms favor coastal east & south; pines favor northern/western park edge
    if (nx > 58 || ny > 66) {
      palmSpots.push({
        x: wp.x,
        z: wp.z,
        scale: 0.8 + rand() * 0.42,
        rot: rand() * Math.PI * 2,
      });
    } else {
      pineSpots.push({
        x: wp.x,
        z: wp.z,
        scale: 0.85 + rand() * 0.55,
        rot: rand() * Math.PI * 2,
      });
    }
  }

  // Render Instanced Palm Trees (trunk + 6 radiating arched palm fronds from crown center)
  if (palmSpots.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.11, 0.22, 3.3, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#8A674C', roughness: 0.88 });

    // Sculpted arched palm frond blade anchored cleanly at the crown pivot (0, 0, 0)
    const frondGeo = new THREE.PlaneGeometry(0.56, 2.25, 1, 5);
    frondGeo.translate(0, 1.125, 0);
    const fPos = frondGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const y = fPos.getY(i);
      const t = y / 2.25;
      // Taper blade width to a pointed tip + natural downward palm arch
      const widthScale = Math.sin(t * Math.PI * 0.88) * 1.05 + (1 - t) * 0.22;
      fPos.setX(i, fPos.getX(i) * widthScale);
      fPos.setZ(i, Math.pow(t, 1.8) * 0.82);
    }
    frondGeo.computeVertexNormals();

    const frondMat = new THREE.MeshStandardMaterial({
      color: '#338676',
      emissive: '#103B2A',
      emissiveIntensity: 0.22,
      roughness: 0.68,
      side: THREE.DoubleSide,
    });

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length);
    trunkInst.castShadow = true;
    const frondsPerPalm = 6;
    const frondInst = new THREE.InstancedMesh(
      frondGeo,
      frondMat,
      palmSpots.length * frondsPerPalm,
    );
    frondInst.castShadow = true;

    const dummy = new THREE.Object3D();
    let fIdx = 0;
    palmSpots.forEach((p, idx) => {
      const leanAngle = p.rot;
      const tiltX = Math.cos(leanAngle) * 0.12;
      const tiltZ = Math.sin(leanAngle) * 0.12;
      dummy.rotation.order = 'XYZ';
      dummy.position.set(p.x, 1.55 * p.scale, p.z);
      dummy.rotation.set(tiltX, leanAngle, tiltZ);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);

      // Crown anchor right at the top center of the trunk
      const topX = p.x - Math.sin(tiltZ) * 0.2 * p.scale;
      const topZ = p.z + Math.sin(tiltX) * 0.2 * p.scale;
      const topY = 3.15 * p.scale;

      dummy.rotation.order = 'YXZ';
      for (let f = 0; f < frondsPerPalm; f++) {
        const a = p.rot + (f / frondsPerPalm) * Math.PI * 2;
        dummy.position.set(topX, topY, topZ);
        dummy.rotation.set(1.12, a, 0);
        dummy.scale.set(p.scale, p.scale, p.scale);
        dummy.updateMatrix();
        frondInst.setMatrixAt(fIdx++, dummy.matrix);
      }
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    frondInst.instanceMatrix.needsUpdate = true;
    root.add(trunkInst, frondInst);
  }

  // Render Instanced Tiered Coastal Pine Trees (trunk + 2 layered crowns)
  if (pineSpots.length > 0) {
    const pTrunkGeo = new THREE.CylinderGeometry(0.14, 0.2, 1.2, 6);
    const pTrunkMat = new THREE.MeshStandardMaterial({ color: '#5A402E', roughness: 0.9 });
    const crownLowGeo = new THREE.ConeGeometry(1.15, 2.4, 7);
    const crownHighGeo = new THREE.ConeGeometry(0.82, 2.0, 7);
    const crownLowMat = new THREE.MeshStandardMaterial({ color: '#1F5C4A', roughness: 0.8 });
    const crownHighMat = new THREE.MeshStandardMaterial({ color: '#2B755E', roughness: 0.75 });

    const tInst = new THREE.InstancedMesh(pTrunkGeo, pTrunkMat, pineSpots.length);
    const lInst = new THREE.InstancedMesh(crownLowGeo, crownLowMat, pineSpots.length);
    const hInst = new THREE.InstancedMesh(crownHighGeo, crownHighMat, pineSpots.length);
    lInst.castShadow = true;
    hInst.castShadow = true;

    const dummy = new THREE.Object3D();
    pineSpots.forEach((p, idx) => {
      dummy.position.set(p.x, 0.55 * p.scale, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.scale, p.scale, p.scale);
      dummy.updateMatrix();
      tInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 1.95 * p.scale, p.z);
      dummy.updateMatrix();
      lInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 3.15 * p.scale, p.z);
      dummy.updateMatrix();
      hInst.setMatrixAt(idx, dummy.matrix);
    });
    tInst.instanceMatrix.needsUpdate = true;
    lInst.instanceMatrix.needsUpdate = true;
    hInst.instanceMatrix.needsUpdate = true;
    root.add(tInst, lInst, hInst);
  }

  scene.add(root);

  return {
    root,
    update(elapsedSec: number, reducedMotion: boolean) {
      if (reducedMotion) return;
      // Gentle Black Sea shimmer drift
      waterTex.offset.x = (elapsedSec * 0.025) % 1;
      waterTex.offset.y = (elapsedSec * 0.016) % 1;

      if (foamRibbon) {
        const mat = foamRibbon.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.24 + Math.sin(elapsedSec * 1.4) * 0.1;
      }

      // Central Plaza sculptural obelisk gentle levitation & halo orbit
      obelisk.rotation.y = elapsedSec * 0.55;
      obelisk.position.y = 2.65 + Math.sin(elapsedSec * 1.7) * 0.18;
      obeliskHalo.rotation.z = elapsedSec * 0.85;
    },
  };
}
