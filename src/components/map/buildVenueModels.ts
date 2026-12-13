import * as THREE from 'three';
import {
  ALL_STAGE_ANCHORS,
  ENTRY_QR_ANCHOR,
  type LiveVenue,
  type MapAnchorPoint,
} from '@/data/mockVenues';
import { CENTRAL_PLAZA_COORD, coordsToWorld, getFacingAngleY } from './mapCoords';
import {
  createAwningTexture,
  createGlowTexture,
  createLogoSignTexture,
  createSignTexture,
  createStageScreenTexture,
} from './mapTextures';

/** Brand accents for the night map (ultramarine brightened so it reads after dark). */
const MAP_CATEGORY_ACCENT: Record<LiveVenue['category'], string> = {
  food: '#FFD23F',
  entertainment: '#6B70FF',
  toilet: '#F2EFE8',
  drinks: '#7CF0A6',
  merch: '#FF3E8E',
};

export interface VenueVisualState {
  isLive: boolean;
  isChained: boolean;
  isPreview: boolean;
  isDimmed: boolean;
}

export interface VenueModelHandle {
  venueId: string;
  group: THREE.Group;
  labelAnchor: THREE.Vector3;
  setVisualState: (state: VenueVisualState) => void;
}

export interface StageModelHandle {
  stageId: string;
  group: THREE.Group;
  labelAnchor: THREE.Vector3;
  setHighlighted: (highlighted: boolean) => void;
}

export interface FestivalModelsResult {
  root: THREE.Group;
  venueHandles: Map<string, VenueModelHandle>;
  stageHandles: Map<string, StageModelHandle>;
  entryAnchor: THREE.Vector3;
  setEntryHighlighted: (highlighted: boolean) => void;
  update: (elapsedSec: number, reducedMotion: boolean) => void;
}

/**
 * Helper to create a clean box mesh with shadow support.
 */
function makeBox(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  castShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  return m;
}

/**
 * Marks every child mesh of a venue with its venueId so Three.js raycasting
 * can map direct clicks/taps on any architectural part back to onSelectVenue.
 */
function tagVenueMeshes(group: THREE.Object3D, venueId: string): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.userData.venueId = venueId;
    }
  });
}

/**
 * Shared architectural palettes tuned for crisp night-festival legibility.
 */
function createSharedMaterials() {
  return {
    darkSteel: new THREE.MeshStandardMaterial({
      color: '#2B3A52',
      roughness: 0.42,
      metalness: 0.65,
    }),
    slateWall: new THREE.MeshStandardMaterial({
      color: '#445875',
      roughness: 0.62,
      metalness: 0.16,
    }),
    lightMetal: new THREE.MeshStandardMaterial({
      color: '#CBD5E1',
      roughness: 0.34,
      metalness: 0.64,
    }),
    concreteDeck: new THREE.MeshStandardMaterial({
      color: '#526685',
      roughness: 0.74,
      metalness: 0.08,
    }),
    warmWood: new THREE.MeshStandardMaterial({
      color: '#A57249',
      roughness: 0.78,
      metalness: 0.04,
    }),
    darkWood: new THREE.MeshStandardMaterial({
      color: '#6B4930',
      roughness: 0.8,
      metalness: 0.04,
    }),
    roofDark: new THREE.MeshStandardMaterial({
      color: '#283750',
      roughness: 0.52,
      metalness: 0.32,
    }),
    warmGlass: new THREE.MeshStandardMaterial({
      color: '#FDE68A',
      emissive: '#F59E0B',
      emissiveIntensity: 0.55,
      roughness: 0.18,
      metalness: 0.2,
    }),
    coolGlass: new THREE.MeshStandardMaterial({
      color: '#BAE6FD',
      emissive: '#38BDF8',
      emissiveIntensity: 0.48,
      roughness: 0.15,
      metalness: 0.25,
    }),
    creamSail: new THREE.MeshStandardMaterial({
      color: '#E2E8F0',
      emissive: '#FDE68A',
      emissiveIntensity: 0.14,
      roughness: 0.72,
      side: THREE.DoubleSide,
    }),
  };
}

type SharedMats = ReturnType<typeof createSharedMaterials>;

/**
 * Creates a reusable illuminated neon accent material tracked per venue
 * so live/offline/highlighted/chained states animate smoothly.
 */
function makeAccentMat(hex: string, intensity = 1.15): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: hex,
    emissive: hex,
    emissiveIntensity: intensity,
    roughness: 0.25,
    metalness: 0.2,
  });
}

/**
 * 1. Intrarea Principală (QR Scan) — Monumental twin-tower illuminated gateway arch
 */
function buildEntranceGate(mats: SharedMats): {
  group: THREE.Group;
  labelAnchor: THREE.Vector3;
  setHighlighted: (hl: boolean) => void;
} {
  const group = new THREE.Group();
  const pos = coordsToWorld(ENTRY_QR_ANCHOR.coords, 0);
  group.position.copy(pos);

  const cyanNeon = makeAccentMat('#FF3E8E', 1.35);

  // Paved threshold pad
  group.add(makeBox(10.6, 0.2, 4.4, mats.concreteDeck, 0, 0.1, 0, false));

  // Twin gateway towers spanning the main boulevard
  for (const side of [-1, 1]) {
    const tx = side * 3.55;
    group.add(makeBox(1.5, 4.6, 1.8, mats.darkSteel, tx, 2.3, 0));
    group.add(makeBox(1.65, 0.35, 1.95, mats.lightMetal, tx, 4.65, 0));
    // Vertical glowing cyan architectural strips
    group.add(makeBox(0.18, 4.2, 0.18, cyanNeon, tx - side * 0.72, 2.3, 0.85, false));
    group.add(makeBox(0.18, 4.2, 0.18, cyanNeon, tx - side * 0.72, 2.3, -0.85, false));

    // Flanking security fence wings
    group.add(makeBox(2.2, 1.0, 0.18, mats.slateWall, tx + side * 1.8, 0.6, 0));
    // Decorative festival flagpoles on outer pillars
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.06, 2.2, 6),
      mats.lightMetal,
    );
    pole.position.set(tx + side * 0.35, 5.7, 0);
    group.add(pole);
    group.add(makeBox(0.85, 0.5, 0.06, cyanNeon, tx + side * 0.75, 6.45, 0, false));
  }

  // Overhead truss bridge + NIBIRU QR marquee banner
  group.add(makeBox(8.7, 1.35, 1.55, mats.darkSteel, 0, 4.95, 0));
  group.add(makeBox(8.9, 0.14, 1.7, cyanNeon, 0, 5.65, 0, false));
  group.add(makeBox(8.9, 0.14, 1.7, cyanNeon, 0, 4.25, 0, false));

  const signTex = createLogoSignTexture();
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const frontSign = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.1), signMat);
  frontSign.position.set(0, 4.95, 0.8);
  group.add(frontSign);
  const backSign = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.1), signMat);
  backSign.position.set(0, 4.95, -0.8);
  backSign.rotation.y = Math.PI;
  group.add(backSign);

  // 4 QR scanner turnstile booths inside the arch
  for (const laneX of [-1.8, -0.6, 0.6, 1.8]) {
    group.add(makeBox(0.32, 1.05, 1.1, mats.slateWall, laneX, 0.62, 0));
    group.add(makeBox(0.24, 0.12, 0.38, cyanNeon, laneX, 1.18, 0.2, false));
  }

  // Highlight ground ring
  const hlRing = new THREE.Mesh(
    new THREE.RingGeometry(4.6, 5.25, 36),
    new THREE.MeshBasicMaterial({
      color: '#FF3E8E',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  hlRing.rotation.x = -Math.PI / 2;
  hlRing.position.y = 0.22;
  group.add(hlRing);

  return {
    group,
    labelAnchor: coordsToWorld(ENTRY_QR_ANCHOR.coords, 7.2),
    setHighlighted(hl: boolean) {
      cyanNeon.emissiveIntensity = hl ? 1.85 : 1.0;
      (hlRing.material as THREE.MeshBasicMaterial).opacity = hl ? 0.8 : 0.22;
    },
  };
}

/**
 * 2. Festival Stages (Main Stage, Side Stage, Pulse Stage) — Iconic concert rigs
 */
function buildStageModel(
  stage: MapAnchorPoint,
  mats: SharedMats,
  sweepingBeams: Array<{ mesh: THREE.Mesh; baseRotZ: number; phase: number }>,
): StageModelHandle {
  const group = new THREE.Group();
  const pos = coordsToWorld(stage.coords, 0);
  group.position.copy(pos);
  group.rotation.y = getFacingAngleY(stage.coords, CENTRAL_PLAZA_COORD);

  const isMain = stage.id === 'Main Stage';
  const isSide = stage.id === 'Side Stage';
  const accentHex = isMain ? '#FF3E8E' : isSide ? '#6B70FF' : '#FFD23F';
  const secondaryHex = isMain ? '#FFD1E3' : isSide ? '#C9CBFF' : '#FFF1BD';
  const accentMat = makeAccentMat(accentHex, 1.35);

  const beamMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  if (isMain) {
    // MASSIVE MAIN STAGE — Twin arched steel trusses, LED wall, PA towers, sweeping spotlights
    group.add(makeBox(12.2, 1.0, 6.8, mats.darkSteel, 0, 0.5, -0.4));
    group.add(makeBox(12.6, 0.16, 7.2, accentMat, 0, 1.02, -0.4, false));

    // Thrust runway catwalk into the crowd
    group.add(makeBox(2.2, 0.72, 3.2, mats.darkSteel, 0, 0.36, 4.1));
    group.add(makeBox(2.35, 0.1, 3.3, accentMat, 0, 0.74, 4.1, false));

    // Rear acoustic stage wall + glowing high-res LED screen
    group.add(makeBox(10.6, 6.2, 0.9, mats.darkSteel, 0, 4.0, -3.1));
    const screenTex = createStageScreenTexture('MAIN STAGE', accentHex, secondaryHex);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(8.8, 4.5),
      new THREE.MeshBasicMaterial({ map: screenTex }),
    );
    screen.position.set(0, 4.1, -2.6);
    group.add(screen);

    // 4 Vertical Steel Truss Pillars + Curved Twin Roof Arches
    for (const px of [-5.5, 5.5]) {
      for (const pz of [-2.8, 2.2]) {
        group.add(makeBox(0.55, 7.2, 0.55, mats.lightMetal, px, 4.4, pz));
      }
      // Side IMAG LED totems & hanging PA line-array speakers
      group.add(makeBox(1.5, 4.6, 0.65, mats.darkSteel, px + (px > 0 ? 1.25 : -1.25), 3.6, 0.5));
      group.add(makeBox(1.25, 3.8, 0.12, accentMat, px + (px > 0 ? 1.25 : -1.25), 3.6, 0.88, false));
    }

    // Sweeping arched stage canopy
    const archGeo = new THREE.CylinderGeometry(5.9, 5.9, 6.0, 18, 1, true, 0, Math.PI);
    archGeo.rotateZ(Math.PI / 2);
    archGeo.rotateY(Math.PI / 2);
    const canopy = new THREE.Mesh(
      archGeo,
      new THREE.MeshStandardMaterial({
        color: '#182235',
        roughness: 0.45,
        metalness: 0.55,
        side: THREE.DoubleSide,
      }),
    );
    canopy.scale.set(1.06, 0.48, 1);
    canopy.position.set(0, 7.6, -0.3);
    canopy.castShadow = true;
    group.add(canopy);

    // Glowing amber arch trim ribs front & back
    for (const rz of [-3.1, 2.5]) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(6.1, 0.16, 8, 28, Math.PI),
        accentMat,
      );
      rib.scale.set(1, 0.48, 1);
      rib.position.set(0, 7.6, rz);
      group.add(rib);
    }

    // Backstage production trailers
    group.add(makeBox(3.6, 1.8, 1.8, mats.slateWall, -2.6, 0.9, -4.8));
    group.add(makeBox(3.6, 1.8, 1.8, mats.slateWall, 2.6, 0.9, -4.8));

    // 4 Sweeping volumetric light beams
    for (let i = 0; i < 4; i++) {
      const bx = -3.9 + i * 2.6;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 11, 12, 1, true), beamMat);
      cone.position.set(bx, 10.4, 2.1);
      cone.rotation.x = 0.25;
      const baseRotZ = (i - 1.5) * 0.22;
      cone.rotation.z = baseRotZ;
      group.add(cone);
      sweepingBeams.push({ mesh: cone, baseRotZ, phase: i * 1.4 });
    }
  } else if (isSide) {
    // SIDE STAGE — Cantilevered angular wing truss canopy in sky-blue
    group.add(makeBox(9.2, 0.85, 5.4, mats.darkSteel, 0, 0.42, 0));
    group.add(makeBox(9.5, 0.12, 5.6, accentMat, 0, 0.88, 0, false));

    // Rear wall + LED screen
    group.add(makeBox(8.2, 4.9, 0.7, mats.darkSteel, 0, 3.3, -2.2));
    const screenTex = createStageScreenTexture('SIDE STAGE', accentHex, secondaryHex);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(7.0, 3.6),
      new THREE.MeshBasicMaterial({ map: screenTex }),
    );
    screen.position.set(0, 3.4, -1.8);
    group.add(screen);

    // Angled cantilevered steel roof wing
    const wing = makeBox(10.2, 0.35, 6.2, mats.darkSteel, 0, 6.2, 0.2);
    wing.rotation.x = -0.14;
    group.add(wing);
    const wingTrim = makeBox(10.35, 0.16, 0.18, accentMat, 0, 6.62, 3.25, false);
    group.add(wingTrim);

    // 4 Tilted structural V-columns + PA stacks
    for (const px of [-4.2, 4.2]) {
      const col = makeBox(0.42, 5.8, 0.42, mats.lightMetal, px, 3.3, -1.8);
      group.add(col);
      const frontCol = makeBox(0.36, 5.9, 0.36, mats.lightMetal, px, 3.5, 2.0);
      frontCol.rotation.x = 0.08;
      group.add(frontCol);
      group.add(makeBox(1.1, 3.2, 0.9, mats.slateWall, px + (px > 0 ? 0.95 : -0.95), 2.4, 0.8));
    }

    // DJ console on deck
    group.add(makeBox(2.2, 1.0, 0.85, mats.slateWall, 0, 1.35, 0.7));
    group.add(makeBox(2.25, 0.14, 0.12, accentMat, 0, 1.85, 1.15, false));

    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 9, 10, 1, true), beamMat);
      cone.position.set((i - 1) * 2.8, 9.2, 2.2);
      cone.rotation.x = 0.2;
      const baseRotZ = (i - 1) * 0.25;
      cone.rotation.z = baseRotZ;
      group.add(cone);
      sweepingBeams.push({ mesh: cone, baseRotZ, phase: i * 2.1 + 0.7 });
    }
  } else {
    // PULSE STAGE — Futuristic octagonal ribbed emerald electronic dome
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(4.8, 5.2, 0.8, 8),
      mats.darkSteel,
    );
    deck.position.y = 0.4;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    const deckRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.85, 0.12, 8, 24),
      accentMat,
    );
    deckRing.rotation.x = Math.PI / 2;
    deckRing.position.y = 0.84;
    group.add(deckRing);

    // Ribbed translucent open-air geodesic dome arches
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI;
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(4.45, 0.16, 8, 28, Math.PI),
        mats.lightMetal,
      );
      rib.position.y = 0.8;
      rib.rotation.y = a;
      rib.castShadow = true;
      group.add(rib);

      const neonRib = new THREE.Mesh(
        new THREE.TorusGeometry(4.56, 0.06, 6, 24, Math.PI),
        accentMat,
      );
      neonRib.position.y = 0.8;
      neonRib.rotation.y = a;
      group.add(neonRib);
    }

    // Top acoustic crown cap
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(2.4, 3.2, 0.45, 8),
      mats.roofDark,
    );
    cap.position.y = 5.15;
    cap.castShadow = true;
    group.add(cap);

    // Central DJ booth + Pulse LED screen behind it
    const djDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 1.55, 0.95, 8),
      mats.slateWall,
    );
    djDeck.position.set(0, 1.25, 0.4);
    group.add(djDeck);

    const screenTex = createStageScreenTexture('PULSE STAGE', accentHex, secondaryHex);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 2.8),
      new THREE.MeshBasicMaterial({ map: screenTex }),
    );
    screen.position.set(0, 2.75, -2.5);
    group.add(screen);

    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.95, 8.5, 10, 1, true), beamMat);
      cone.position.set((i - 1) * 2.1, 8.2, 0.4);
      const baseRotZ = (i - 1) * 0.26;
      cone.rotation.z = baseRotZ;
      group.add(cone);
      sweepingBeams.push({ mesh: cone, baseRotZ, phase: i * 1.7 + 1.5 });
    }
  }

  // Stage perimeter highlight ring (activates when stage is next target or start)
  const ringRadius = isMain ? 7.6 : isSide ? 6.2 : 5.8;
  const stageRing = new THREE.Mesh(
    new THREE.RingGeometry(ringRadius - 0.35, ringRadius, 40),
    new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  stageRing.rotation.x = -Math.PI / 2;
  stageRing.position.y = 0.2;
  group.add(stageRing);

  const anchorHeight = isMain ? 11.4 : isSide ? 8.6 : 7.6;

  return {
    stageId: stage.id,
    group,
    labelAnchor: coordsToWorld(stage.coords, anchorHeight),
    setHighlighted(hl: boolean) {
      accentMat.emissiveIntensity = hl ? 2.0 : 1.15;
      beamMat.opacity = hl ? 0.24 : 0.11;
      (stageRing.material as THREE.MeshBasicMaterial).opacity = hl ? 0.85 : 0.2;
    },
  };
}

/**
 * 3. Bespoke 3D Architectural Builders for all 13 NIBIRU Venues
 */
function buildVenueGeometry(
  venue: LiveVenue,
  mats: SharedMats,
  accentMat: THREE.MeshStandardMaterial,
  windowMat: THREE.MeshStandardMaterial,
  wheelRef: {
    rotor: THREE.Group | null;
    gondolas: THREE.Group[];
  },
  vrSpinnerRef: { ring: THREE.Mesh | null },
): { model: THREE.Group; roofHeight: number; ringRadius: number } {
  const model = new THREE.Group();
  const cat = { accentHex: MAP_CATEGORY_ACCENT[venue.category] };

  // Orient every venue nicely toward the nearest avenue or Central Plaza
  if (venue.id === 'nibiru-giant-wheel') {
    model.rotation.y = Math.PI * 0.16;
  } else {
    model.rotation.y = getFacingAngleY(venue.coords, CENTRAL_PLAZA_COORD);
  }

  switch (venue.id) {
    // 🎡 NIBIRU GIANT WHEEL — Real Rotating 3D Ferris Wheel with 12 Self-Leveling Gondolas
    case 'nibiru-giant-wheel': {
      // Octagonal concrete terrace & queue rails
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(4.4, 4.8, 0.45, 8),
        mats.concreteDeck,
      );
      base.position.y = 0.22;
      base.receiveShadow = true;
      model.add(base);

      // Boarding ticket kiosk
      model.add(makeBox(1.8, 1.35, 1.4, mats.slateWall, -2.5, 1.05, 1.9));
      model.add(makeBox(1.95, 0.18, 1.55, accentMat, -2.5, 1.78, 1.9, false));

      // Twin A-frame white steel legs
      const legMat = new THREE.MeshStandardMaterial({
        color: '#CBD5E1',
        roughness: 0.35,
        metalness: 0.65,
      });
      const hubY = 7.4;
      for (const sideZ of [-1.25, 1.25]) {
        for (const spreadX of [-2.4, 2.4]) {
          const legLen = Math.hypot(spreadX, hubY - 0.4);
          const leg = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.2, legLen, 8),
            legMat,
          );
          leg.position.set(spreadX * 0.5, (hubY + 0.4) * 0.5, sideZ);
          leg.rotation.z = Math.atan2(spreadX, hubY - 0.4);
          leg.castShadow = true;
          model.add(leg);
        }
      }
      // Central axle beam
      const axle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 3.0, 12),
        mats.darkSteel,
      );
      axle.rotation.x = Math.PI / 2;
      axle.position.set(0, hubY, 0);
      model.add(axle);

      // Rotating Wheel Group
      const rotor = new THREE.Group();
      rotor.position.set(0, hubY, 0);
      const wheelR = 5.45;

      // Dual parallel wheel rims + glowing cyan inner rings
      for (const rz of [-0.72, 0.72]) {
        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(wheelR, 0.13, 8, 36),
          legMat,
        );
        rim.position.z = rz;
        rim.castShadow = true;
        rotor.add(rim);

        const glowRim = new THREE.Mesh(
          new THREE.TorusGeometry(wheelR * 0.72, 0.08, 6, 32),
          accentMat,
        );
        glowRim.position.z = rz;
        rotor.add(glowRim);
      }

      // Glowing hub medallion
      const hubDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.85, 0.85, 1.65, 16),
        accentMat,
      );
      hubDisc.rotation.x = Math.PI / 2;
      rotor.add(hubDisc);

      // 12 Radial Spokes & 12 Self-Leveling Glass Passenger Gondolas
      const gondolaCount = 12;
      const gondolas: THREE.Group[] = [];
      for (let i = 0; i < gondolaCount; i++) {
        const angle = (i / gondolaCount) * Math.PI * 2;
        const gx = Math.cos(angle) * wheelR;
        const gy = Math.sin(angle) * wheelR;

        // Twin radial spokes
        for (const rz of [-0.72, 0.72]) {
          const spoke = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.045, wheelR, 6),
            legMat,
          );
          spoke.position.set(gx * 0.5, gy * 0.5, rz);
          spoke.rotation.z = angle - Math.PI / 2;
          rotor.add(spoke);
        }

        // Crossbar pivot
        const bar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6),
          legMat,
        );
        bar.rotation.x = Math.PI / 2;
        bar.position.set(gx, gy, 0);
        rotor.add(bar);

        // Passenger Gondola Cabin (counter-rotated each frame to stay upright!)
        const pod = new THREE.Group();
        pod.position.set(gx, gy, 0);
        // Hanging strut
        pod.add(makeBox(0.08, 0.42, 0.08, mats.lightMetal, 0, -0.22, 0, false));
        // Cabin body + glowing glass window belt + roof cap
        pod.add(makeBox(0.76, 0.44, 0.96, mats.darkSteel, 0, -0.78, 0, false));
        pod.add(makeBox(0.78, 0.34, 0.98, windowMat, 0, -0.56, 0, false));
        pod.add(makeBox(0.84, 0.1, 1.04, accentMat, 0, -0.37, 0, false));
        rotor.add(pod);
        gondolas.push(pod);
      }

      model.add(rotor);
      wheelRef.rotor = rotor;
      wheelRef.gondolas = gondolas;

      return { model, roofHeight: 14.0, ringRadius: 5.5 };
    }

    // 🎬 MUSIC VIDEO BOOTH (SINGLE / WEST / EAST) — Sleek glass studio with glowing cobalt portal arch & rooftop rig
    case 'music-video-booth':
    case 'music-video-booth-west':
    case 'music-video-booth-east': {
      model.add(makeBox(6.8, 0.25, 5.4, mats.concreteDeck, 0, 0.12, 0, false));
      // Main studio body
      model.add(makeBox(5.6, 3.0, 4.0, mats.darkSteel, 0, 1.75, -0.25));
      // Wrap-around glowing studio bay window
      model.add(makeBox(5.72, 1.55, 2.8, windowMat, 0, 1.7, -0.25, false));
      // Studio entrance carpet runner
      model.add(makeBox(1.8, 0.06, 1.7, accentMat, 0, 0.28, 2.2, false));

      // Signature glowing rectangular neon camera portal frame at entrance
      model.add(makeBox(0.24, 2.8, 0.24, accentMat, -1.35, 1.65, 1.9, false));
      model.add(makeBox(0.24, 2.8, 0.24, accentMat, 1.35, 1.65, 1.9, false));
      model.add(makeBox(2.94, 0.24, 0.24, accentMat, 0, 3.05, 1.9, false));

      // Rooftop cinema truss frame & 4 miniature stage lights
      model.add(makeBox(5.2, 0.2, 3.6, mats.roofDark, 0, 3.35, -0.25));
      for (const sx of [-1.9, 1.9]) {
        model.add(makeBox(0.16, 1.2, 0.16, mats.lightMetal, sx, 4.0, 0.8));
      }
      model.add(makeBox(4.2, 0.16, 0.16, mats.lightMetal, 0, 4.55, 0.8));
      for (const lx of [-1.2, -0.4, 0.4, 1.2]) {
        model.add(makeBox(0.26, 0.22, 0.32, accentMat, lx, 4.4, 0.92, false));
      }

      // Rooftop marquee sign
      const boothLabel =
        venue.id === 'music-video-booth-west'
          ? 'VIDEO BOOTH W'
          : venue.id === 'music-video-booth-east'
            ? 'VIDEO BOOTH E'
            : 'VIDEO BOOTH';
      const signTex = createSignTexture(boothLabel, cat.accentHex, '#0A162E', 'REC ● LIVE');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 1.05),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 3.9, 1.82);
      model.add(sign);

      return { model, roofHeight: 5.5, ringRadius: 4.5 };
    }

    // 🕶️ VR LASER ARENA — Futuristic faceted octagonal cyber-dome with spinning radar halo
    case 'vr-laser-arena': {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 4.5, 0.26, 8),
        mats.concreteDeck,
      );
      pad.position.y = 0.13;
      pad.receiveShadow = true;
      model.add(pad);

      // Chamfered octagonal cyber-hall
      const hull = new THREE.Mesh(
        new THREE.CylinderGeometry(3.3, 3.7, 2.6, 8),
        mats.darkSteel,
      );
      hull.position.y = 1.55;
      hull.castShadow = true;
      model.add(hull);

      // Faceted futuristic upper dome
      const dome = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 3.35, 1.65, 8),
        mats.slateWall,
      );
      dome.position.y = 3.65;
      dome.castShadow = true;
      model.add(dome);

      // Glowing radial cyber fin ribs
      for (let i = 0; i < 4; i++) {
        const fin = makeBox(7.2, 0.18, 0.16, accentMat, 0, 2.85, 0, false);
        fin.rotation.y = (i / 4) * Math.PI;
        model.add(fin);
      }

      // Airlock entrance tunnel
      model.add(makeBox(2.4, 2.0, 1.8, mats.darkSteel, 0, 1.2, 3.3));
      model.add(makeBox(2.55, 0.16, 1.9, accentMat, 0, 2.25, 3.3, false));
      model.add(makeBox(1.5, 1.4, 0.12, windowMat, 0, 1.0, 4.22, false));

      // Spinning holographic rooftop ring
      const holoRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.75, 0.1, 8, 28),
        accentMat,
      );
      holoRing.position.y = 5.05;
      holoRing.rotation.x = Math.PI / 2.8;
      model.add(holoRing);
      vrSpinnerRef.ring = holoRing;

      const signTex = createSignTexture('VR ARENA', cat.accentHex, '#081529');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.0, 0.78),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 2.85, 3.8);
      model.add(sign);

      return { model, roofHeight: 6.2, ringRadius: 4.8 };
    }

    // 🍔 SMASH BURGER LAB — Industrial container kitchen + striped awning + picnic patio & parasols
    case 'smash-burger-lab': {
      // Warm timber dining patio deck
      model.add(makeBox(7.2, 0.22, 5.8, mats.warmWood, 0, 0.11, 0.2, false));
      // Main shipping-container kitchen body
      model.add(makeBox(5.2, 2.45, 2.6, mats.darkSteel, 0, 1.45, -1.0));
      // Warm glowing order window + serving counter
      model.add(makeBox(3.8, 1.05, 0.18, windowMat, 0, 1.55, 0.34, false));
      model.add(makeBox(4.2, 0.16, 0.55, mats.lightMetal, 0, 1.0, 0.55));

      // Striped amber & cream food-truck market awning
      const awningTex = createAwningTexture('#FF3E8E', '#FBF8F2');
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 0.12, 1.45),
        new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.72 }),
      );
      awning.position.set(0, 2.28, 0.95);
      awning.rotation.x = 0.28;
      awning.castShadow = true;
      model.add(awning);

      // Stainless exhaust chimney & rooftop neon burger marquee
      model.add(makeBox(0.65, 0.75, 0.65, mats.lightMetal, 1.7, 3.05, -1.2));
      const signTex = createSignTexture('SMASH BURGER', cat.accentHex, '#1C1207');
      const signBox = makeBox(4.4, 0.95, 0.22, mats.darkSteel, 0, 3.2, -0.5);
      model.add(signBox);
      const signFace = new THREE.Mesh(
        new THREE.PlaneGeometry(4.2, 0.85),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      signFace.position.set(0, 3.2, -0.37);
      model.add(signFace);
      model.add(makeBox(5.3, 0.12, 2.7, accentMat, 0, 2.72, -1.0, false));

      // 2 Outdoor picnic tables with amber beach parasols
      for (const tx of [-1.85, 1.85]) {
        model.add(makeBox(1.35, 0.12, 0.85, mats.darkWood, tx, 0.72, 1.85));
        model.add(makeBox(0.14, 0.5, 0.7, mats.darkSteel, tx - 0.45, 0.45, 1.85, false));
        model.add(makeBox(0.14, 0.5, 0.7, mats.darkSteel, tx + 0.45, 0.45, 1.85, false));
        // Parasol pole & umbrella cone
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.05, 2.1, 6),
          mats.lightMetal,
        );
        pole.position.set(tx, 1.35, 1.85);
        model.add(pole);
        const umbrella = new THREE.Mesh(
          new THREE.ConeGeometry(1.05, 0.45, 8),
          new THREE.MeshStandardMaterial({ color: '#D97706', roughness: 0.7 }),
        );
        umbrella.position.set(tx, 2.42, 1.85);
        umbrella.castShadow = true;
        model.add(umbrella);
      }

      return { model, roofHeight: 4.4, ringRadius: 4.6 };
    }

    // 🌮 TACO CARTEL — Street cantina with sloped roof, warm festoon bulbs & bar stools
    case 'taco-cartel': {
      model.add(makeBox(6.2, 0.22, 4.8, mats.warmWood, 0, 0.11, 0.2, false));
      // Cantina kitchen hut
      model.add(makeBox(4.6, 2.3, 2.5, mats.slateWall, 0, 1.35, -0.7));
      // Warm amber terracotta accent panels
      model.add(makeBox(4.72, 0.9, 2.58, accentMat, 0, 0.65, -0.7, false));
      // Open kitchen pass-through window
      model.add(makeBox(3.4, 0.95, 0.2, windowMat, 0, 1.65, 0.58, false));

      // Sloped corrugated roof extending over front veranda
      const roof = makeBox(5.6, 0.18, 4.4, mats.roofDark, 0, 2.75, 0.1);
      roof.rotation.x = 0.12;
      model.add(roof);

      // Front wooden pergola posts & glowing festoon bulb string
      for (const px of [-2.4, 2.4]) {
        model.add(makeBox(0.18, 2.35, 0.18, mats.darkWood, px, 1.35, 2.0));
      }
      for (let i = -3; i <= 3; i++) {
        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 6, 6),
          accentMat,
        );
        const sag = (1 - (i * i) / 10) * 0.22;
        bulb.position.set(i * 0.72, 2.38 - sag, 2.02);
        model.add(bulb);
      }

      // Counter barstools
      for (const sx of [-1.4, -0.48, 0.48, 1.4]) {
        const stool = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.18, 0.65, 8),
          mats.darkSteel,
        );
        stool.position.set(sx, 0.52, 1.25);
        model.add(stool);
      }

      const signTex = createSignTexture('TACO CARTEL', cat.accentHex, '#231308');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 0.85),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 3.25, 0.65);
      model.add(sign);

      return { model, roofHeight: 4.3, ringRadius: 4.2 };
    }

    // 🍜 TOKYO STREET RAMEN — Izakaya pavilion with tiered flared roof & glowing paper lanterns
    case 'tokyo-street-ramen': {
      model.add(makeBox(6.2, 0.26, 5.2, mats.concreteDeck, 0, 0.13, 0, false));
      // Warm cedar wood pavilion walls + glowing shoji window band
      model.add(makeBox(4.8, 2.35, 3.6, mats.darkWood, 0, 1.4, -0.2));
      model.add(makeBox(4.92, 1.1, 2.6, windowMat, 0, 1.45, -0.2, false));

      // Distinctive multi-tier Japanese hipped roof
      const lowerEave = new THREE.Mesh(
        new THREE.ConeGeometry(4.1, 1.15, 4),
        mats.roofDark,
      );
      lowerEave.rotation.y = Math.PI / 4;
      lowerEave.position.set(0, 3.05, -0.2);
      lowerEave.castShadow = true;
      model.add(lowerEave);

      const upperEave = new THREE.Mesh(
        new THREE.ConeGeometry(2.55, 0.95, 4),
        mats.darkSteel,
      );
      upperEave.rotation.y = Math.PI / 4;
      upperEave.position.set(0, 3.95, -0.2);
      upperEave.castShadow = true;
      model.add(upperEave);

      // Ridge accent bar
      model.add(makeBox(2.2, 0.16, 0.22, accentMat, 0, 4.45, -0.2, false));

      // Hanging glowing chochin paper lanterns along front eave
      for (const lx of [-1.9, -1.14, -0.38, 0.38, 1.14, 1.9]) {
        const lantern = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 8, 8),
          accentMat,
        );
        lantern.scale.set(0.85, 1.25, 0.85);
        lantern.position.set(lx, 2.25, 1.88);
        model.add(lantern);
      }

      const signTex = createSignTexture('TOKYO RAMEN', '#FB923C', '#1D0F0B');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 0.8),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 3.35, 1.9);
      model.add(sign);

      return { model, roofHeight: 5.1, ringRadius: 4.3 };
    }

    // 🚻 TOALETE / WC (All 3 zones) — Modern architectural sanitation pavilion with individual stalls
    case 'toalete-nord-main':
    case 'toalete-plaza-central':
    case 'toalete-faleza-sud': {
      model.add(makeBox(6.2, 0.22, 4.4, mats.concreteDeck, 0, 0.11, 0, false));
      // Main modular white/light-slate sanitary complex
      model.add(makeBox(5.2, 2.15, 2.5, mats.slateWall, 0, 1.28, -0.35));

      // 5 distinct framed cabin stall doors + glowing cyan status indicator dots
      for (let i = 0; i < 5; i++) {
        const dx = -1.9 + i * 0.95;
        model.add(makeBox(0.72, 1.72, 0.12, mats.darkSteel, dx, 1.08, 0.92, false));
        model.add(makeBox(0.32, 0.1, 0.14, accentMat, dx, 2.06, 0.94, false));
      }

      // Sloped modern shed roof with glowing skylight band
      const roof = makeBox(5.9, 0.18, 3.4, mats.roofDark, 0, 2.58, -0.1);
      roof.rotation.x = -0.1;
      model.add(roof);
      model.add(makeBox(5.6, 0.12, 0.3, accentMat, 0, 2.78, 1.45, false));

      // Exterior washbasin bay on the right end
      model.add(makeBox(0.7, 0.85, 1.6, mats.lightMetal, 2.85, 0.62, -0.3));

      // Queue barrier stanchions in front
      for (const qx of [-1.8, 0, 1.8]) {
        model.add(makeBox(0.1, 0.65, 0.1, mats.lightMetal, qx, 0.52, 1.85, false));
      }
      model.add(makeBox(3.7, 0.08, 0.08, accentMat, 0, 0.78, 1.85, false));

      // Illuminated WC rooftop fascia sign
      const signTex = createSignTexture('WC · TOALETE', cat.accentHex, '#081D29');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.6, 0.82),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 3.15, 0.6);
      model.add(sign);

      return { model, roofHeight: 4.1, ringRadius: 4.0 };
    }

    // 🍹 NEON COCKTAIL BAR — Circular coastal open-air bar with glowing emerald counter & pergola
    case 'neon-cocktail-bar': {
      // Circular wooden beach lounge deck
      const deck = new THREE.Mesh(
        new THREE.CylinderGeometry(4.0, 4.25, 0.26, 20),
        mats.warmWood,
      );
      deck.position.y = 0.13;
      deck.receiveShadow = true;
      model.add(deck);

      // 360° Backlit Emerald Bar Counter Ring
      const barBase = new THREE.Mesh(
        new THREE.CylinderGeometry(2.15, 2.25, 1.05, 16),
        mats.darkSteel,
      );
      barBase.position.y = 0.78;
      barBase.castShadow = true;
      model.add(barBase);

      const barGlowBand = new THREE.Mesh(
        new THREE.CylinderGeometry(2.24, 2.24, 0.24, 16),
        accentMat,
      );
      barGlowBand.position.y = 1.24;
      model.add(barGlowBand);

      // Central illuminated bottle tower
      const bottleTower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.82, 2.1, 10),
        windowMat,
      );
      bottleTower.position.y = 1.95;
      model.add(bottleTower);

      // 6 Slender Canopy Columns + Flared Octagonal Roof + Neon Halo Rim
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const col = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.1, 3.1, 6),
          mats.lightMetal,
        );
        col.position.set(Math.cos(a) * 2.85, 1.8, Math.sin(a) * 2.85);
        model.add(col);
      }

      const canopy = new THREE.Mesh(
        new THREE.ConeGeometry(4.1, 1.1, 8),
        mats.roofDark,
      );
      canopy.position.y = 3.85;
      canopy.castShadow = true;
      model.add(canopy);

      const canopyNeon = new THREE.Mesh(
        new THREE.TorusGeometry(3.85, 0.1, 8, 24),
        accentMat,
      );
      canopyNeon.rotation.x = Math.PI / 2;
      canopyNeon.position.y = 3.32;
      model.add(canopyNeon);

      // Surrounding barstools
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const stool = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.2, 0.65, 8),
          mats.slateWall,
        );
        stool.position.set(Math.cos(a) * 3.1, 0.56, Math.sin(a) * 3.1);
        model.add(stool);
      }

      const signTex = createSignTexture('COCKTAIL BAR', cat.accentHex, '#061F18');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.4, 0.78),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 3.9, 2.65);
      model.add(sign);

      return { model, roofHeight: 5.0, ringRadius: 4.5 };
    }

    // 🌴 SUNSET OASIS LOUNGE — Timber deck with sculpted shade sails, lounge beanbags & lanterns
    case 'sunset-oasis-lounge': {
      model.add(makeBox(7.4, 0.24, 5.6, mats.warmWood, 0, 0.12, 0, false));

      // Compact cold-brew counter pavilion along rear edge
      model.add(makeBox(4.4, 2.0, 1.7, mats.darkWood, 0, 1.2, -1.75));
      model.add(makeBox(3.6, 0.85, 0.18, windowMat, 0, 1.45, -0.85, false));
      model.add(makeBox(4.7, 0.16, 2.0, accentMat, 0, 2.28, -1.75, false));

      // 4 Tilted timber masts holding 2 sculptural cantilevered white shade sails
      const mastCoords: Array<[number, number, number]> = [
        [-3.2, 2.9, 2.1],
        [3.2, 2.9, 2.1],
        [-3.0, 3.4, -1.4],
        [3.0, 3.4, -1.4],
      ];
      for (const [mx, mh, mz] of mastCoords) {
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.11, mh, 6),
          mats.lightMetal,
        );
        mast.position.set(mx, mh * 0.5 + 0.15, mz);
        model.add(mast);
      }

      // Translucent architectural shade sails
      const sailA = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 3.6), mats.creamSail);
      sailA.position.set(-0.6, 3.05, 0.45);
      sailA.rotation.set(-Math.PI / 2 + 0.14, 0, 0.1);
      sailA.castShadow = true;
      model.add(sailA);

      const sailB = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.0), mats.creamSail);
      sailB.position.set(1.4, 2.75, 0.9);
      sailB.rotation.set(-Math.PI / 2 - 0.12, 0, -0.14);
      model.add(sailB);

      // Cozy lounge beanbag pods & low lantern tables
      const podMat = new THREE.MeshStandardMaterial({ color: '#059669', roughness: 0.82 });
      const podCoords: Array<[number, number]> = [
        [-2.1, 1.0], [-1.1, 1.7], [1.1, 1.7], [2.1, 1.0], [-0.4, 0.8], [0.6, 0.6],
      ];
      for (const [px, pz] of podCoords) {
        const pod = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), podMat);
        pod.scale.set(1.15, 0.58, 1.15);
        pod.position.set(px, 0.46, pz);
        model.add(pod);
      }
      // Warm glowing lounge lantern orbs
      for (const [lx, lz] of [[-1.6, 1.3], [1.6, 1.3], [0.1, 1.5]]) {
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), accentMat);
        orb.position.set(lx, 0.56, lz);
        model.add(orb);
      }

      const signTex = createSignTexture('OASIS LOUNGE', cat.accentHex, '#07201A');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 0.82),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 2.85, -0.75);
      model.add(sign);

      return { model, roofHeight: 4.3, ringRadius: 4.7 };
    }

    // 🛍️ NIBIRU OFFICIAL DROP STORE — Two-story offset boutique glass container flagship
    case 'nibiru-official-drop-store': {
      model.add(makeBox(7.2, 0.24, 5.4, mats.concreteDeck, 0, 0.12, 0, false));

      // Ground-floor glass flagship showroom
      model.add(makeBox(5.6, 2.35, 3.6, mats.darkSteel, -0.25, 1.4, -0.2));
      model.add(makeBox(5.72, 1.65, 2.5, windowMat, -0.25, 1.35, -0.2, false));

      // Offset cantilevered upper boutique container!
      model.add(makeBox(5.2, 2.0, 2.8, mats.slateWall, 0.55, 3.55, 0.25));
      model.add(makeBox(5.32, 0.16, 2.92, accentMat, 0.55, 4.62, 0.25, false));
      model.add(makeBox(5.32, 0.14, 2.92, accentMat, 0.55, 2.58, 0.25, false));

      // Cantilevered upper glass window bay
      model.add(makeBox(4.2, 1.15, 0.18, windowMat, 0.55, 3.6, 1.68, false));

      // Rooftop terrace glass railing & illuminated flagship marquee
      const signTex = createSignTexture('NIBIRU DROP', cat.accentHex, '#220914', 'OFFICIAL MERCH');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(4.6, 1.05),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0.55, 5.2, 1.45);
      model.add(sign);

      // Entrance steps & rose accent arch
      model.add(makeBox(2.4, 0.14, 0.85, mats.lightMetal, -0.4, 0.3, 1.95));

      return { model, roofHeight: 6.1, ringRadius: 4.6 };
    }

    // 👟 CUSTOM SNEAKER BAR — Streetwear gallery cube with angled overhang & showcase vitrine
    case 'custom-sneaker-bar':
    default: {
      model.add(makeBox(6.0, 0.24, 4.8, mats.concreteDeck, 0, 0.12, 0, false));
      // Streetwear gallery pavilion
      model.add(makeBox(4.6, 2.55, 3.2, mats.darkSteel, 0, 1.5, -0.2));
      // Wrap-around glowing display vitrine windows
      model.add(makeBox(4.72, 1.45, 2.1, windowMat, 0, 1.45, -0.2, false));

      // Dramatic angled cantilevered canopy overhang
      const roof = makeBox(5.8, 0.24, 4.5, mats.roofDark, 0, 3.05, 0.15);
      roof.rotation.z = -0.07;
      roof.rotation.x = 0.08;
      model.add(roof);

      // Rose neon trim framing the cantilevered overhang
      model.add(makeBox(5.85, 0.14, 0.16, accentMat, 0, 3.05, 2.38, false));
      model.add(makeBox(0.16, 2.65, 0.16, accentMat, -2.35, 1.55, 1.42, false));
      model.add(makeBox(0.16, 2.65, 0.16, accentMat, 2.35, 1.55, 1.42, false));

      // Outdoor bench & glowing art totem
      model.add(makeBox(1.9, 0.4, 0.55, mats.warmWood, 0, 0.42, 1.9));

      const signTex = createSignTexture('SNEAKER BAR', cat.accentHex, '#210A14');
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 0.85),
        new THREE.MeshBasicMaterial({ map: signTex }),
      );
      sign.position.set(0, 3.65, 1.2);
      model.add(sign);

      return { model, roofHeight: 4.7, ringRadius: 4.2 };
    }
  }
}

/**
 * Builds all 17 bespoke festival landmarks & venues and wires live visual state controls.
 */
export function buildFestivalModels(
  scene: THREE.Scene,
  venues: LiveVenue[],
): FestivalModelsResult {
  const root = new THREE.Group();
  root.name = 'festival-models';

  const mats = createSharedMaterials();
  const glowTex = createGlowTexture('rgba(255, 255, 255, 0.9)', 'rgba(255, 255, 255, 0.25)');

  const sweepingBeams: Array<{ mesh: THREE.Mesh; baseRotZ: number; phase: number }> = [];
  const wheelRef: { rotor: THREE.Group | null; gondolas: THREE.Group[] } = {
    rotor: null,
    gondolas: [],
  };
  const vrSpinnerRef: { ring: THREE.Mesh | null } = { ring: null };

  // 1. Entrance Gate Arch
  const entry = buildEntranceGate(mats);
  root.add(entry.group);

  // 2. All 3 Concert Stages
  const stageHandles = new Map<string, StageModelHandle>();
  for (const stage of ALL_STAGE_ANCHORS) {
    const handle = buildStageModel(stage, mats, sweepingBeams);
    root.add(handle.group);
    stageHandles.set(stage.id, handle);
  }

  // 3. All 13 Interactive Venues
  const venueHandles = new Map<string, VenueModelHandle>();
  const pulsingRings: Array<{
    ring: THREE.Mesh;
    beam: THREE.Mesh;
    active: boolean;
    phase: number;
  }> = [];

  venues.forEach((venue, index) => {
    const cat = { accentHex: MAP_CATEGORY_ACCENT[venue.category] };
    const outerGroup = new THREE.Group();
    const pos = coordsToWorld(venue.coords, 0);
    outerGroup.position.copy(pos);

    const accentMat = makeAccentMat(cat.accentHex, 1.0);
    const windowMat = new THREE.MeshStandardMaterial({
      color: '#FDE68A',
      emissive: '#F59E0B',
      emissiveIntensity: 0.45,
      roughness: 0.2,
      metalness: 0.2,
    });

    const { model, roofHeight, ringRadius } = buildVenueGeometry(
      venue,
      mats,
      accentMat,
      windowMat,
      wheelRef,
      vrSpinnerRef,
    );
    outerGroup.add(model);

    // Ground LIVE / Highlight Beacon Ring + soft glow decal
    const ringMat = new THREE.MeshBasicMaterial({
      color: cat.accentHex,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(ringRadius - 0.32, ringRadius, 36),
      ringMat,
    );
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.y = 0.2;
    outerGroup.add(beaconRing);

    const haloMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: cat.accentHex,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const groundHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(ringRadius * 2.5, ringRadius * 2.5),
      haloMat,
    );
    groundHalo.rotation.x = -Math.PI / 2;
    groundHalo.position.y = 0.18;
    outerGroup.add(groundHalo);

    // Subtle translucent upward light column (shown only when highlighted or chained!)
    const beamMat = new THREE.MeshBasicMaterial({
      color: cat.accentHex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beaconBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(ringRadius * 0.45, ringRadius * 0.85, 8.5, 20, 1, true),
      beamMat,
    );
    beaconBeam.position.y = 4.3;
    beaconBeam.visible = false;
    outerGroup.add(beaconBeam);

    tagVenueMeshes(model, venue.id);
    root.add(outerGroup);

    const pulseEntry = {
      ring: beaconRing,
      beam: beaconBeam,
      active: false,
      phase: index * 0.65,
    };
    pulsingRings.push(pulseEntry);

    const baseAccentColor = new THREE.Color(cat.accentHex);
    const chainedColor = new THREE.Color('#2DBE4E');
    const offlineAccentColor = new THREE.Color('#64748B');

    const handle: VenueModelHandle = {
      venueId: venue.id,
      group: outerGroup,
      labelAnchor: coordsToWorld(venue.coords, roofHeight + 0.85),
      setVisualState({ isLive, isChained, isPreview, isDimmed }) {
        const isHighlighted = isChained || isPreview;

        // Keep offline / non-matching venues crisp & visible as architectural models,
        // while LIVE & highlighted venues light up vibrantly!
        if (isChained) {
          accentMat.color.copy(chainedColor);
          accentMat.emissive.copy(chainedColor);
          accentMat.emissiveIntensity = 2.0;
          windowMat.emissiveIntensity = 0.95;
          ringMat.color.copy(chainedColor);
          ringMat.opacity = 0.92;
          haloMat.color.copy(chainedColor);
          haloMat.opacity = 0.55;
          beamMat.color.copy(chainedColor);
          beamMat.opacity = 0.22;
          beaconBeam.visible = true;
          model.position.y = 0.22;
          pulseEntry.active = true;
        } else if (isPreview) {
          accentMat.color.copy(baseAccentColor);
          accentMat.emissive.copy(baseAccentColor);
          accentMat.emissiveIntensity = 2.1;
          windowMat.emissiveIntensity = 0.95;
          ringMat.color.copy(baseAccentColor);
          ringMat.opacity = 0.95;
          haloMat.color.copy(baseAccentColor);
          haloMat.opacity = 0.55;
          beamMat.color.copy(baseAccentColor);
          beamMat.opacity = 0.22;
          beaconBeam.visible = true;
          model.position.y = 0.22;
          pulseEntry.active = true;
        } else if (isLive && !isDimmed) {
          accentMat.color.copy(baseAccentColor);
          accentMat.emissive.copy(baseAccentColor);
          accentMat.emissiveIntensity = 1.35;
          windowMat.emissiveIntensity = 0.65;
          ringMat.color.copy(baseAccentColor);
          ringMat.opacity = 0.58;
          haloMat.color.copy(baseAccentColor);
          haloMat.opacity = 0.34;
          beaconBeam.visible = false;
          model.position.y = 0;
          pulseEntry.active = true;
        } else {
          // Offline or filtered-out: still richly visible architectural twilight building
          accentMat.color.copy(isLive ? baseAccentColor : offlineAccentColor);
          accentMat.emissive.copy(isLive ? baseAccentColor : offlineAccentColor);
          accentMat.emissiveIntensity = isDimmed ? 0.35 : 0.48;
          windowMat.emissiveIntensity = isDimmed ? 0.25 : 0.38;
          ringMat.color.copy(offlineAccentColor);
          ringMat.opacity = 0.14;
          haloMat.opacity = 0.06;
          beaconBeam.visible = false;
          model.position.y = 0;
          pulseEntry.active = false;
        }

        // Lift label anchor slightly when highlighted
        handle.labelAnchor.y = roofHeight + (isHighlighted ? 1.3 : 0.85);
      },
    };

    venueHandles.set(venue.id, handle);
  });

  scene.add(root);

  return {
    root,
    venueHandles,
    stageHandles,
    entryAnchor: entry.labelAnchor,
    setEntryHighlighted: entry.setHighlighted,
    update(elapsedSec: number, reducedMotion: boolean) {
      if (reducedMotion) return;

      // Smoothly spin Nibiru Giant Wheel & keep every passenger gondola upright
      if (wheelRef.rotor) {
        const wheelAngle = elapsedSec * 0.22;
        wheelRef.rotor.rotation.z = wheelAngle;
        for (const pod of wheelRef.gondolas) {
          pod.rotation.z = -wheelAngle;
        }
      }

      // Spin VR Laser Arena holographic rooftop halo
      if (vrSpinnerRef.ring) {
        vrSpinnerRef.ring.rotation.z = elapsedSec * 0.9;
        vrSpinnerRef.ring.rotation.y = elapsedSec * 0.45;
      }

      // Gently sweep festival stage spotlight cones
      for (const b of sweepingBeams) {
        b.mesh.rotation.z = b.baseRotZ + Math.sin(elapsedSec * 0.85 + b.phase) * 0.18;
      }

      // Subtle breathing pulse on LIVE / selected ground beacons
      for (const p of pulsingRings) {
        if (!p.active) {
          p.ring.scale.set(1, 1, 1);
          continue;
        }
        const s = 1 + Math.sin(elapsedSec * 2.6 + p.phase) * 0.055;
        p.ring.scale.set(s, s, 1);
      }
    },
  };
}
