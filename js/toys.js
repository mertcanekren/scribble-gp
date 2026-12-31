import * as THREE from '../vendor/three.min.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** GLSL noise shared by paper, card and wood. */
export const NOISE = `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=0.5; } return s; }
vec3 bumpNormal(vec3 n, vec3 viewPos, float h){
  vec3 sx=dFdx(viewPos), sy=dFdy(viewPos), r1=cross(sy,n), r2=cross(n,sx); float det=dot(sx,r1);
  vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(det)*n-g);
}
`;

/**
 * Creates a repeatable random generator.
 *
 * @author Mertcan Ekren
 * @param {number} seed Start value.
 * @returns {function(): number} Generator with values from 0 to 1.
 */
export function random(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Creates a matte material with visible paper fibres.
 *
 * @author Mertcan Ekren
 * @param {string} color Paper colour.
 * @param {object} options Extra material settings.
 * @param {number} size Fibre size; larger is finer.
 * @returns {THREE.MeshStandardMaterial} Material.
 */
export function paper(color, options = {}, size = 3) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.93, envMapIntensity: 0.6, ...options });
  m.onBeforeCompile = (s) => {
    s.uniforms.uFibre = { value: size };
    s.vertexShader = 'varying vec3 vP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=position;');
    s.fragmentShader = 'uniform float uFibre; varying vec3 vP;\n' + NOISE + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = vec2(vP.x+vP.y*0.7, vP.z-vP.y*0.8)*uFibre;
        float soft = fbm(q), hair = vnoise(q*vec2(9.0,2.0))*vnoise(q*vec2(2.5,11.0));
        diffuseColor.rgb *= 0.86+0.2*soft+0.16*hair;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpNormal(normal, -vViewPosition, (soft*0.05+hair*0.05)/uFibre);');
  };
  m.customProgramCacheKey = () => 'gp-paper';
  return m;
}

/**
 * Places a mesh and turns its shadows on.
 *
 * @author Mertcan Ekren
 * @param {THREE.BufferGeometry} geo Geometry.
 * @param {THREE.Material} mat Material.
 * @param {number} x X.
 * @param {number} y Y.
 * @param {number} z Z.
 * @returns {THREE.Mesh} Mesh.
 */
function part(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/**
 * Paints a texture on a canvas.
 *
 * @author Mertcan Ekren
 * @param {number} w Width.
 * @param {number} h Height.
 * @param {function(CanvasRenderingContext2D): void} draw Painter.
 * @returns {THREE.CanvasTexture} Texture.
 */
export function painted(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Builds the cigar-shaped body of the car as one smooth surface.
 *
 * @author Mertcan Ekren
 * @returns {THREE.BufferGeometry} Body with the nose towards +x; u runs along, v around.
 */
function hull() {
  const rows = [[-2.25, 0.06, 0.07, 0.9], [-2.1, 0.2, 0.19, 0.88], [-1.7, 0.36, 0.33, 0.85], [-1.1, 0.5, 0.42, 0.82], [-0.4, 0.56, 0.44, 0.8], [0.3, 0.55, 0.41, 0.78], [1, 0.48, 0.35, 0.75], [1.6, 0.39, 0.29, 0.72], [2.05, 0.31, 0.235, 0.7], [2.25, 0.25, 0.19, 0.69]];
  const track = (k) => new THREE.CatmullRomCurve3(rows.map((r) => V(r[0], r[k], 0)));
  const wide = track(1), high = track(2), mid = track(3), N = 70, A = 44, pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, w = wide.getPoint(t), h = high.getPoint(t).y, y = mid.getPoint(t).y;
    for (let j = 0; j <= A; j++) {
      const a = (j / A) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 0.88;
      pos.push(w.x, y + Math.sign(c) * Math.abs(c) ** e * h, Math.sign(s) * Math.abs(s) ** e * w.y);
      uv.push(t, j / A);
      if (i < N && j < A) { const p = i * (A + 1) + j; idx.push(p, p + 1, p + A + 1, p + 1, p + A + 2, p + A + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Paints stripe, number and rivets for the car body.
 *
 * @author Mertcan Ekren
 * @returns {THREE.CanvasTexture} Livery.
 */
function livery() {
  return painted(2048, 1024, (g) => {
    g.fillStyle = '#c4160f';
    g.fillRect(0, 0, 2048, 1024);
    g.fillStyle = '#f6efdc';
    for (const y of [0, 1024]) g.fillRect(0, y - 58, 2048, 116);
    g.fillStyle = '#16213f';
    for (const y of [0, 1024]) { g.fillRect(0, y - 84, 2048, 14); g.fillRect(0, y + 70, 2048, 14); }
    g.fillStyle = '#f6efdc';
    g.fillRect(1800, 0, 70, 1024);
    // The two sides are unrolled in opposite directions, so each number is mirrored back.
    for (const [x, y, sx, sy] of [[850, 292, -1, 1], [850, 732, 1, -1]]) {
      g.save();
      g.translate(x, y);
      // The unrolled body is wider than high, so the roundel is squeezed to look round on the car.
      g.scale(sx * 0.92, sy * 1.12);
      g.fillStyle = '#f6efdc';
      g.beginPath();
      g.arc(0, 0, 118, 0, 7);
      g.fill();
      g.lineWidth = 7;
      g.strokeStyle = '#16213f';
      g.stroke();
      g.fillStyle = '#16213f';
      g.font = '800 178px "Futura", "Avenir Next", system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('7', 0, 10);
      g.restore();
    }
    g.fillStyle = '#5a0906';
    for (const x of [640, 1290]) { g.fillRect(x, 0, 3, 1024); for (let y = 8; y < 1024; y += 34) { g.beginPath(); g.arc(x + 12, y, 3.4, 0, 7); g.fill(); } }
    for (let i = 0; i < 7; i++) for (const y of [220, 804]) { g.save(); g.translate(1360 + i * 34, y); g.rotate(0.24); g.fillRect(-6, -52, 12, 104); g.restore(); }
  });
}

/**
 * Creates the toy grand prix car, or its ghost.
 *
 * @author Mertcan Ekren
 * @param {boolean} ghost Whether it is a see-through pencil sketch.
 * @param {{value: number}} time Shared time uniform.
 * @returns {THREE.Group} Car with its nose towards +x; userData holds steering and rolling parts.
 */
export function makeCar(ghost, time) {
  const car = new THREE.Group(), sketch = ghost && new THREE.ShaderMaterial({
    transparent: true, depthWrite: true, uniforms: { uTime: time },
    vertexShader: 'varying vec3 vN,vV; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: `uniform float uTime; varying vec3 vN,vV; void main(){
      float f = pow(1.0-abs(dot(normalize(vN),normalize(vV))),1.6), shade = 0.5+0.5*normalize(vN).y;
      vec2 p = gl_FragCoord.xy; float hatch = smoothstep(0.35,0.65,0.5+0.5*sin((p.x+p.y)*0.55+uTime*2.0)); hatch = mix(hatch,1.0,shade*0.7);
      gl_FragColor = vec4(mix(vec3(0.03,0.16,0.62),vec3(0.35,0.62,1.4),f), clamp(0.2+f*0.85+(1.0-hatch)*0.3,0.0,0.9)); }`,
  });
  const mat = (o) => sketch || new THREE.MeshPhysicalMaterial(o);
  const paint = mat({ map: ghost ? null : livery(), roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.15 });
  const chrome = mat({ color: '#e9ebee', metalness: 1, roughness: 0.16, envMapIntensity: 1.4 });
  const steel = mat({ color: '#7e858e', metalness: 0.9, roughness: 0.42 });
  const rubber = mat({ color: '#17181b', roughness: 0.82 });
  const black = mat({ color: '#0c0d10', roughness: 0.55 });
  const leather = mat({ color: '#5b3118', roughness: 0.6, clearcoat: 0.2 });
  const cream = mat({ color: '#f4ecd6', roughness: 0.3, clearcoat: 1 });
  const add = (geo, m, x, y, z) => { const o = part(geo, m, x, y, z); if (ghost) o.castShadow = o.receiveShadow = false; car.add(o); return o; };
  const rod = (a, b, r, m) => { const d = b.clone().sub(a), o = add(new THREE.CylinderGeometry(r, r, d.length(), 10), m, ...a.clone().lerp(b, 0.5).toArray()); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); };

  add(hull(), paint);
  add(new THREE.CylinderGeometry(1, 1, 0.05, 30).rotateZ(Math.PI / 2).scale(1, 0.165, 0.222), black, 2.24, 0.69, 0);
  add(new THREE.TorusGeometry(1, 0.13, 10, 36).rotateY(Math.PI / 2).scale(0.5, 0.19, 0.25), chrome, 2.25, 0.69, 0);
  for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.03, 0.3, 0.018), chrome, 2.275, 0.69, i * 0.08);
  add(new THREE.SphereGeometry(1, 28, 16).scale(0.56, 0.12, 0.36), black, -0.36, 1.2, 0);
  add(new THREE.TorusGeometry(1, 0.1, 10, 40).rotateX(Math.PI / 2).scale(0.56, 0.5, 0.36), leather, -0.36, 1.215, 0);
  add(new THREE.SphereGeometry(1, 28, 18).scale(0.72, 0.34, 0.25), paint === sketch ? sketch : mat({ color: '#c4160f', roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.05 }), -1.22, 1.16, 0);
  // Driver
  add(new THREE.SphereGeometry(1, 22, 16).scale(0.23, 0.26, 0.31), mat({ color: '#24407c', roughness: 0.85 }), -0.52, 1.28, 0);
  add(new THREE.SphereGeometry(0.255, 30, 22), cream, -0.47, 1.7, 0);
  add(new THREE.SphereGeometry(0.262, 30, 12, 0, Math.PI * 2, 0, 0.42), mat({ color: '#c4160f', roughness: 0.3, clearcoat: 1 }), -0.47, 1.7, 0);
  add(new THREE.SphereGeometry(0.263, 24, 10, Math.PI * 0.72, Math.PI * 0.56, 1.24, 0.5), mat({ color: '#121a26', roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide }), -0.47, 1.7, 0);
  add(new THREE.TorusGeometry(0.17, 0.02, 8, 26).rotateY(Math.PI / 2 - 0.35), black, 0.0, 1.32, 0);
  if (!ghost) {
    const glass = part(new THREE.CylinderGeometry(0.36, 0.44, 0.32, 30, 1, true, Math.PI * 0.18, Math.PI * 0.64), new THREE.MeshPhysicalMaterial({ color: '#cfe4ea', transparent: true, opacity: 0.2, roughness: 0.03, clearcoat: 1, side: THREE.DoubleSide, envMapIntensity: 1.6 }), -0.14, 1.36, 0);
    glass.castShadow = false;
    car.add(glass);
  }
  for (const s of [-1, 1]) {
    const pipe = new THREE.CatmullRomCurve3([V(0.95, 0.86, s * 0.42), V(0.75, 0.86, s * 0.66), V(0.3, 0.8, s * 0.69), V(-1, 0.74, s * 0.66), V(-2.35, 0.78, s * 0.48)]);
    add(new THREE.TubeGeometry(pipe, 50, 0.062, 12), chrome);
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-1.7, 0.755, s * 0.59), V(-2.42, 0.78, s * 0.47)]), 8, 0.09, 14), steel);
    for (const x of [1.42, -1.38]) {
      rod(V(x + 0.24, 0.78, s * 0.3), V(x, 0.7, s * 0.96), 0.026, chrome);
      rod(V(x - 0.24, 0.78, s * 0.3), V(x, 0.7, s * 0.96), 0.026, chrome);
      rod(V(x + 0.18, 0.55, s * 0.26), V(x, 0.5, s * 0.96), 0.026, steel);
      rod(V(x - 0.02, 0.98, s * 0.36), V(x, 0.56, s * 0.84), 0.045, steel);
    }
    add(new THREE.SphereGeometry(0.09, 16, 12).scale(0.5, 0.9, 1.3), chrome, 0.16, 1.32, s * 0.62);
    rod(V(0.12, 1.16, s * 0.46), V(0.15, 1.3, s * 0.6), 0.014, chrome);
  }

  const front = [], rolling = [];
  const wheel = (x, z, r, w) => {
    const turn = new THREE.Group(), roll = new THREE.Group(), h = w / 2;
    turn.position.set(x, r, z);
    const prof = [[r * 0.62, -h * 0.86], [r * 0.7, -h], [r * 0.86, -h * 1.02], [r * 0.97, -h * 0.84], [r, -h * 0.5], [r, h * 0.5], [r * 0.97, h * 0.84], [r * 0.86, h * 1.02], [r * 0.7, h], [r * 0.62, h * 0.86]].map(([a, b]) => new THREE.Vector2(a, b));
    const tyre = part(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(40), 48).rotateX(Math.PI / 2), rubber);
    const bits = [];
    const rim = new THREE.TorusGeometry(r * 0.63, r * 0.05, 10, 44);
    bits.push(rim.clone().translate(0, 0, h * 0.82), rim.clone().translate(0, 0, -h * 0.82), new THREE.CylinderGeometry(r * 0.13, r * 0.13, w * 1.02, 18).rotateX(Math.PI / 2));
    for (let i = 0; i < 18; i++) for (const s of [-1, 1]) bits.push(new THREE.CylinderGeometry(0.0085, 0.0085, r * 0.56, 5).translate(0, r * 0.35, 0).rotateX(s * 0.24).rotateZ((i / 18) * Math.PI * 2 + s * 0.1).translate(0, 0, s * h * 0.62));
    bits.push(new THREE.BoxGeometry(r * 0.5, 0.05, 0.05).translate(0, 0, h * 1.12), new THREE.BoxGeometry(r * 0.5, 0.05, 0.05).translate(0, 0, -h * 1.12));
    const metal = part(THREE.mergeGeometries(bits.map((b) => b.toNonIndexed())), chrome);
    if (ghost) for (const o of [tyre, metal]) o.castShadow = o.receiveShadow = false;
    roll.add(tyre, metal);
    turn.add(roll);
    car.add(turn);
    rolling.push([roll, r]);
    if (x > 0) front.push(turn);
  };
  for (const s of [-1, 1]) { wheel(1.42, s * 1.12, 0.56, 0.4); wheel(-1.38, s * 1.12, 0.64, 0.54); }
  car.rotation.order = 'YZX';
  car.userData = { front, rolling, last: V(0, 0, 0) };
  return car;
}

/**
 * Creates a wooden pencil lying along the x axis with its tip towards +x.
 *
 * @author Mertcan Ekren
 * @param {string} color Lacquer colour.
 * @param {string} lead Lead colour.
 * @returns {THREE.Group} Pencil, 62 units long.
 */
export function makePencil(color, lead) {
  const g = new THREE.Group(), R = 2.6;
  const lacquer = new THREE.MeshPhysicalMaterial({ map: painted(1024, 256, (c) => {
    c.fillStyle = color;
    c.fillRect(0, 0, 1024, 256);
    c.fillStyle = '#e8c766';
    c.font = '700 26px "Futura", "Avenir Next", system-ui, sans-serif';
    for (let y = 0; y < 6; y += 3) c.fillText('SCRIBBLE GP   ·   HB', 110, y * 42.7 + 31);
    c.fillRect(40, 0, 10, 256);
    c.fillRect(58, 0, 4, 256);
  }), roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.12, flatShading: true });
  const body = new THREE.CylinderGeometry(R, R, 42, 6, 1, true);
  const uv = body.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getY(i), uv.getX(i));
  g.add(part(body.rotateZ(-Math.PI / 2), lacquer));
  // The sharpened end has the wavy border a real sharpener leaves behind.
  const cone = new THREE.CylinderGeometry(0.62, R, 9.5, 72, 24, true), p = cone.attributes.position, col = [];
  const wood = new THREE.Color('#d9b07a'), pale = new THREE.Color('#ecd0a2'), skin = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), t = (p.getY(i) + 4.75) / 9.5, hex = 1 / Math.cos(((((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)) - Math.PI / 6));
    const flat = R * 0.866 * hex, r = Math.min(Math.hypot(p.getX(i), p.getZ(i)), flat);
    p.setX(i, Math.cos(a) * r);
    p.setZ(i, Math.sin(a) * r);
    const c = Math.hypot(p.getX(i), p.getZ(i)) >= flat - 0.02 && t < 0.24 ? skin : wood.clone().lerp(pale, 0.5 + 0.5 * Math.sin(a * 13 + t * 5));
    col.push(c.r, c.g, c.b);
  }
  cone.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  cone.computeVertexNormals();
  g.add(part(cone.rotateZ(-Math.PI / 2), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), 25.75));
  g.add(part(new THREE.CylinderGeometry(0.1, 0.62, 2.7, 24).rotateZ(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: lead, roughness: 0.38, metalness: 0.25 }), 31.85));
  const band = [[2.5, 0], [2.66, 0.4], [2.5, 0.8], [2.66, 1.2], [2.5, 1.6], [2.62, 2], [2.62, 3], [2.5, 3.4], [2.66, 3.8], [2.5, 4.2], [2.6, 4.6]].map(([r, y]) => new THREE.Vector2(r, y));
  g.add(part(new THREE.LatheGeometry(new THREE.SplineCurve(band).getPoints(60), 40).rotateZ(Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: '#d9b45c', metalness: 1, roughness: 0.27, side: THREE.DoubleSide }), -20.8));
  const rub = [[0, 5.2], [1.6, 5.1], [2.3, 4.5], [2.45, 3.6], [2.45, 0]].map(([r, y]) => new THREE.Vector2(r, y));
  g.add(part(new THREE.LatheGeometry(rub, 40).rotateZ(Math.PI / 2), paper('#e58a86', { side: THREE.DoubleSide }, 1.6), -25));
  return g;
}

/**
 * Creates the coffee mug.
 *
 * @author Mertcan Ekren
 * @returns {THREE.Group} Mug, 52 units high.
 */
export function makeMug() {
  const g = new THREE.Group(), glaze = new THREE.MeshPhysicalMaterial({ color: '#1e4d5c', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
  const prof = [[0, 0], [17, 0], [20, 1.4], [21.5, 5], [22, 14], [22, 42], [22.3, 50], [21.9, 51.6], [20.9, 51.2], [20.2, 46], [20, 8], [0, 6]].map(([r, y]) => new THREE.Vector2(r, y));
  g.add(part(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(130), 96), glaze));
  g.add(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(21, 41, 0), V(31, 43, 0), V(37, 33, 0), V(34, 19, 0), V(21, 12, 0)]), 60, 3, 20), glaze));
  const coffee = part(new THREE.CircleGeometry(20.2, 72).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: painted(512, 512, (c) => {
    const s = c.createRadialGradient(256, 256, 0, 256, 256, 256);
    s.addColorStop(0, '#5a2f12');
    s.addColorStop(0.72, '#3a1b08');
    s.addColorStop(0.9, '#8a552a');
    s.addColorStop(1, '#b98247');
    c.fillStyle = s;
    c.fillRect(0, 0, 512, 512);
    const r = random(5);
    for (let i = 0; i < 70; i++) { const a = r() * 6.28, d = 215 + r() * 32; c.fillStyle = `rgba(214,168,112,${0.2 + r() * 0.4})`; c.beginPath(); c.arc(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, 2 + r() * 7, 0, 7); c.fill(); }
  }), roughness: 0.08, clearcoat: 1 }), 0, 44, 0);
  g.add(coffee);
  return g;
}

/**
 * Creates an eraser in its printed sleeve.
 *
 * @author Mertcan Ekren
 * @returns {THREE.Group} Eraser.
 */
export function makeEraser() {
  const g = new THREE.Group(), label = painted(1024, 512, (c) => {
    c.fillStyle = '#f4eddc';
    c.fillRect(0, 0, 1024, 512);
    c.fillStyle = '#1f4fa8';
    c.fillRect(0, 0, 340, 512);
    c.fillStyle = '#16213f';
    c.fillRect(684, 0, 340, 512);
    c.font = '800 120px "Futura", "Avenir Next", system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('OOPS', 512, 300, 320);
  });
  g.add(part(new THREE.RoundedBoxGeometry(26, 7, 12, 6, 1.5), paper('#f7f3ea', {}, 0.8), 0, 3.6, 0));
  g.add(part(new THREE.RoundedBoxGeometry(16, 7.5, 12.5, 3, 0.7), new THREE.MeshPhysicalMaterial({ map: label, roughness: 0.55, clearcoat: 0.25 }), -4.5, 3.75, 0));
  return g;
}

/**
 * Creates a steel pencil sharpener with a curl of shaving.
 *
 * @author Mertcan Ekren
 * @returns {THREE.Group} Sharpener.
 */
export function makeSharpener() {
  const g = new THREE.Group(), metal = new THREE.MeshPhysicalMaterial({ color: '#b9bec6', metalness: 1, roughness: 0.3 }), blade = new THREE.MeshPhysicalMaterial({ color: '#eef1f4', metalness: 1, roughness: 0.1 });
  g.add(part(new THREE.RoundedBoxGeometry(13, 5.6, 8, 4, 0.5), metal, 0, 2.8, 0));
  const edge = part(new THREE.BoxGeometry(12, 0.35, 3.6), blade, 0, 5.75, 0.6);
  edge.rotation.x = 0.16;
  g.add(edge, part(new THREE.CylinderGeometry(0.95, 0.95, 0.5, 24), blade, 0.4, 6.1, 0.6), part(new THREE.CylinderGeometry(1.9, 1.9, 0.12, 30).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#0c0d10' }), 6.52, 3, 0));
  const curl = new THREE.PlaneGeometry(1, 1, 90, 4), p = curl.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) + 0.5, v = p.getY(i) + 0.5, a = t * 15, r = 1.6 + t * 1.3 + v * 1.7;
    p.setXYZ(i, -1 + t * 6 + v * 0.8, 1.9 + Math.cos(a) * r * 0.8 + 0.8, 8.2 + Math.sin(a) * r);
    const c = new THREE.Color(v > 0.82 ? '#d8342a' : '#e3bd88');
    col.push(c.r, c.g, c.b);
  }
  curl.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  curl.computeVertexNormals();
  g.add(part(curl, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 })));
  return g;
}

/**
 * Creates a paper clip.
 *
 * @author Mertcan Ekren
 * @param {string} color Wire colour.
 * @returns {THREE.Mesh} Clip.
 */
export function makeClip(color) {
  const pts = [[-5, 1.1], [4, 1.1], [5.4, 0], [4, -1.4], [-5.4, -1.4], [-7, 0.4], [-5.4, 2.2], [5.2, 2.2], [7.2, 0.4], [5.4, -2.2], [-3.4, -2.2]].map(([x, z]) => V(x, 0.34, z));
  return part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.35), 150, 0.3, 10), new THREE.MeshPhysicalMaterial({ color, metalness: 0.75, roughness: 0.22, clearcoat: 0.6 }));
}

/**
 * Creates a push pin.
 *
 * @author Mertcan Ekren
 * @param {string} color Plastic colour.
 * @returns {THREE.Group} Pin stuck in the page.
 */
export function makePin(color) {
  const g = new THREE.Group(), prof = [[0, 0], [2.6, 0.1], [2.8, 0.5], [2.5, 0.9], [1.25, 1.5], [1.05, 3], [1.25, 4.8], [2.1, 5.5], [2.3, 6], [2.1, 6.4], [0, 6.6]].map(([r, y]) => new THREE.Vector2(r, y));
  g.add(part(new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(70), 36), new THREE.MeshPhysicalMaterial({ color, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }), 0, 1.6, 0));
  g.add(part(new THREE.CylinderGeometry(0.22, 0.12, 2.6, 10), new THREE.MeshPhysicalMaterial({ color: '#dfe3e8', metalness: 1, roughness: 0.2 }), 0, 0.6, 0));
  g.rotation.z = 0.16;
  return g;
}

/**
 * Creates a crumpled paper ball.
 *
 * @author Mertcan Ekren
 * @param {number} seed Shape seed.
 * @returns {THREE.Mesh} Ball.
 */
export function makeBall(seed) {
  const noise = new THREE.SimplexNoise({ random: random(seed) }), g = new THREE.IcosahedronGeometry(5.4, 9), p = g.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).multiplyScalar(0.185);
    const r = 1 + Math.abs(noise.noise3d(v.x * 1.6, v.y * 1.6, v.z * 1.6)) * 0.34 - Math.abs(noise.noise3d(v.x * 3.4 + 5, v.y * 3.4, v.z * 3.4)) * 0.26;
    v.multiplyScalar(5.4 * r);
    p.setXYZ(i, v.x, v.y + 4.6, v.z);
  }
  g.computeVertexNormals();
  return part(g, paper('#f3eee0', { flatShading: true }, 0.9));
}

/**
 * Builds one pleated paper cone.
 *
 * @author Mertcan Ekren
 * @param {number} r Radius.
 * @param {number} h Height.
 * @param {number} y Height above the ground.
 * @param {number} folds Number of pleats.
 * @returns {THREE.BufferGeometry} Cone with vertex colours that darken inside the pleats.
 */
function pleated(r, h, y, folds) {
  const pos = [], col = [], n = folds * 2;
  const at = (i, k) => { const a = (i / n) * Math.PI * 2, rr = r * (i % 2 ? 0.7 : 1) * k; return [Math.cos(a) * rr, y + h * (1 - k) - (i % 2 ? 0 : 0.12 * r * k), Math.sin(a) * rr]; };
  const tone = (i, k) => (i % 2 ? 0.55 : 1.02) * (0.72 + 0.32 * k);
  for (let i = 0; i < n; i++) for (const [a, b, c] of [[[i, 0.02], [i + 1, 1], [i, 1]], [[i, 0.02], [i + 1, 0.02], [i + 1, 1]]]) for (const [q, k] of [a, b, c]) { pos.push(...at(q, k)); const t = tone(q, k); col.push(t, t, t); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Returns the paper fir tree, split into foliage and trunk.
 *
 * @author Mertcan Ekren
 * @returns {{leaves: THREE.BufferGeometry, trunk: THREE.BufferGeometry}} Geometries about 11 units high.
 */
export function treeGeometry() {
  return {
    leaves: THREE.mergeGeometries([pleated(3.5, 4.4, 1.9, 13), pleated(2.75, 3.9, 4.5, 12), pleated(1.95, 3.7, 7, 10)]),
    trunk: new THREE.CylinderGeometry(0.42, 0.52, 3, 12).translate(0, 1.5, 0),
  };
}
