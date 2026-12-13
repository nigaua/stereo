import { useEffect, useRef } from 'react';
import * as T from 'three';

// Orthographic poster coordinates. The type cuts through the track at z=0.
const path = [
  [690, 219, -350],
  [640, 310, -255],
  [551, 360, -185],
  [416, 339, -110],
  [430, 212, 5],
  [606, 100, 150],
  [738, 71, 120],
  [809, 118, 20],
  [765, 227, -135],
  [580, 322, -90],
  [526, 407, 85],
  [644, 535, 140],
  [876, 587, -75],
  [995, 536, -90],
  [981, 379, -105],
  [890, 337, -140],
  [767, 389, -155],
  [812, 510, 155],
  [831, 633, 193],
  [931, 677, 160],
  [1180, 600, 190],
  [1450, 503, 120],
  [1720, 537, 45],
];
function lettering() {
  const canvas = document.createElement('canvas');
  canvas.width = window.innerWidth < 900 ? 2048 : 4096;
  canvas.height = (canvas.width * 1200) / 4096;
  const ctx = canvas.getContext('2d')!;
  ctx.font = '400 480px Anton';
  ctx.letterSpacing = '-8px';
  const word = 'SETROUTE';
  const m = ctx.measureText(word);
  ctx.scale(
    canvas.width / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight),
    canvas.height / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent),
  );
  ctx.fillStyle = '#faf9f6';
  ctx.fillText(word, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

const vertexShader = `
varying vec3 norm;
varying vec2 coord;
uniform float time;
void main(){
 coord=uv;
 norm=normalize(normalMatrix*normal);
 vec3 p=position;
 // Sweep the track gently without lifting the wordmark.
 p.y+=10.*sin(time+uv.x*14.);
 p.x+=10.*cos(time*.72+uv.x*18.);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const fragmentShader = `
uniform float time;
varying vec3 norm;
varying vec2 coord;
float box(float a,float x,float w,float e){return 1.-smoothstep(w,w+e,abs(a-x));}
void main(){
 // A fluted metal cross-section in a strip-lit studio.
 float u=coord.x;
 float a=coord.y*6.283185+u*4.+.14*sin(time*.8+u*20.);
 vec3 n=normalize(norm);
 vec3 t=normalize(cross(dFdx(n),dFdy(n))+vec3(.000001));
 vec3 side=normalize(dFdx(n)*dFdx(coord.y)+dFdy(n)*dFdy(coord.y)+.000000001*t);
 float flute=.112*sin(13.*a)+.038*sin(24.*a)+.015*sin(58.*a);
 n=normalize(n+flute*side);
 vec3 r=reflect(vec3(0.,0.,-1.),n);
 float f=r.y*.74+r.x*.44+.26*r.z+.07*sin(8.*u+time*.6);
 float g=dot(r,vec3(-.72,.34,.65));
 float chrome=.075+.125*pow(.5+.5*sin(26.*f),4.);
 chrome+=.75*box(f,.53,.065,.13)+.52*box(f,-.68,.04,.16);
 chrome+=.7*box(f,.12,.02,.025)+.42*box(f,-.39,.012,.05);
 chrome*=.3+.7*smoothstep(-.8,.4,g);
 chrome+=.94*box(g,.8,.03,.095)+.47*box(g,-.85,.012,.03);
 chrome+=.44*pow(1.-abs(n.z),4.);
 chrome*=.7+.3*smoothstep(-1.,1.,sin(a*13.));
 float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
 vec3 col=vec3(.011,.013,.022)+chrome*vec3(.97,.984,1.)+grain*.022;
 float seam=abs(asin(sin(a*1.5+.7)));
 float lit=pow(max(0.,cos(44.*u-time*2.)),14.);
 col*=.36+.64*smoothstep(.04,.18,seam);
 col+=vec3(1.,.125,.008)*(.63+lit*.37)*exp(-seam*6.);
 col+=vec3(1.,.31,.04)*box(seam,0.,.023,.022);
 col+=vec3(1.,.66,.31)*box(seam,0.,.009,.008)*(.5+lit);
 gl_FragColor=vec4(col,1.);
}`;
export default function OrbitTitle({
  angle = 0,
  type = true,
  reset = 0,
}: {
  angle?: number;
  type?: boolean;
  reset?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const redraw = useRef(() => {});
  useEffect(() => redraw.current(), [angle, reset]);
  const target = useRef(angle);
  target.current = angle;
  useEffect(() => {
    const canvas = ref.current!;
    const parent = canvas.parentElement!;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return;
    }
    const camera = new T.OrthographicCamera(-750, 750, 375, -375, 1, 2600);
    camera.position.z = 1500;
    const scene = new T.Scene();
    const line = new T.CatmullRomCurve3(path.map(([x, y, z]) => new T.Vector3(x - 750, 375 - y, z)));
    const tube = new T.TubeGeometry(line, 460, 50, 72);
    const metal = new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { time: { value: 0 } },
    });
    const sculpture = new T.Mesh(tube, metal);
    scene.add(sculpture);
    const ink = new T.MeshBasicMaterial({ alphaTest: 0.5 });
    const title = new T.Mesh(new T.PlaneGeometry(1440, 403), ink);
    title.position.y = 44;
    const clock = performance.now();
    let disposed = false,
      frame = 0,
      x = 0,
      y = 0,
      drag: number | null = null,
      turn = 0,
      spin = 0,
      dragStart = 0,
      visible = true,
      ready = false;
    const render = (now: number) => {
      frame = 0;
      if (disposed || !visible || !ready || document.hidden) return;
      const elapsed = (now - clock) / 1000,
        time = reduce.matches ? 0 : elapsed;
      const phase = reduce.matches ? 0 : Math.pow(Math.max(0, 1 - elapsed / 1.35), 4);
      const ease = reduce.matches ? 1 : 0.075;
      const dest = turn + target.current * 0.29 + x * 0.16;
      spin += (dest - spin) * ease;
      sculpture.rotation.y = spin + 0.044 * Math.sin(time * 0.6) - phase * 0.48;
      sculpture.rotation.x += (y * 0.17 + 0.06 * Math.sin(time * 0.56) - sculpture.rotation.x) * ease;
      sculpture.rotation.z = 0.028 * Math.sin(time * 0.48) + phase * 0.29;
      metal.uniforms.time.value = time * 0.75;
      renderer.render(scene, camera);
      canvas.classList.add('polished');
      if (!reduce.matches) wake();
    };
    function wake() {
      if (!frame) frame = requestAnimationFrame(render);
    }
    redraw.current = () => {
      turn = 0;
      x = 0;
      y = 0;
      wake();
    };
    const resize = new ResizeObserver(() => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.65));
      renderer.setSize(canvas.clientWidth || 1, canvas.clientHeight || 1, false);
      wake();
    });
    resize.observe(canvas);
    const observer = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      wake();
    });
    observer.observe(canvas);
    const move = (e: PointerEvent) => {
      if (reduce.matches) return;
      const box = canvas.getBoundingClientRect();
      x = (e.clientX - box.left) / box.width - 0.5;
      y = (e.clientY - box.top) / box.height - 0.5;
      if (drag !== null) {
        turn = Math.max(-0.55, Math.min(0.55, dragStart + (e.clientX - drag) * 0.003));
        wake();
      }
    };
    function down(e: PointerEvent) {
      if (e.target === canvas) {
        drag = e.clientX;
        dragStart = turn;
        canvas.setPointerCapture(e.pointerId);
      }
    }
    function release() {
      drag = null;
    }
    parent.addEventListener('pointermove', move);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('lostpointercapture', release);
    document.addEventListener('visibilitychange', wake);
    reduce.addEventListener('change', wake);
    document.fonts.load('400 120px Anton').then(() => {
      if (disposed) return;
      if (type) {
        ink.map = lettering();
        scene.add(title);
      }
      ready = true;
      wake();
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resize.disconnect();
      observer.disconnect();
      document.removeEventListener('visibilitychange', wake);
      reduce.removeEventListener('change', wake);
      parent.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('lostpointercapture', release);
      tube.dispose();
      metal.dispose();
      title.geometry.dispose();
      ink.map?.dispose();
      ink.dispose();
      renderer.dispose();
    };
  }, [type]);
  return <canvas aria-hidden="true" ref={ref} className="orbit-art" />;
}
