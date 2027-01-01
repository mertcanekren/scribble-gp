import * as THREE from '../vendor/three.min.js';
import { NOISE, makeBall, makeCar, makeClip, makeEraser, makeMug, makePencil, makePin, makeSharpener, painted, paper, random, treeGeometry } from './toys.js';
import { LIMIT, ROAD_HALF } from './track.js';

const PAGE = 380;
const R = ROAD_HALF;
const TITLE = '"Futura", "Avenir Next", system-ui, sans-serif';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const { clamp, damp, lerp, degToRad } = THREE.MathUtils;

/** Last pass: miniature-photo blur, vignette and fine grain. */
const LENS = {
  uniforms: { tDiffuse: { value: null }, uBlur: { value: 0 }, uFocus: { value: 0.45 }, uLow: { value: 1 }, uSize: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uBlur,uFocus,uLow; uniform vec2 uSize; varying vec2 vUv;
    void main(){
      float d = vUv.y-uFocus, k = d>0.0 ? smoothstep(0.1,0.5,d) : smoothstep(0.16,0.5,-d)*uLow;
      vec3 c = texture2D(tDiffuse,vUv).rgb; float rad = uBlur*k*0.0075;
      if (rad > 0.0004) {
        float sum = 1.0; vec2 asp = vec2(uSize.y/uSize.x,1.0);
        for (int i=1;i<20;i++){ float f=float(i), a=f*2.39996; vec3 s=texture2D(tDiffuse, vUv+vec2(cos(a),sin(a))*asp*sqrt(f/19.0)*rad).rgb; float w=0.6+dot(s,vec3(0.5)); c+=s*w; sum+=w; }
        c /= sum;
      }
      vec2 q = vUv-0.5; c = mix(vec3(dot(c,vec3(0.3,0.59,0.11))),c,1.08); c *= 1.0-dot(q,q)*0.42;
      c += (fract(sin(dot(vUv*917.0,vec2(12.9898,78.233)))*43758.5453)-0.5)*0.014;
      gl_FragColor = vec4(c,1.0);
    }`,
};

/** Everything visible: the desk, the page, the drawing, the track, the cars and the camera. */
export class World {
  /**
   * @author Mertcan Ekren
   * @param {HTMLCanvasElement} canvas Target canvas.
   */
  constructor(canvas) {
    this.time = { value: 0 };
    this.quality = Math.min(devicePixelRatio, 1.5);
    this.blurOn = true;
    this.slow = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._s = new THREE.Vector3();
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#4c3626', 900, 2200);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 3000);
    this.look = V(0, 0, 0);
    this.track = null;
    this.trees = [];
    this.skids = { next: 0, last: null };
    this.buildLight();
    this.buildDesk();
    this.buildPage();
    this.buildPool();
    this.player = makeCar(false, this.time);
    this.ghost = makeCar(true, this.time);
    this.scene.add(this.player, this.ghost);
    this.pen = makePencil('#1f4fa8', '#1b2f7a');
    this.pen.scale.setScalar(0.9);
    this.pen.visible = false;
    this.scene.add(this.pen);
    this.showCars(false, false);

    this.composer = new THREE.EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }));
    this.composer.addPass(new THREE.RenderPass(this.scene, this.camera));
    const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(4, 4), 0.12, 0.5, 1.7), size = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => size(Math.round(w / 3), Math.round(h / 3));
    this.composer.addPass(bloom);
    this.composer.addPass(new THREE.OutputPass());
    this.lens = new THREE.ShaderPass(LENS);
    this.composer.addPass(this.lens);
    this.resize();
    this.topView(1);
  }

  /**
   * Adds the window light, the reflections and the blurred room.
   *
   * @author Mertcan Ekren
   */
  buildLight() {
    const sky = new THREE.Scene();
    sky.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 v; void main(){ v=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec3 v; void main(){ vec3 c=mix(vec3(0.55,0.46,0.36),vec3(0.5,0.42,0.36),smoothstep(-0.4,0.1,v.y)); c=mix(c,vec3(0.72,0.78,0.86),smoothstep(0.0,0.9,v.y)); gl_FragColor=vec4(c,1.0); }',
    })));
    const pane = (x, y, z, w, h, power, tint) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sky.add(m); };
    for (const x of [2, 7]) for (const y of [7, 12]) pane(x + 4, y, 7, 4.2, 4.4, 9, '#fff3dc');
    pane(-12, 7, -6, 5, 7, 2.6, '#a9c8ff');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(sky, 0.015).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();
    this.sun = new THREE.DirectionalLight('#ffe6bd', 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 4;
    this.sun.shadow.normalBias = 0.1;
    this.sun.shadow.bias = -0.0003;
    Object.assign(this.sun.shadow.camera, { near: 1, far: 620 });
    this.scene.add(this.sun, this.sun.target);

    const small = document.createElement('canvas'), g = small.getContext('2d'), rand = random(12);
    small.width = 256;
    small.height = 128;
    g.scale(0.125, 0.125);
    const s = g.createLinearGradient(0, 0, 0, 1024);
    s.addColorStop(0, '#4a3c33');
    s.addColorStop(0.5, '#7d6350');
    s.addColorStop(0.8, '#8a6a50');
    s.addColorStop(0.86, '#4c3626');
    s.addColorStop(1, '#3a281b');
    g.fillStyle = s;
    g.fillRect(0, 0, 2048, 1024);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = j ? '#ffe9bd' : '#fff6e0'; g.fillRect(150 + i * 170, 250 + j * 200, 152, 184); }
    g.fillStyle = '#3d2a1d';
    for (const y of [470, 670, 870]) g.fillRect(700, y, 640, 20);
    for (const y of [470, 670, 870]) for (let x = 710; x < 1300; x += 34) { const h = 90 + rand() * 70; g.fillStyle = ['#46706a', '#b04a32', '#dba94d', '#44588a', '#8a5632', '#eadcc0', '#7c2f3a'][Math.floor(rand() * 7)]; if (rand() < 0.88) g.fillRect(x, y - h, 31, h); }
    for (let i = 0; i < 34; i++) { g.fillStyle = ['#48634c', '#6c8a58', '#34503c'][i % 3]; g.beginPath(); g.ellipse(1640 + (rand() - 0.5) * 260, 600 + (rand() - 0.5) * 330, 80, 26, rand() * 3, 0, 7); g.fill(); }
    g.fillStyle = '#c9744a';
    g.fillRect(1580, 730, 120, 150);
    for (const [x, y] of [[1440, 380], [1880, 300]]) { const l = g.createRadialGradient(x, y, 0, x, y, 130); l.addColorStop(0, '#ffdf9e'); l.addColorStop(0.3, '#ffc36acc'); l.addColorStop(1, '#ffb04a00'); g.fillStyle = l; g.fillRect(x - 130, y - 130, 260, 260); }
    // Blown up from a tiny picture, which works as a blur in every browser.
    const room = painted(2048, 1024, (big) => { big.imageSmoothingQuality = 'high'; big.globalAlpha = 1; big.drawImage(small, 0, 0, 2048, 1024); big.globalAlpha = 0.12; for (let i = 0; i < 26; i++) { const t = i * 2.4, r = 6 + i * 1.2; big.drawImage(small, Math.cos(t) * r, Math.sin(t) * r, 2048, 1024); } });
    room.wrapS = THREE.RepeatWrapping;
    room.repeat.x = 3;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(1500, 1500, 1100, 60, 1, true), new THREE.MeshBasicMaterial({ map: room, side: THREE.BackSide, fog: false }));
    wall.position.y = 400;
    this.scene.add(wall);
  }

  /**
   * Adds the wooden desk and the things around the page.
   *
   * @author Mertcan Ekren
   */
  buildDesk() {
    const wood = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4, envMapIntensity: 0.7 });
    wood.onBeforeCompile = (s) => {
      s.vertexShader = 'varying vec3 vP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=position;');
      s.fragmentShader = 'varying vec3 vP;\n' + NOISE + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float row = floor(vP.z/86.0), z = fract(vP.z/86.0); vec2 q = vec2(vP.x*0.006+row*5.7, vP.z*0.05);
        float ring = fbm(q*vec2(1.0,1.7)+fbm(q)*1.8), fine = fbm(vec2(vP.x*0.035,vP.z*1.6)), pore = smoothstep(0.62,0.8,vnoise(vec2(vP.x*0.12,vP.z*3.2)));
        vec3 c = mix(vec3(0.30,0.145,0.06), vec3(0.62,0.36,0.17), smoothstep(0.28,0.72,ring))*(0.78+0.4*fine)*(0.9+0.2*h21(vec2(row,3.0)));
        c *= 1.0-0.35*pore; c *= 0.35+0.65*smoothstep(0.0,0.014,z)*smoothstep(1.0,0.986,z);
        vec2 e = max(abs(vP.xz)-${(PAGE / 2).toFixed(1)}, 0.0); c *= 0.5+0.5*smoothstep(0.0,20.0,length(e));
        diffuseColor.rgb = c;`);
    };
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2), wood);
    desk.position.y = -3.2;
    desk.receiveShadow = true;
    this.scene.add(desk);
    const put = (o, x, z, turn, scale = 1) => { o.position.set(x, -3.2, z); o.rotation.y = turn; o.scale.setScalar(scale); this.scene.add(o); return o; };
    put(makeMug(), 262, -150, 0.7, 1.15);
    put(makePencil('#d49a1c', '#22242a'), 238, 60, 1.35, 2.3).position.y = 2;
    put(makePencil('#b3261e', '#a01c16'), -246, -70, -1.7, 2.3).position.y = 2;
    put(makeEraser(), -250, 96, 0.4, 2.2);
    put(makeBall(3), 236, 176, 0, 2.6);
    put(makeBall(8), -262, -196, 1, 2.1);
    const books = [['#7c2a22', 170, 22, 120], ['#24445c', 156, 17, 112], ['#cfa44a', 140, 14, 104]];
    let y = -3.2;
    for (const [c, w, h, d] of books) {
      const book = new THREE.Group(), cover = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.6, clearcoat: 0.25 });
      const a = new THREE.Mesh(new THREE.RoundedBoxGeometry(w, 2, d, 3, 0.8), cover), b = a.clone(), sheets = new THREE.Mesh(new THREE.BoxGeometry(w - 7, h - 3, d - 7), paper('#efe6cf', {}, 0.5)), spine = new THREE.Mesh(new THREE.RoundedBoxGeometry(3, h, d, 3, 1), cover);
      a.position.y = 1;
      b.position.y = h - 1;
      sheets.position.y = h / 2;
      spine.position.set(-w / 2, h / 2, 0);
      book.add(a, b, sheets, spine);
      book.traverse((o) => { o.castShadow = o.receiveShadow = true; });
      book.position.set(-70 + y, y, -290);
      book.rotation.y = y * 0.012;
      this.scene.add(book);
      y += h;
    }
  }

  /**
   * Adds the squared page with pen doodles, on top of a few more sheets.
   *
   * @author Mertcan Ekren
   */
  buildPage() {
    const ink = painted(2048, 2048, (g) => this.doodle(g));
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, envMapIntensity: 0.65, side: THREE.DoubleSide });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uInk = { value: ink };
      s.vertexShader = 'varying vec3 vP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=position;');
      s.fragmentShader = 'uniform sampler2D uInk; varying vec3 vP;\n' + NOISE + `
        float rule(float x, float w){ float f=fwidth(x), d=abs(fract(x-0.5)-0.5); return smoothstep(w+f,w,d)*min(1.0,w*2.2/max(f,1e-5)+0.25); }\n` + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float soft = fbm(vP.xz*0.09), fibre = fbm(vP.xz*vec2(5.0,1.3))*fbm(vP.xz*vec2(1.2,5.5)+9.0), near = smoothstep(0.5,0.05,fwidth(vP.x));
          vec3 c = vec3(0.80,0.755,0.655)*(0.95+0.08*soft)*(1.0-near*0.16+near*0.42*fibre);
          float grid = max(rule(vP.x/10.0,0.017),rule(vP.z/10.0,0.017))*(0.6+0.55*vnoise(vP.xz*1.7));
          c = mix(c, vec3(0.16,0.36,0.62), grid*0.72);
          c = mix(c, vec3(0.78,0.20,0.19), rule((vP.x+158.0)/400.0,0.0006)*0.75);
          vec4 pen = texture2D(uInk, vec2(vP.x/${PAGE}.0+0.5, 0.5-vP.z/${PAGE}.0));
          c = mix(c, pen.rgb/max(pen.a,0.001), pen.a*(0.72+0.4*vnoise(vP.xz*2.6)));
          diffuseColor.rgb = c;`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpNormal(normal, -vViewPosition, soft*0.5+fibre*0.09*near);');
    };
    const sheet = (lift, curl) => {
      const g = new THREE.PlaneGeometry(PAGE, PAGE, 60, 60).rotateX(-Math.PI / 2), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i), corner = Math.max(0, (x + z) / PAGE - 0.8) * 5, other = Math.max(0, (-x - z) / PAGE - 0.86) * 5;
        p.setY(i, lift + corner ** 2.2 * curl + other ** 2 * curl * 0.5);
      }
      g.computeVertexNormals();
      return g;
    };
    const page = new THREE.Mesh(sheet(0, 24), mat);
    page.receiveShadow = page.castShadow = true;
    this.scene.add(page);
    for (let i = 1; i < 4; i++) {
      const under = new THREE.Mesh(sheet(-i * 0.8, 3), paper('#e6dcc3', {}, 0.6));
      under.rotation.y = i * 0.006 * (i % 2 ? 1 : -1);
      under.position.set(i * 0.9, 0, i * 1.1);
      under.receiveShadow = under.castShadow = true;
      this.scene.add(under);
    }
  }

  /**
   * Draws the bored-in-class sketches on the page.
   *
   * @author Mertcan Ekren
   * @param {CanvasRenderingContext2D} g Canvas of 2048 by 2048.
   */
  doodle(g) {
    const rand = random(44), wob = (n = 5) => (rand() - 0.5) * n;
    g.lineCap = g.lineJoin = 'round';
    const line = (pts, w = 5, c = '#27459acc', close = false) => {
      g.strokeStyle = c;
      for (let k = 0; k < 2; k++) {
        g.lineWidth = w * (0.55 + rand() * 0.35);
        g.beginPath();
        pts.forEach(([x, y], i) => { const a = x + wob(), b = y + wob(); if (i === 0) g.moveTo(a, b); else g.lineTo(a, b); });
        if (close) g.closePath();
        g.stroke();
      }
    };
    const ring = (x, y, r, w, c, a0 = 0, a1 = 6.4) => line(Array.from({ length: 34 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / 33; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; }), w, c);
    const star = (x, y, r) => line(Array.from({ length: 6 }, (_, i) => { const a = -1.57 + i * 2.513; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; }), 4.5);
    const at = (x, y, s, turn, draw) => { g.save(); g.translate(x, y); g.rotate(turn); g.scale(s, s); draw(); g.restore(); };
    at(330, 330, 1.05, 0, () => { ring(0, 0, 52, 5); for (let i = 0; i < 12; i++) { const a = i * 0.5236; line([[Math.cos(a) * 68, Math.sin(a) * 68], [Math.cos(a) * 98, Math.sin(a) * 98]], 5); } ring(-18, -10, 4, 6); ring(18, -10, 4, 6); ring(0, 4, 24, 5, '#27459acc', 0.4, 2.7); });
    at(1750, 330, 1.2, 0.5, () => { line([[0, -110], [34, -50], [34, 50], [-34, 50], [-34, -50]], 5, undefined, true); ring(0, -22, 15, 5); line([[34, 10], [66, 62], [34, 48]]); line([[-34, 10], [-66, 62], [-34, 48]]); line([[-18, 52], [-24, 92], [0, 66], [22, 96], [18, 52]], 6, '#c23a2ccc'); });
    at(1700, 1690, 1.15, -0.08, () => { ring(0, 0, 58, 5); line([[-52, -28], [-60, -84], [-20, -56]]); line([[52, -28], [60, -84], [20, -56]]); ring(-20, -8, 5, 7); ring(20, -8, 5, 7); line([[-6, 12], [0, 18], [6, 12]]); for (const s of [-1, 1]) for (const y of [8, 18, 28]) line([[s * 22, y], [s * 82, y - 9 + (y - 18) * 0.8]], 3); });
    at(360, 1720, 1, 0.06, () => { line([[-110, 26], [-104, -4], [-46, -12], [-16, -46], [44, -46], [72, -10], [112, -2], [114, 26]], 5, undefined, true); ring(-60, 28, 23, 6); ring(64, 28, 23, 6); line([[-34, -14], [-8, -38], [12, -38], [12, -14]], 4, undefined, true); for (let i = 0; i < 3; i++) line([[-140 - i * 12, -4 + i * 18], [-196 - i * 6, -4 + i * 18]], 4); });
    at(1040, 230, 1, 0, () => { line([[-60, 80], [-60, -80]], 6); line([[-60, -80], [70, -66], [70, 14], [-60, 0]], 5, undefined, true); g.fillStyle = '#27459aaa'; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2) g.fillRect(-58 + i * 32, -78 + j * 27 + i * 3.4, 32, 27); });
    at(1040, 1830, 1, 0, () => line(Array.from({ length: 150 }, (_, i) => { const a = i * 0.22; return [Math.cos(a) * i * 0.55, Math.sin(a) * i * 0.55]; }), 4));
    for (const [x, y, r] of [[610, 210, 34], [1420, 280, 26], [1880, 960, 38], [230, 1090, 30], [690, 1850, 28], [1420, 1800, 36], [1850, 1320, 24], [260, 700, 26]]) star(x, y, r);
    g.font = '700 58px "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive';
    g.fillStyle = '#27459acc';
    at(240, 1390, 1, -0.12, () => g.fillText('faster!!', 0, 0));
    at(1640, 760, 1, 0.1, () => { g.fillStyle = '#c23a2ccc'; g.fillText('no brakes', 0, 0); line([[0, 16], [250, 20]], 5, '#c23a2ccc'); });
    const cup = (x, y, r) => { for (let i = 0; i < 420; i++) { const a = rand() * 6.28, d = r + (rand() - 0.5) * 13; g.fillStyle = `rgba(122,72,28,${0.03 + rand() * 0.09})`; g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 3 + rand() * 9, 0, 7); g.fill(); } };
    cup(1560, 1240, 122);
  }

  /**
   * Prepares shavings, confetti, skid marks and soft contact shadows.
   *
   * @author Mertcan Ekren
   */
  buildPool() {
    this.bits = Array.from({ length: 260 }, () => ({ life: 0, p: V(0, 0, 0), v: V(0, 0, 0), s: 1, k: 0 }));
    this.bitMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.34, 0.34, 0.5, 9, 1, true, 0, 2.3), paper('#ffffff', { side: THREE.DoubleSide }), this.bits.length);
    this.bitMesh.frustumCulled = false;
    this.bitMesh.castShadow = true;
    for (let i = 0; i < this.bits.length; i++) this.bitMesh.setColorAt(i, new THREE.Color('#e3bd88'));
    this.scene.add(this.bitMesh);
    this.clearBits();

    const g = new THREE.BufferGeometry();
    this.skidPos = new Float32Array(1400 * 18);
    g.setAttribute('position', new THREE.BufferAttribute(this.skidPos, 3));
    this.skidMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#04050a', side: THREE.DoubleSide, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.skidMesh.frustumCulled = false;
    this.scene.add(this.skidMesh);

    this.blob = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: '#1b120a', alphaMap: painted(128, 128, (c) => { const s = c.createRadialGradient(64, 64, 0, 64, 64, 64); s.addColorStop(0, '#bbbbbb'); s.addColorStop(0.4, '#666666'); s.addColorStop(1, '#000000'); c.fillStyle = s; c.fillRect(0, 0, 128, 128); }) });
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 4).rotateX(-Math.PI / 2), this.blob);
    this.under.renderOrder = 2;
    this.scene.add(this.under);
  }

  /**
   * Hides all flying paper.
   *
   * @author Mertcan Ekren
   */
  clearBits() {
    const none = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
    this.bits.forEach((b, i) => { b.life = 0; this.bitMesh.setMatrixAt(i, none); });
    this.bitMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Shows or hides the cars.
   *
   * @author Mertcan Ekren
   * @param {boolean} player Player visibility.
   * @param {boolean} ghost Ghost visibility.
   */
  showCars(player, ghost) {
    this.player.visible = this.under.visible = player;
    this.ghost.visible = ghost;
  }

  /**
   * Draws the unfinished pen stroke with the pencil at its end.
   *
   * @author Mertcan Ekren
   * @param {Array<[number, number]>} pts Stroke points.
   */
  drawStroke(pts) {
    this.clearStroke();
    if (pts.length < 2) return;
    const pos = [], uv = [], idx = [];
    let len = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 2)], b = pts[Math.min(pts.length - 1, i + 2)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = 1.15 + Math.sin(i * 0.37) * 0.16;
      if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      const nx = (-(b[1] - a[1]) / d) * w, nz = ((b[0] - a[0]) / d) * w;
      pos.push(p[0] - nx, 0.12, p[1] - nz, p[0] + nx, 0.12, p[1] + nz);
      uv.push(-1, len, 1, len);
      if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.strokeMat ||= new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv;\n' + NOISE + 'void main(){ float e=abs(vUv.x)+0.3*(vnoise(vec2(vUv.y*1.7,vUv.x*2.0))-0.5); float a=smoothstep(1.0,0.72,e)*(0.72+0.4*vnoise(vec2(vUv.y*0.8,vUv.x*4.0))); gl_FragColor=vec4(0.022,0.06,0.3,min(a,0.96)); }',
    });
    this.stroke = new THREE.Mesh(g, this.strokeMat);
    this.stroke.renderOrder = 3;
    this.scene.add(this.stroke);
    // The pencil leans to the right like in a right hand; its tip sits exactly on the line.
    const [x, z] = pts.at(-1), dir = V(-0.75, -0.62, -0.5).normalize();
    this.pen.visible = true;
    this.pen.quaternion.setFromUnitVectors(V(1, 0, 0), dir);
    this.pen.position.set(x, 0, z).addScaledVector(dir, -33.2 * 0.9);
  }

  /**
   * Removes the pen stroke.
   *
   * @author Mertcan Ekren
   */
  clearStroke() {
    this.pen.visible = false;
    if (!this.stroke) return;
    this.scene.remove(this.stroke);
    this.stroke.geometry.dispose();
    this.stroke = null;
  }

  /**
   * Removes the current track.
   *
   * @author Mertcan Ekren
   */
  clearTrack() {
    if (this.track) {
      this.scene.remove(this.track);
      this.track.traverse((o) => { if (o.material !== this.blob) { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); } });
    }
    this.track = null;
    this.trees = [];
    this.skidPos.fill(0);
    this.skidMesh.geometry.attributes.position.needsUpdate = true;
    this.clearBits();
    this.showCars(false, false);
  }

  /**
   * Builds road, bridges, gate, trees and stationery around a track.
   *
   * @author Mertcan Ekren
   * @param {object} track Track from buildTrack.
   * @param {string} [surface] Track surface: asphalt, dirt, or ice.
   */
  setTrack(track, surface = 'asphalt') {
    this.clearTrack();
    const group = new THREE.Group(), { n, p, t, h, k, step, length } = track;
    this.lapLength = length;
    const lift = (i) => 0.3 + ((i % n) / n) * 0.1;
    const at = (i, lat, up = 0) => { const j = i % n; return [p[j][0] - t[j][1] * lat, h[j] + lift(i) + up, p[j][1] + t[j][0] * lat]; };
    const ribbon = (profile, uvOf, keep, mat) => {
      const pos = [], uv = [], idx = [], m = profile(0).length;
      for (let i = 0; i <= n; i++) profile(i % n).forEach(([lat, up], j) => { pos.push(...at(i, lat, up)); uv.push(...uvOf(i, lat, j)); });
      for (let i = 0; i < n; i++) if (keep(i)) for (let j = 0; j < m - 1; j++) { const a = i * m + j; idx.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const lanes = [-R, -R * 0.75, -R * 0.5, -R * 0.25, 0, R * 0.25, R * 0.5, R * 0.75, R].map((l) => [l, 0]);
    ribbon(() => lanes, (i, lat) => [lat, i * step], () => true, this.roadMaterial(length, surface));
    const raised = (i) => h[i] > 0.12 || h[(i + 1) % n] > 0.12;
    for (const s of [-1, 1]) {
      ribbon(() => [[s * R, 0], [s * R, -0.34]], (i) => [i * step, 0], (i) => !raised(i), paper('#efe8d6', { side: THREE.DoubleSide }));
      ribbon((i) => [[s * R, 0], [s * R, -Math.min(1.5, h[i] + 0.3)]], (i, lat, j) => [i * step, j], raised, this.cardMaterial());
      ribbon(() => [[s * (R - 0.02), 0], [s * (R + 0.08), 1.05], [s * (R + 0.2), 1.05], [s * (R + 0.16), 0]], (i, lat, j) => [i * step, j], (i) => h[i] > 0.9, this.railMaterial());
    }
    ribbon((i) => [[-R, -Math.min(1.5, h[i] + 0.3)], [R, -Math.min(1.5, h[i] + 0.3)]], (i, lat) => [i * step, lat], raised, paper('#b98f5c', { side: THREE.DoubleSide }));

    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), kerbs = [];
    for (let i = 0; i < n; i++) {
      const isChicane = Boolean(track.chicane?.[i]);
      const sharp = Math.max(k[i], k[(i + 5) % n], k[(i + n - 5) % n]) > 1 / 36;
      if ((sharp || isChicane) && h[i] < 0.7) for (const s of [-1, 1]) kerbs.push([i, s, isChicane]);
    }
    const kerb = new THREE.InstancedMesh(new THREE.RoundedBoxGeometry(step * 1.02, 0.3, 1.05, 2, 0.09), paper('#ffffff'), Math.max(1, kerbs.length));
    kerb.count = kerbs.length;
    kerbs.forEach(([i, s, isChicane], o) => {
      const [x, y, z] = at(i, s * (R - (isChicane ? 0.25 : 0.1)));
      q.setFromAxisAngle(up, -Math.atan2(t[i][1], t[i][0]));
      kerb.setMatrixAt(o, m.compose(V(x, y - 0.02, z), q, V(1 + s * k[i] * 0.4, isChicane ? 1.25 : 1, isChicane ? 1.22 : 1)));
      kerb.setColorAt(o, new THREE.Color(Math.floor(i / 2) % 2 ? (isChicane ? '#e04f16' : '#c22a20') : '#f5eedd'));
    });
    kerb.castShadow = kerb.receiveShadow = true;
    group.add(kerb);

    const clear = (x, z, i = -1) => {
      let best = Infinity;
      for (let j = 0; j < n; j += 2) if (i < 0 || Math.abs(h[j] - h[i]) >= 3) best = Math.min(best, Math.hypot(p[j][0] - x, p[j][1] - z));
      return best;
    };
    this.addBridges(group, track, at, clear);
    this.addGate(group, track, at);
    this.addSigns(group, track, at, clear);
    this.addDecor(group, clear, Math.round(length * 1000));
    this.track = group;
    this.scene.add(group);
    this.setRise(0);
  }

  /**
   * Creates the road surface for asphalt, dirt, or ice.
   *
   * @author Mertcan Ekren
   * @param {number} length Track length.
   * @param {string} [surface] Surface key.
   * @returns {THREE.MeshStandardMaterial} Material.
   */
  roadMaterial(length, surface = 'asphalt') {
    const isDirt = surface === 'dirt';
    const isIce = surface === 'ice';
    const baseVec = isDirt ? 'vec3(0.35,0.20,0.10)' : isIce ? 'vec3(0.46,0.68,0.84)' : 'vec3(0.052,0.058,0.082)';
    const edgeVec = isDirt ? 'vec3(0.92,0.86,0.74)' : isIce ? 'vec3(0.92,0.97,1.0)' : 'vec3(0.86,0.83,0.75)';
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: isDirt ? 0.97 : isIce ? 0.24 : 0.9,
      envMapIntensity: isIce ? 1.15 : 0.55,
      side: THREE.DoubleSide,
    });
    const dash = length / Math.round(length / 9);
    mat.onBeforeCompile = (s) => {
      s.uniforms.uDash = { value: dash };
      s.uniforms.uLen = { value: length };
      s.vertexShader = 'varying vec2 vRoad;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad=uv;');
      s.fragmentShader = 'uniform float uDash,uLen; varying vec2 vRoad;\n' + NOISE + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float lat = vRoad.x, d = vRoad.y, aa = fwidth(lat)+0.004, near = smoothstep(0.12,0.02,fwidth(lat));
          vec2 q = vec2(lat+9.0, mod(d,48.0)); // Short coordinates keep the noise sharp on long tracks.
          float soft = fbm(q*0.7), grain = fbm(q*vec2(9.0,8.0)), hair = vnoise(q*vec2(26.0,5.0))*vnoise(q*vec2(6.0,24.0)+4.0);
          vec3 c = ${baseVec}*(0.8+0.5*soft)*(0.8+0.42*grain);
          c += near*vec3(0.035,0.036,0.042)*smoothstep(0.45,0.8,hair);
          c *= 1.0-0.3*smoothstep(0.9,0.0,abs(abs(lat+0.7*sin(d*0.02))-0.95));
          float chalk = smoothstep(0.22,0.62,fbm(q*vec2(11.0,4.5)))*0.5+0.5, wob = 0.05*(vnoise(vec2(d*0.35,lat>0.0?3.0:8.0))-0.5);
          float edge = smoothstep(0.13+aa,0.13,abs(abs(lat)-${(R - 0.78).toFixed(2)}+wob));
          float cell = abs(fract(d/uDash)-0.5)*uDash, mid = smoothstep(0.13+aa,0.13,abs(lat+wob))*smoothstep(1.9+aa*2.0,1.9,cell);
          c = mix(c, ${edgeVec}, max(edge,mid)*chalk);
          float s0 = d > uLen*0.5 ? d-uLen : d; vec2 sq = vec2(floor((lat+${R.toFixed(1)})/1.1), floor((s0+1.65)/1.1));
          c = mix(c, mix(vec3(0.035,0.04,0.06), vec3(0.88,0.85,0.77), mod(sq.x+sq.y,2.0))*(0.85+0.25*grain), step(abs(s0),1.65));
          diffuseColor.rgb = c;`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpNormal(normal, -vViewPosition, (grain*0.05+hair*0.05)*near);');
    };
    mat.customProgramCacheKey = () => `gp-road-${surface}`;
    return mat;
  }

  /**
   * Creates corrugated cardboard for the sides of a bridge.
   *
   * @author Mertcan Ekren
   * @returns {THREE.MeshStandardMaterial} Material.
   */
  cardMaterial() {
    const mat = new THREE.MeshStandardMaterial({ color: '#c69a64', roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = 'varying vec2 vC;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=uv;');
      s.fragmentShader = 'varying vec2 vC;\n' + NOISE + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float a = 0.5+0.30*sin(vC.x*9.0), line = smoothstep(0.13,0.05,abs(vC.y-a)), liner = max(smoothstep(0.14,0.1,vC.y),smoothstep(0.86,0.9,vC.y));
        float solid = max(line,liner); diffuseColor.rgb *= mix(0.2, 0.9+0.25*vnoise(vC*vec2(6.0,12.0)), solid);`);
    };
    mat.customProgramCacheKey = () => 'gp-card';
    return mat;
  }

  /**
   * Creates the striped paper guard rail.
   *
   * @author Mertcan Ekren
   * @returns {THREE.MeshStandardMaterial} Material.
   */
  railMaterial() {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    mat.onBeforeCompile = (s) => {
      s.vertexShader = 'varying vec2 vC;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=uv;');
      s.fragmentShader = 'varying vec2 vC;\n' + NOISE + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float f = fract((vC.x+vC.y*0.8)/4.4), w = fwidth(vC.x/4.4); float red = smoothstep(0.0,w,f)*smoothstep(0.5+w,0.5,f);
        diffuseColor.rgb = mix(vec3(0.9,0.86,0.77), vec3(0.56,0.035,0.022), red)*(0.88+0.2*vnoise(vC*vec2(7.0,9.0)));`);
    };
    mat.customProgramCacheKey = () => 'gp-rail';
    return mat;
  }

  /**
   * Holds bridges up with crossed ice-cream sticks.
   *
   * @author Mertcan Ekren
   * @param {THREE.Group} group Parent.
   * @param {object} track Track.
   * @param {function} at Position helper.
   * @param {function} clear Distance helper.
   */
  addBridges(group, track, at, clear) {
    const { n, p, t, h, step } = track, spots = [];
    for (let i = 0; i < n; i += Math.max(4, Math.round(11 / step))) if (h[i] > 2.2 && clear(p[i][0], p[i][1], i) > R + 3.4) spots.push(i);
    if (!spots.length) return;
    const stick = new THREE.InstancedMesh(new THREE.RoundedBoxGeometry(1, 1, 1, 3, 0.12), new THREE.MeshStandardMaterial({ map: painted(128, 512, (g) => {
      const r = random(2);
      g.fillStyle = '#dcb682';
      g.fillRect(0, 0, 128, 512);
      for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(140,92,44,${r() * 0.2})`; g.fillRect(r() * 128, 0, 1 + r() * 3, 512); }
    }), roughness: 0.8 }), spots.length * 3);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), basis = new THREE.Matrix4();
    spots.forEach((i, o) => {
      const tall = h[i] - 0.9, side = V(-t[i][1], 0, t[i][0]), along = V(t[i][0], 0, t[i][1]), foot = V(p[i][0], 0, p[i][1]);
      [[-1, 1], [1, -1]].forEach(([a, b], c) => {
        const low = foot.clone().addScaledVector(side, a * R * 0.86), high = foot.clone().addScaledVector(side, b * R * 0.86).setY(tall), dir = high.clone().sub(low), len = dir.length();
        dir.normalize();
        q.setFromRotationMatrix(basis.makeBasis(along, dir, along.clone().cross(dir)));
        stick.setMatrixAt(o * 3 + c, m.compose(low.lerp(high, 0.5).addScaledVector(along, c * 0.5 - 0.25), q, V(0.42, len + 1, 1.25)));
      });
      q.setFromRotationMatrix(basis.makeBasis(along, side, along.clone().cross(side)));
      stick.setMatrixAt(o * 3 + 2, m.compose(foot.clone().setY(tall + 0.05), q, V(1.25, R * 2.1, 0.42)));
    });
    stick.castShadow = stick.receiveShadow = true;
    group.add(stick);
  }

  /**
   * Builds the start gate from two pencils and a banner.
   *
   * @author Mertcan Ekren
   * @param {THREE.Group} group Parent.
   * @param {object} track Track.
   * @param {function} at Position helper.
   */
  addGate(group, track, at) {
    const gate = new THREE.Group(), wide = R + 2.4;
    for (const s of [-1, 1]) {
      const pencil = makePencil(s > 0 ? '#c4231a' : '#1f4fa8', s > 0 ? '#b3180f' : '#1b2f7a');
      pencil.scale.setScalar(0.3);
      pencil.rotation.z = Math.PI / 2;
      pencil.position.set(0, 9, s * wide);
      gate.add(pencil);
    }
    const banner = painted(2048, 420, (g) => {
      g.fillStyle = '#f4ecd8';
      g.fillRect(0, 0, 2048, 420);
      for (let x = 0; x < 2048; x += 64) for (let r = 0; r < 2; r++) { g.fillStyle = (x / 64 + r) % 2 ? '#171c2c' : '#f4ecd8'; g.fillRect(x, r * 48, 64, 48); g.fillRect(x, 324 + r * 48, 64, 48); }
      g.fillStyle = '#c4231a';
      g.font = '800 176px ' + TITLE;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('SCRIBBLE GP', 1024, 214, 1800);
    });
    const cloth = (turn) => {
      const g = new THREE.PlaneGeometry(wide * 2 - 1, 2.9, 40, 6), q = g.attributes.position;
      for (let i = 0; i < q.count; i++) q.setZ(i, Math.sin(q.getX(i) * 0.9) * 0.16 + Math.cos(q.getX(i) * 0.31) * 0.2);
      g.computeVertexNormals();
      const o = new THREE.Mesh(g, paper('#ffffff', { map: banner }));
      o.rotation.y = turn;
      o.position.set(turn > 0 ? 0.03 : -0.03, 12.7, 0);
      o.castShadow = true;
      return o;
    };
    gate.add(cloth(Math.PI / 2), cloth(-Math.PI / 2));
    const flags = ['#c4231a', '#e0a92e', '#1f4fa8', '#3c8a5a'];
    for (let i = 0; i < 13; i++) {
      const u = i / 12, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.52, 0, 0, 0.52, 0.16, -1.15, 0], 3));
      g.computeVertexNormals();
      const o = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: flags[i % 4], side: THREE.DoubleSide, roughness: 0.9 }));
      o.position.set(0, 11.1 - Math.sin(u * Math.PI) * 0.9, (u - 0.5) * (wide * 2 - 2));
      o.castShadow = true;
      gate.add(o);
    }
    const [x, y, z] = at(0, 0), [tx, tz] = track.t[0];
    gate.position.set(x, y - 0.3, z);
    gate.rotation.y = -Math.atan2(tz, tx);
    group.add(gate);
  }

  /**
   * Puts folded arrow signs on the outside of sharp bends.
   *
   * @author Mertcan Ekren
   * @param {THREE.Group} group Parent.
   * @param {object} track Track.
   * @param {function} at Position helper.
   * @param {function} clear Distance helper.
   */
  addSigns(group, track, at, clear) {
    const { n, t, h, k } = track, arrow = painted(256, 256, (g) => {
      g.fillStyle = '#f4ecd8';
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#c4231a';
      g.beginPath();
      for (const [x, y] of [[60, 30], [130, 30], [216, 128], [130, 226], [60, 226], [146, 128]]) g.lineTo(x, y);
      g.fill();
    });
    const mat = paper('#ffffff', { map: arrow }), board = new THREE.PlaneGeometry(2.7, 2.7), back = new THREE.BoxGeometry(2.8, 2.8, 0.1), card = paper('#d9c7a0');
    for (let i = 0; i < n; i += 5) {
      if (k[i] < 1 / 27 || h[i] > 0.4) continue;
      const a = t[(i + n - 4) % n], b = t[(i + 4) % n], right = a[0] * b[1] - a[1] * b[0] > 0 ? 1 : -1, [x, , z] = at(i, -right * (R + 3.2));
      if (clear(x, z) < R + 2.2) continue;
      const sign = new THREE.Group(), face = new THREE.Mesh(board, mat), slab = new THREE.Mesh(back, card);
      face.scale.x = right;
      if (right < 0) face.material = mat;
      face.position.z = 0.06;
      slab.castShadow = true;
      sign.add(face, slab);
      sign.position.set(x, 1.75, z);
      sign.rotation.y = Math.atan2(-t[i][0], -t[i][1]) + right * 0.25;
      sign.rotation.x = -0.08;
      group.add(sign);
    }
    mat.side = THREE.DoubleSide;
  }

  /**
   * Places trees and stationery in free spots.
   *
   * @author Mertcan Ekren
   * @param {THREE.Group} group Parent.
   * @param {function(number, number): number} clear Distance to the nearest road.
   * @param {number} seed Random seed.
   */
  addDecor(group, clear, seed) {
    const rand = random(seed), taken = [], shades = [];
    const free = (x, z, r) => clear(x, z) > r + R + 3 && taken.every((o) => Math.hypot(o[0] - x, o[1] - z) > o[2] + r);
    const place = (o, r, y = 0, flat = r) => {
      for (let tries = 0; tries < 80; tries++) {
        const x = (rand() - 0.5) * PAGE * 0.86, z = (rand() - 0.5) * PAGE * 0.86;
        if (!free(x, z, r)) continue;
        taken.push([x, z, r]);
        o.position.set(x, y, z);
        o.rotation.y = rand() * 6.28;
        group.add(o);
        shades.push([x, z, flat * 2.3]);
        return;
      }
    };
    place(makePencil('#d49a1c', '#22242a'), 31, 2.3, 0);
    place(makePencil('#2c7a55', '#1f6b48'), 31, 2.3, 0);
    place(makeEraser(), 15);
    place(makeSharpener(), 11);
    for (const c of ['#c4231a', '#1f4fa8', '#e0a92e', '#c9ced6', '#2c7a55']) place(makeClip(c), 8, 0.1, 0);
    for (const c of ['#c4231a', '#e0a92e', '#1f4fa8', '#2c7a55']) place(makePin(c), 4, 0, 3);
    place(makeBall(seed % 97), 7);

    const trees = [];
    for (let tries = 0; tries < 1800 && trees.length < 230; tries++) {
      const x = (rand() - 0.5) * (PAGE - 16), z = (rand() - 0.5) * (PAGE - 16), s = 0.7 + rand() ** 2 * 0.95;
      // Clumps look planted, an even spread looks like wallpaper.
      if (Math.sin(x * 0.045 + seed) + Math.sin(z * 0.05 - seed) + rand() * 1.5 < 0.5 || !free(x, z, 2.6 * s)) continue;
      taken.push([x, z, 2.5 * s]);
      shades.push([x, z, 7 * s]);
      trees.push({ x, z, s, a: rand() * 6.28, lean: (rand() - 0.5) * 0.09, wait: rand() });
    }
    const { leaves, trunk } = treeGeometry(), greens = ['#4f9a4a', '#2f7d52', '#86b34a', '#1f6a58', '#c3bd45', '#e08a3a'].map((c) => new THREE.Color(c));
    this.leafMesh = new THREE.InstancedMesh(leaves, paper('#ffffff', { vertexColors: true, side: THREE.DoubleSide, flatShading: true }), Math.max(1, trees.length));
    this.trunkMesh = new THREE.InstancedMesh(trunk, paper('#8a5f3c'), Math.max(1, trees.length));
    trees.forEach((o, i) => this.leafMesh.setColorAt(i, greens[Math.floor(rand() ** 1.5 * greens.length)].clone().offsetHSL(0, 0, (rand() - 0.5) * 0.07)));
    for (const o of [this.leafMesh, this.trunkMesh]) { o.count = trees.length; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; group.add(o); }
    this.trees = trees;

    const m = new THREE.Matrix4(), dark = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.blob, Math.max(1, shades.length));
    dark.count = shades.length;
    shades.forEach(([x, z, r], i) => dark.setMatrixAt(i, m.makeScale(r, 1, r).setPosition(x, 0.06, z)));
    dark.renderOrder = 1;
    group.add(dark);
  }

  /**
   * Folds the track out of the page; the trees pop up one after another.
   *
   * @author Mertcan Ekren
   * @param {number} v From 0 (flat) to 1 (standing).
   */
  setRise(v) {
    if (!this.track) return;
    const spring = (u) => (u >= 1 ? 1 : 1 - Math.cos(u * Math.PI * 1.5) * (1 - u) ** 1.5);
    this.track.scale.y = Math.max(0.002, spring(v));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    this.trees.forEach((o, i) => {
      const s = Math.max(0.001, spring(clamp(v * 1.9 - o.wait * 0.9, 0, 1))) * o.s;
      m.compose(V(o.x, 0, o.z), q.setFromEuler(e.set(o.lean, o.a, o.lean)), V(s, s, s));
      this.leafMesh.setMatrixAt(i, m);
      this.trunkMesh.setMatrixAt(i, m);
    });
    this.leafMesh.instanceMatrix.needsUpdate = this.trunkMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Places a car model and turns its wheels.
   *
   * @author Mertcan Ekren
   * @param {THREE.Group} model Car model.
   * @param {{x: number, y: number, z: number, heading: number, slope: number}} at Position.
   * @param {number} steer Front wheel direction.
   * @param {number} lean Body roll.
   */
  placeCar(model, at, steer = 0, lean = 0) {
    const { front, rolling, last } = model.userData, moved = Math.min(3, Math.hypot(at.x - last.x, at.z - last.z));
    // The road rises by a hair along the lap so that it never flickers against itself; the wheels follow it.
    const road = 0.3 + 0.1 * clamp((at.s || 0) / this.lapLength, 0, 1), lift = road - (road - 0.03) * THREE.MathUtils.smoothstep(Math.abs(at.lat || 0), R, R + 1.4);
    last.set(at.x, 0, at.z);
    model.position.set(at.x, at.y + lift, at.z);
    model.rotation.set(lean, -at.heading, Math.atan(at.slope));
    for (const w of front) w.rotation.y = -steer * 0.42;
    for (const [w, r] of rolling) w.rotation.z -= moved / r;
    if (model === this.player) { this.under.position.set(at.x, at.y + lift + 0.06, at.z); this.under.rotation.set(0, -at.heading, Math.atan(at.slope), 'YZX'); }
  }

  /**
   * Throws up wood shavings and leaves pencil marks while the car slides.
   *
   * @author Mertcan Ekren
   * @param {object} car Car state.
   */
  kick(car) {
    const b = this.bits.find((o) => o.life <= 0), fx = Math.cos(car.heading), fz = Math.sin(car.heading);
    if (b && Math.random() < 0.7) {
      Object.assign(b, { life: 0.9, s: 0.35 + Math.random() * 0.5, k: Math.random() * 9, tint: Math.random() < 0.25 ? '#c4231a' : '#e3bd88' });
      b.p.set(car.x - fx * 1.7 + (Math.random() - 0.5) * 2.2, car.y + 0.5, car.z - fz * 1.7 + (Math.random() - 0.5) * 2.2);
      b.v.set(car.vx * 0.32 + (Math.random() - 0.5) * 5, 4 + Math.random() * 5, car.vz * 0.32 + (Math.random() - 0.5) * 5);
      this.bitMesh.setColorAt(this.bits.indexOf(b), new THREE.Color(b.tint));
      this.bitMesh.instanceColor.needsUpdate = true;
    }
    const y = car.y + (car.off ? 0.05 : 0.34 + 0.1 * clamp(car.s / this.lapLength, 0, 1)), wheels = [-1, 1].map((s) => [car.x - fx * 1.38 - fz * 1.12 * s, car.z - fz * 1.38 + fx * 1.12 * s]);
    const old = this.skids.last;
    if (old && this.time.value - old.time < 0.12) wheels.forEach(([x, z], j) => {
      const [px, pz] = old.wheels[j], d = Math.hypot(x - px, z - pz);
      if (d < 0.05 || d > 4) return;
      const nx = (-(z - pz) / d) * 0.24, nz = ((x - px) / d) * 0.24, o = this.skids.next * 18;
      this.skidPos.set([px - nx, old.y, pz - nz, px + nx, old.y, pz + nz, x + nx, y, z + nz, px - nx, old.y, pz - nz, x + nx, y, z + nz, x - nx, y, z - nz], o);
      this.skids.next = (this.skids.next + 1) % 1400;
      this.skidMesh.geometry.attributes.position.needsUpdate = true;
    });
    this.skids.last = { wheels, y, time: this.time.value };
  }

  /**
   * Fires paper confetti over the finish line.
   *
   * @author Mertcan Ekren
   * @param {object} car Car state.
   */
  celebrate(car) {
    const tints = ['#c4231a', '#e0a92e', '#1f4fa8', '#3c8a5a', '#f4ecd8', '#e07fa0'];
    this.bits.forEach((b, i) => {
      const a = Math.random() * 6.28, f = 5 + Math.random() * 15;
      Object.assign(b, { life: 3.2 + Math.random() * 2, s: 0.7 + Math.random() * 0.9, k: Math.random() * 9 });
      b.p.set(car.x, car.y + 5, car.z);
      b.v.set(Math.cos(a) * f, 13 + Math.random() * 20, Math.sin(a) * f);
      this.bitMesh.setColorAt(i, new THREE.Color(tints[i % tints.length]));
    });
    this.bitMesh.instanceColor.needsUpdate = true;
  }

  /**
   * Height from which the whole page fits.
   *
   * @author Mertcan Ekren
   * @returns {number} Camera height.
   */
  topHeight() {
    return 112 / Math.tan(degToRad(25)) / Math.min(1, this.camera.aspect);
  }

  /**
   * Shows the page from above.
   *
   * @author Mertcan Ekren
   * @param {number} ease 1 jumps there, smaller values glide.
   */
  topView(ease) {
    this.camera.up.set(0, 0, -1);
    this.camera.position.lerp(V(0, this.topHeight(), 0), ease);
    this.look.lerp(V(0, 0, 0), ease);
    this.camera.fov = lerp(this.camera.fov, 50, ease);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.look);
    this.lens.uniforms.uBlur.value *= 1 - ease;
    this.lightAt(0, 0, 230);
  }

  /**
   * Flies from the top view to behind the car, or follows it when v is 1.
   *
   * @author Mertcan Ekren
   * @param {object} car Car state.
   * @param {number} v Flight progress from 0 to 1.
   * @param {number} dt Seconds since the last frame.
   */
  chase(car, v, dt) {
    const e = v * v * (3 - 2 * v), fx = Math.cos(car.heading), fz = Math.sin(car.heading), tall = this.camera.aspect < 1 ? 1.4 : 1, back = (7.6 + Math.max(0, car.speed) * 0.02) * tall;
    const want = V(car.x - fx * back, car.y + 3.9 * tall, car.z - fz * back), ahead = V(car.x + fx * 8, car.y + 1.5, car.z + fz * 8);
    if (v < 1) {
      const top = V(0, this.topHeight(), 0);
      this.camera.position.lerpVectors(top, want, e);
      this.camera.position.y = lerp(top.y, want.y, 1 - (1 - e) ** 2);
      this.look.lerpVectors(V(0, 0, 0), ahead, Math.min(1, e * 1.5));
      this.camera.up.set(0, e, -1 + e).normalize();
      this.lightAt(car.x * e, car.z * e, lerp(230, 80, e));
    } else {
      this.camera.position.lerp(want, 1 - Math.exp(-dt * 8));
      this.look.lerp(ahead, 1 - Math.exp(-dt * 9.5));
      this.camera.up.set(0, 1, 0);
      this.lightAt(car.x + fx * 30, car.z + fz * 30, 80);
    }
    this.camera.fov = damp(this.camera.fov, 50 + Math.max(0, car.speed) * 0.34 * e + (car.boost ? 4.5 * e : 0), 5, dt);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.look);
    Object.assign(this.lens.uniforms.uFocus, { value: 0.42 });
    this.lens.uniforms.uLow.value = 0.5;
    this.lens.uniforms.uBlur.value = this.blurOn ? damp(this.lens.uniforms.uBlur.value, 0.75 * e, 4, dt) : 0;
  }

  /**
   * Circles above the finished track like a camera over a model.
   *
   * @author Mertcan Ekren
   * @param {number} time Seconds.
   * @param {number} dt Seconds since the last frame.
   */
  orbit(time, dt) {
    const far = 178 / Math.min(1, this.camera.aspect * 0.95), a = time * 0.1 + 0.6;
    this.camera.position.lerp(V(Math.sin(a) * far, far * 0.52, Math.cos(a) * far), 1 - Math.exp(-dt * 1.6));
    this.look.lerp(V(0, 0, 0), 1 - Math.exp(-dt * 2.2));
    this.camera.up.set(0, 1, 0);
    this.camera.fov = damp(this.camera.fov, 46, 4, dt);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.look);
    this.lens.uniforms.uFocus.value = 0.47;
    this.lens.uniforms.uLow.value = 1;
    this.lens.uniforms.uBlur.value = this.blurOn ? damp(this.lens.uniforms.uBlur.value, 1.5, 1.5, dt) : 0;
    this.lightAt(0, 0, 230);
  }

  /**
   * Moves the area that receives shadows.
   *
   * @author Mertcan Ekren
   * @param {number} x World x.
   * @param {number} z World z.
   * @param {number} size Half size of the area.
   */
  lightAt(x, z, size) {
    const c = this.sun.shadow.camera;
    this.sun.position.set(x + 130, 170, z + 105);
    this.sun.target.position.set(x, 0, z);
    if (Math.abs(c.right - size) > 0.5) {
      Object.assign(c, { left: -size, right: size, top: size, bottom: -size });
      c.updateProjectionMatrix();
    }
  }

  /**
   * Converts a pointer position to a point on the page.
   *
   * @author Mertcan Ekren
   * @param {number} x Client x.
   * @param {number} y Client y.
   * @returns {[number, number]|null} Page point.
   */
  toPage(x, y) {
    this.camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    const p = ray.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), 0), V(0, 0, 0));
    return p && [clamp(p.x, -LIMIT, LIMIT), clamp(p.z, -LIMIT, LIMIT)];
  }

  /**
   * Fits the drawing buffers to the window.
   *
   * @author Mertcan Ekren
   */
  resize() {
    this.renderer.setPixelRatio(this.quality);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(this.quality);
    this.composer.setSize(innerWidth, innerHeight);
    this.lens.uniforms.uSize.value.set(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Draws one frame.
   *
   * @author Mertcan Ekren
   * @param {number} dt Seconds since the last frame.
   */
  render(dt) {
    this.time.value += dt;
    const m = this._m, q = this._q, e = this._e, sv = this._s;
    let moving = false;
    this.bits.forEach((b, i) => {
      if (b.life <= 0) return;
      moving = true;
      b.life -= dt;
      b.v.y -= dt * 24;
      b.v.multiplyScalar(Math.exp(-dt * 1.3));
      if (b.v.y < -5) b.v.y = -5;
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < 0.25) { b.p.y = 0.25; b.v.set(0, 0, 0); }
      const s = Math.max(0.0001, b.s * Math.min(1, b.life * 3)), spin = b.v.lengthSq() > 0.01 ? b.life * 7 : 0;
      this.bitMesh.setMatrixAt(i, m.compose(b.p, q.setFromEuler(e.set(b.k + spin, b.k * 2, spin * 0.7)), sv.set(s, s, s)));
    });
    if (moving) this.bitMesh.instanceMatrix.needsUpdate = true;
    this.composer.render();
    // Weak graphics chips drop the heavy lens blur first, then resolution if still slow.
    this.slow = dt > 0.03 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 35 && document.hasFocus()) {
      if (this.blurOn) {
        this.blurOn = false;
        this.lens.uniforms.uBlur.value = 0;
        this.slow = 0;
      } else if (this.quality > 0.8) {
        this.quality = Math.max(0.8, this.quality * 0.8);
        this.slow = 0;
        this.resize();
      }
    }
  }
}
