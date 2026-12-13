import * as T from 'three';
import { coordsToWorld, FESTIVAL_ROADS } from './mapCoords';
import type { FestivalModelsResult } from './buildVenueModels';

// Stage fins, plaza kinetic sculpture and a flow of tiny pedestrians along the
// existing paths. This ambient motion never contributes to the queue data.
export function lightDistrict(scene: T.Scene, models: FestivalModelsResult) {
  const district = new T.Group();
  scene.add(district);
  const platinum = new T.MeshStandardMaterial({ color: '#adb6cb', metalness: 0.45, roughness: 0.26 });
  const obsidian = new T.MeshStandardMaterial({ color: '#191e2f', metalness: 0.44, roughness: 0.48 });
  const neon = (color: string) => new T.MeshBasicMaterial({ color, toneMapped: false });
  const amber = neon('#ff7022');
  const ice = neon('#d3faff');
  const prism = new T.CylinderGeometry(0.05, 1, 1, 4, 1);
  const rod = new T.CylinderGeometry(0.055, 0.105, 1, 6);
  const glows = document.createElement('canvas');
  glows.width = glows.height = 96;
  const ctx = glows.getContext('2d')!;
  const spot = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  spot.addColorStop(0, 'white');
  spot.addColorStop(0.24, '#ffffff8a');
  spot.addColorStop(1, '#ffffff00');
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, 96, 96);
  const haloTexture = new T.CanvasTexture(glows);
  const glow = (parent: T.Group, color: string, width: number, height: number, y: number) => {
    const m = new T.Mesh(
      new T.PlaneGeometry(width, height),
      new T.MeshBasicMaterial({
        map: haloTexture,
        color,
        depthWrite: false,
        transparent: true,
        opacity: 0.65,
        blending: T.AdditiveBlending,
      }),
    );
    m.position.y = y;
    m.rotation.x = -Math.PI / 2;
    parent.add(m);
  };
  models.stageHandles.forEach(({ group, labelAnchor }, id) => {
    const main = id === 'Main Stage',
      pulse = id === 'Pulse Stage';
    const color = main ? '#ff601e' : pulse ? '#29ffe2' : '#9d84ff';
    const tube = neon(color);
    group.scale.setScalar(main ? 1.38 : pulse ? 1.6 : 1.55);
    labelAnchor.y = main ? 21 : 17;
    for (let j = -6; j <= 6; j++) {
      const a = (j * Math.PI) / 12;
      const h = main
        ? 8 + 6 * Math.pow(Math.sin(j * 1.6), 2)
        : pulse
          ? 7 + Math.sin(j * 0.9) * 3
          : 10 - Math.abs(j) * 0.8;
      const rib = new T.Group();
      rib.position.set(Math.sin(a) * (main ? 8 : 6), 0, -Math.cos(a) * 5.5);
      rib.rotation.z = -a * 0.25;
      rib.rotation.x = -0.18;
      const blade = new T.Mesh(prism, j % 2 ? platinum : obsidian);
      blade.scale.set(1.7, h, 1.3);
      blade.position.y = h * 0.5;
      blade.rotation.y = -a;
      blade.castShadow = true;
      rib.add(blade);
      const edge = new T.Mesh(rod, j % 3 ? tube : ice);
      edge.scale.y = h;
      edge.position.set(0, h * 0.5, 0.68);
      edge.rotation.x = -0.09;
      rib.add(edge);
      group.add(rib);
    }
    glow(group, color, 32, 28, 0.32);
  });
  models.venueHandles.forEach(({ group, labelAnchor }, id) => {
    const wheel = id === 'nibiru-giant-wheel';
    const s = wheel ? 1.54 : id.includes('toalete') ? 1.06 : 1.25;
    group.scale.set(s, wheel ? s : s * 1.23, s);
    labelAnchor.y = labelAnchor.y * group.scale.y + 0.6;
  });
  const tower = new T.Group();
  tower.position.set(0, 0.35, 7.7);
  district.add(tower);
  for (let i = 0; i < 5; i++) {
    const tier = new T.Mesh(
      new T.CylinderGeometry(3.9 - i * 0.39, 4.24 - i * 0.39, 0.48, 12),
      i === 2 ? amber : obsidian,
    );
    tier.position.y = i * 0.44;
    tower.add(tier);
  }
  const orbit = new T.Group();
  orbit.position.y = 7.6;
  tower.add(orbit);
  const center = new T.Mesh(new T.OctahedronGeometry(1.68), platinum);
  center.scale.y = 2.23;
  orbit.add(center);
  for (let i = 0; i < 3; i++) {
    const ring = new T.Mesh(
      new T.TorusGeometry(3.2 + i * 0.64, i === 1 ? 0.18 : 0.11, 8, 56),
      [ice, platinum, amber][i],
    );
    ring.rotation.set(0.14 + i * 0.55, 0.36 + i * 0.65, -0.3);
    orbit.add(ring);
  }
  glow(tower, '#ff5424', 14, 14, 0.38);
  // Edge lighting, grouped into one draw call per material.
  const lanes = FESTIVAL_ROADS.map(
    (road) => new T.CatmullRomCurve3(road.points.map((p) => coordsToWorld(p, 0.28))),
  );
  const dot = new T.SphereGeometry(0.115, 5, 4);
  const marks: T.Vector3[] = [];
  const people = lanes.flatMap((curve, i) => {
    const length = curve.getLength();
    for (let k = 0; k < length; k += 1.3) {
      const t = k / length,
        v = curve.getTangentAt(t);
      for (const dir of [-1, 1])
        marks.push(
          curve
            .getPointAt(t)
            .add(new T.Vector3(-v.z, 0, v.x).multiplyScalar(dir * FESTIVAL_ROADS[i].width * 0.5)),
        );
    }
    return Array.from({ length: Math.ceil(length * 0.65) }, (_, j) => ({
      curve,
      length,
      phase: (j * 0.618 + i * 0.3) % 1,
      speed: (j % 2 ? -1 : 1) * (0.6 + (j % 4) * 0.11),
    }));
  });
  const bollards = new T.InstancedMesh(dot, neon('#ffa25a'), marks.length);
  const tmp = new T.Object3D();
  marks.forEach((v, i) => {
    tmp.position.copy(v);
    tmp.updateMatrix();
    bollards.setMatrixAt(i, tmp.matrix);
  });
  const crowd = new T.InstancedMesh(
    new T.CapsuleGeometry(0.115, 0.35, 2, 5),
    neon('#ffffff'),
    people.length,
  );
  crowd.frustumCulled = false;
  const tones = ['#b5b4da', '#f7a16d', '#ffede2', '#899ab2'].map((c) => new T.Color(c));
  people.forEach((_, i) => crowd.setColorAt(i, tones[i % 4]));
  district.add(crowd, bollards);
  let prev = -1;
  function update(t: number) {
    orbit.rotation.y = t * 0.36;
    orbit.position.y = 7.6 + Math.sin(t) * 0.32;
    if (t - prev < 0.06) return;
    prev = t;
    people.forEach(({ curve, length, phase, speed }, i) => {
      const progress = T.MathUtils.euclideanModulo((t * speed) / length + phase, 1);
      const v = curve.getTangentAt(progress);
      tmp.position.copy(curve.getPointAt(progress));
      const offset = speed * 0.5;
      tmp.position.x -= v.z * offset;
      tmp.position.z += v.x * offset;
      tmp.position.y = 0.56;
      tmp.updateMatrix();
      crowd.setMatrixAt(i, tmp.matrix);
    });
    crowd.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return update;
}
