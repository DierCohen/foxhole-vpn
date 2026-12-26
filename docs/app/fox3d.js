// The hero's fox: the logo's, its head in 3D (WebGL; foxmodel.js), lit by the connection's colors (--a1, --a2) and
// in a mood for each phase (body[data-phase]): asleep when off, searching while busy, awake and watching the pointer
// when connected, its eyes sparkling in a ring of stars in whole-system mode; looking slowly about while connected with
// no internet (body[data-lost]); sad, in tears, when the account hasn't turned on Firefox's VPN (body[data-unentitled]).
// In the light theme (<html data-theme="light">, theme.js) it's in daylight: asleep a silver fox, not a moonlit one, and
// its points of light are drawn in colors that show on white.
// Without WebGL the orb keeps its power icon, and with Reduce Motion (<html data-motion="still">, app.js renderMotion):
// then it lets go of its WebGL context, so nothing's drawn on the GPU, and takes it again once motion's back. Till the
// core first says (data-motion none yet, the very first start), it waits.
(() => {
  const canvas = document.querySelector("#fox3d");
  const wrap = canvas.closest(".orb-wrap");
  let gl = null; // once motion's known, and full

  // The model (foxmodel.js): x right, y up, z toward the viewer. A right half, the left its mirror image
  const MODEL = window.FOX_MODEL;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const add = (a, b) => a.map((v, i) => v + b[i]);
  const flip = ([x, y, z]) => [-x, y, z];

  // ── WebGL ─────────────────────────────────────────────────────────────────────────────────────────────────
  // Where its vertices go: an ear bends at its base (uEar: forward; uDroop: out), an eye's lids close (uOpen) and
  // droop (uRed). The eyes are as if a little nearer (uLift), so the face never comes through them.
  const MESH_VS = `
    attribute vec4 aPos, aShut, aSad, aNormal, aColor;
    uniform mat4 uModel, uView; uniform vec3 uEarAt, uEyeAt; uniform float uSide, uEar, uDroop, uEye, uLift;
    uniform mediump float uOpen, uRed; // mediump: the fragment shader's precision, as it uses it too
    varying vec3 vNormal, vColor, vWorld; varying vec2 vEye; varying float vKind, vSky;
    vec2 spin(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
    void main() {
      vec4 at = mix(aPos, mix(aShut, mix(aPos, aSad, uRed), uOpen), uEye) / ${MODEL?.scale}.0;
      vec3 p = at.xyz, n = aNormal.xyz;
      vEye = (p.xy - uEyeAt.xy) * vec2(uSide, 1.0) / vec2(0.113, 0.133); // from an eye's middle: -1 to 1 across, and up
      float ear = at.w * uEar, droop = at.w * -uDroop;
      p -= uEarAt;
      p.yz = spin(p.yz, ear); n.yz = spin(n.yz, ear);
      p.xy = spin(p.xy, droop); n.xy = spin(n.xy, droop);
      p += uEarAt;
      p.x *= uSide; n.x *= uSide;
      vec4 w = uModel * vec4(p, 1.0), near = uView * (w + vec4(0.0, 0.0, uLift, 0.0));
      vWorld = w.xyz; vNormal = (uModel * vec4(n, 0.0)).xyz; vColor = aColor.rgb; vSky = aColor.a;
      vKind = floor(aNormal.w * 127.5);
      gl_Position = uView * w;
      gl_Position.z = near.z / near.w * gl_Position.w;
    }`;
  // Soft, as a toy's: a warm light from the top left, its shadows as warm, deeper where little of the sky's seen
  // (vSky); the phase's second color filling from the right, a rim of its first, a sheen; the eyes and nose glossy.
  // Asleep, the colors drain away to a moonlit grey (uSat), silver by day (uDay). In whole-system mode the eyes are alight (uGlowAmt) and sparkle
  // (uStars: where in an eye each star is, how big and how bright).
  const MESH_FS = `
    precision mediump float;
    varying vec3 vNormal, vColor, vWorld; varying vec2 vEye; varying float vKind, vSky;
    uniform vec3 uRim, uFill; uniform vec4 uStars[3];
    uniform float uDay, uSat, uLight, uRimAmt, uGlowAmt, uScan, uScanY, uOpen, uRed, uUnder;
    float star(vec2 p) { // four-pointed, in a little light of its own
      p = abs(p);
      return smoothstep(-0.02, 0.3, 1.0 - sqrt(p.x + 0.002) - sqrt(p.y + 0.002)) + 0.2 * exp(-6.0 * dot(p, p));
    }
    void main() {
      vec3 n = normalize(vNormal), v = normalize(vec3(0.0, 0.0, 7.0) - vWorld);
      vec3 key = normalize(vec3(-0.42, 0.65, 0.7)), fill = normalize(vec3(0.9, -0.1, 0.35));
      float lit = smoothstep(0.0, 0.92, dot(n, key) * 0.5 + 0.5) * mix(0.5, 1.0, vSky);
      float shine = max(dot(n, normalize(key + v)), 0.0), graze = clamp(1.0 - dot(n, v), 0.0, 1.0);
      vec3 grey = dot(vColor, vec3(0.3, 0.59, 0.11)) * vec3(0.9, 0.93, 1.16);
      vec3 base = mix(mix(grey, 0.34 + grey * vec3(0.66, 0.62, 0.62), uDay * step(vKind, 0.5)), vColor, uSat);
      base = mix(base, pow(dot(base, vec3(0.5, 0.35, 0.15)), 2.0) * vec3(1.05, 0.13, 0.18), uRed); // sad: its fur gone dark red
      vec3 dusk = mix(mix(vec3(0.4, 0.4, 0.56), vec3(0.56, 0.52, 0.74), uDay), mix(vec3(0.7, 0.36, 0.34), vec3(0.8, 0.45, 0.4), uDay), uSat); // its shadows
      vec3 c = base * mix(dusk, vec3(1.04), lit) * uLight;
      c += base * uFill * max(dot(n, fill), 0.0) * 0.1 * uLight;
      c += (pow(shine, 24.0) * 0.16 + pow(shine, 5.0) * 0.02) * uLight;
      c += uRim * uRimAmt * pow(graze, 4.0) * 0.5 * mix(0.35, 1.0, vSky);
      if (vKind > 0.5) c += pow(shine, 60.0) * uLight * (vKind < 1.5 ? 0.45 * uOpen : 0.75);
      // the orb's light on it from below: what faces down, and brightest along the edge of its jaw
      float low = (1.0 - smoothstep(-0.6, 0.3, vWorld.y)) * uUnder;
      vec3 lamp = uRim * mix(vec3(1.0), uRim, 0.75);
      c = mix(c, lamp * (0.5 + 0.65 * max(c.r, c.g)), min(low * 0.95 * pow(clamp(0.35 - 0.65 * n.y, 0.0, 1.0), 2.4), 0.92));
      c = mix(c, mix(lamp, uRim, 0.4) * 1.25, min(low * 0.6 * pow(graze, 2.0) * smoothstep(-0.1, 0.5, -n.y), 1.0));
      c += uRim * uScan * smoothstep(0.22, 0.0, abs(vWorld.y - uScanY)) * 0.55;
      if (vKind > 1.5 && vKind < 2.5) c = vec3(1.0); // a glint
      else if (vKind > 0.5 && vKind < 1.5) { // an eye: alight, a crescent of the orb's light low in it, gold (Relay's: lilac), then stars
        float moon = (1.0 - smoothstep(0.72, 1.04, length((vEye + vec2(0.0, 0.07)) / vec2(0.76, 0.78)))) *
          smoothstep(0.7, 1.22, length((vEye - vec2(0.0, 0.26)) / vec2(0.74, 0.7))) * (0.23 + 0.67 * uRimAmt);
        float relay = smoothstep(0.4, 0.9, uRim.b);
        vec3 deep = mix(vec3(0.76, 0.29, 0.03), vec3(0.45, 0.16, 0.76), relay), gold = mix(vec3(1.0, 0.76, 0.27), vec3(0.87, 0.66, 1.0), relay);
        vec3 glow = mix(mix(deep, gold, smoothstep(0.12, 0.6, moon)), vec3(1.0, 0.97, 0.88), 0.65 * smoothstep(0.6, 1.0, moon));
        c = mix(c, glow, smoothstep(0.0, 0.4, moon) * uGlowAmt * uOpen);
        for (int i = 0; i < 3; i++) c = mix(c, vec3(1.0), min(star((vEye * vec2(0.85, 1.0) - uStars[i].xy) / uStars[i].z) * uStars[i].w, 1.0));
      }
      gl_FragColor = vec4(c, 1.0);
    }`;
  // Points of light: a bright core in a soft halo, and for a star (aSpark), four rays. They add to what's behind them;
  // by day (uDay), as nothing can be added to white, they cover it
  const DOT_VS = `
    attribute vec3 aPos; attribute vec4 aColor; attribute float aSize, aSpark;
    uniform mat4 uView; uniform float uPx;
    varying vec4 vColor; varying float vSpark;
    void main() { vec4 p = uView * vec4(aPos, 1.0); gl_Position = p; gl_PointSize = aSize * uPx / p.w; vColor = aColor; vSpark = aSpark; }`;
  const DOT_FS = `
    precision mediump float;
    varying vec4 vColor; varying float vSpark; uniform float uDay;
    void main() {
      vec2 c = (gl_PointCoord - 0.5) * 2.0;
      float d = dot(c, c);
      float a = exp(-d * 16.0) + exp(-d * 3.5) * 0.4;
      a += vSpark * (exp(-abs(c.x) * 26.0 - abs(c.y) * 2.8) + exp(-abs(c.y) * 26.0 - abs(c.x) * 2.8));
      a *= smoothstep(1.0, 0.7, max(abs(c.x), abs(c.y))) * vColor.a;
      a = mix(a, min(a, 1.0), uDay);
      gl_FragColor = vec4(vColor.rgb * a, a * mix(0.75, 1.0, uDay));
    }`;

  // A vertex: where it is and how much an ear's (16-bit numbers; an eye's also where it is shut, and sad), then bytes:
  // which way it faces and its kind (0 fur, 1 eye, 2 glint, 3 nose), its color and how much of the sky it sees
  const PLACE = ["aPos", "aShut", "aSad"];
  let mesh, dots, parts, dotBuf;
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.bindAttribLocation(p, 0, "aPos"); // always an array's, as the first should be
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const loc = (name) => (name[0] === "a" ? gl.getAttribLocation(p, name) : gl.getUniformLocation(p, name));
    return { p, at: new Proxy({}, { get: (c, name) => (c[name] ??= loc(name)) }) };
  }
  function init() {
    mesh = program(MESH_VS, MESH_FS);
    dots = program(DOT_VS, DOT_FS);
    parts = {};
    for (const name of ["head", "eyes", "glints"]) {
      const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const load = (kind, data) => {
        const b = gl.createBuffer();
        gl.bindBuffer(kind, b);
        gl.bufferData(kind, data, gl.STATIC_DRAW);
        return b;
      };
      const { count, verts, faces } = MODEL[name];
      parts[name] = { count, places: name === "head" ? 1 : 3, verts: load(gl.ARRAY_BUFFER, bytes(verts)), faces: load(gl.ELEMENT_ARRAY_BUFFER, bytes(faces)) };
    }
    dotBuf = gl.createBuffer();
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }

  // ── Matrices, column-major ────────────────────────────────────────────────────────────────────────────────
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  };
  const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const grow = (s) => new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
  const turn = ([x, y, z], a) => {
    const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    return new Float32Array([t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
      t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]);
  };
  const toward = (p, d) => p.map((v, i) => v + ((i === 2 ? CAM : 0) - v) * (d / (CAM - p[2]))); // a point d nearer the viewer, seen where it was
  const apply = (m, [x, y, z]) => [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
  const FOV = 0.46, CAM = 7; // ≈ 26°, from 7 units away
  const perspective = (aspect) => {
    const f = 1 / Math.tan(FOV / 2), near = 2, far = 12;
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
  };

  // ── Moods: where each phase takes the fox; what's drawn eases toward it ───────────────────────────────────
  const MOODS = {
    off: { pitch: -0.34, roll: 0.13, ear: -0.3, droop: 0.3, open: 0, sat: 0.14, light: 0.72, rim: 0.55, glow: 0, under: 0.6, scan: 0, search: 0, watch: 0, gather: 0, drift: 0, stars: 0, breathe: 1, lift: 0.06, tears: 0 },
    busy: { pitch: 0.03, roll: 0, ear: 0.22, droop: 0, open: 1, sat: 1, light: 1, rim: 0.9, glow: 0, under: 0.85, scan: 1, search: 1, watch: 0.2, gather: 1, drift: 0, stars: 0, breathe: 0.3, lift: 0.02, tears: 0 },
    on: { pitch: 0, roll: 0, ear: 0.08, droop: 0, open: 1, sat: 1, light: 1, rim: 0.8, glow: 0, under: 1, scan: 0, search: 0, watch: 1, gather: 0, drift: 1, stars: 0, breathe: 0.5, lift: 0, tears: 0 },
    global: { pitch: 0.07, roll: 0, ear: 0.12, droop: 0, open: 1, sat: 1.04, light: 1, rim: 1, glow: 1, under: 1.4, scan: 0, search: 0, watch: 1, gather: 0, drift: 0, stars: 1, breathe: 0.5, lift: 0.03, tears: 0 },
    // bowed, its ears hanging, its eyes half shut, sighing, in tears
    sad: { pitch: -0.6, roll: -0.12, ear: -0.4, droop: 0.95, open: 1, sat: 0.85, light: 0.8, rim: 0.85, glow: 0, under: 0.6, scan: 0, search: 0, watch: 0.12, gather: 0, drift: 0, stars: 0, breathe: 1.8, lift: 0.06, tears: 1 },
    // connected, with no internet (body[data-lost]): its ears up, looking slowly about for it
    lost: { pitch: 0.02, roll: 0, ear: 0.3, droop: 0, open: 1, sat: 0.9, light: 0.94, rim: 0.85, glow: 0, under: 0.85, scan: 0.45, search: 0.55, watch: 0.25, gather: 0, drift: 0, stars: 0, breathe: 0.7, lift: 0.02, tears: 0 },
  };
  // by day (the light theme), where a mood's darker by night
  const BY_DAY = { ...MOODS, off: { ...MOODS.off, light: 1, rim: 0.7 }, sad: { ...MOODS.sad, light: 0.95 } };
  const day = () => document.documentElement.dataset.theme === "light";
  const phaseNow = () => {
    const p = document.body.dataset.phase;
    if (p === "off" && "unentitled" in document.body.dataset) return "sad";
    if ((p === "on" || p === "global") && "lost" in document.body.dataset) return "lost";
    return MOODS[p] ? p : "off";
  };
  let phase = phaseNow();
  const goalNow = () => (day() ? BY_DAY : MOODS)[phase];
  const cur = { ...goalNow() };

  // where the fox looks, easing toward the pointer (-1..1 around it); perk: its ears up while the pointer is on the orb
  const look = { x: 0, y: 0, tx: 0, ty: 0, perk: 0, tperk: 0 };
  const full = () => document.documentElement.dataset.motion === "full";

  // one-offs: a blink, an ear's twitch, the pop and burst of light on connecting
  const ev = { blink: -9, nextBlink: 1.5, twitch: -9, twitchEar: 0, nextTwitch: 3, pop: 0, popV: 0, burst: -9 };
  const css = getComputedStyle(document.body);
  const color = (name) => (css.getPropertyValue(name).match(/[\d.]+/g) ?? [255, 255, 255]).slice(0, 3).map((v) => v / 255);
  const hash = (i) => ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) % 1;

  function draw(t, dt) {
    const now = phaseNow();
    if (now !== phase) {
      if ((phase === "busy" || phase === "lost") && (now === "on" || now === "global")) (ev.popV += 7), (ev.burst = t); // connected, or the internet back
      phase = now;
    }
    const goal = goalNow();
    const k = 1 - Math.exp(-dt / 0.45);
    for (const key in cur) cur[key] += (goal[key] - cur[key]) * k;
    const kl = 1 - Math.exp(-dt / 0.2);
    look.x += (look.tx - look.x) * kl;
    look.y += (look.ty - look.y) * kl;
    look.perk += (look.tperk - look.perk) * kl;
    ev.popV += (-140 * ev.pop - 11 * ev.popV) * dt; // a spring
    ev.pop += ev.popV * dt;
    if (t > ev.nextBlink) (ev.blink = t), (ev.nextBlink = t + 2.4 + Math.random() * 3.6);
    // listening while it searches: its ears twitch more often
    if (t > ev.nextTwitch) (ev.twitch = t), (ev.twitchEar = Math.random() < 0.5 ? 0 : 1), (ev.nextTwitch = t + (cur.search > 0.5 ? 0.9 + Math.random() * 1.4 : 3 + Math.random() * 5));
    const pulse = (since, len) => (since >= 0 && since < len ? Math.sin((since / len) * Math.PI) : 0);
    const open = cur.open * (1 - pulse(t - ev.blink, 0.17));
    const twitch = pulse(t - ev.twitch, 0.32) * (0.3 + 0.2 * cur.open);

    // the head: searching side to side, or turned to the pointer; asleep, bowed and breathing
    const search = cur.search * Math.sin(flow * 2.1) * 0.52;
    const yaw = search + cur.watch * look.x * 0.5 + Math.sin(flow * 0.6) * 0.05;
    const pitch = cur.pitch - cur.watch * look.y * 0.3 + Math.sin(flow * 0.8) * 0.025 + ev.pop * -0.12;
    const roll = cur.roll - yaw * 0.18 + cur.search * Math.sin(flow * 2.1 + 0.7) * 0.07;
    const size = (1 + Math.sin(flow * 1.25) * 0.016 * cur.breathe) * (1 + ev.pop * 0.07);
    const head = mul(mul(mul(mul(move(0, 0.03 + cur.lift + Math.sin(flow * 1.1) * 0.03, 0), turn([0, 1, 0], yaw)), turn([1, 0, 0], -pitch)), turn([0, 0, 1], roll)), grow(size));
    // an ear bends at its base: forward for more, back for less (and by cur.droop, out)
    const earTurn = (side) => cur.ear + look.perk * 0.2 * cur.open + (side > 0 === (ev.twitchEar === 1) ? twitch : 0);
    // its eyes go a little ahead of its head, to what it watches
    const gaze = mul(head, mul(turn([0, 1, 0], cur.watch * look.x * 0.07), turn([1, 0, 0], cur.watch * look.y * 0.06)));

    // in whole-system mode its eyes sparkle: three stars to each, one after another, 3.2 s each, the right eye's a little
    // after the left's. The glint is the first, a star as it swells; two small ones rise below it, as embers do
    const alight = cur.glow * open;
    const along = (side, after) => (((flow - after - (side > 0 ? 0.14 : 0)) / 3.2) % 1 + 1) % 1; // 0 to 1
    const bright = (p) => Math.sin(p * Math.PI) ** 2;
    const stars = (side) => {
      const [a, b, c] = [0, 1.1, 2.2].map((after) => along(side, after)), [l, m, n] = [a, b, c].map(bright);
      return [0.255, 0.19, 0.32 + 0.6 * l, l * alight, -0.3, -0.36 + 0.16 * b, 0.2 + 0.34 * m, m * alight, 0.2, -0.58 + 0.16 * c, 0.18 + 0.3 * n, n * alight];
    };

    const w = canvas.width, h = canvas.height;
    const view = mul(perspective(w / h), move(0, 0, -CAM));
    const [a1, a2] = [color("--a1"), color("--a2")];
    // the points of light's colors: the phase's and white; by day its deeper ones and gold, and the tears a clearer blue
    const light = day();
    const [p1, p2, white] = light ? [mix(a1, color("--d1"), 0.4), mix(a2, color("--d2"), 0.4), [1, 0.7, 0.1]] : [a1, a2, [1, 1, 1]];
    const pale = light ? p1 : mix(a1, white, 0.3);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true); // or the depth isn't cleared
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const m = mesh;
    gl.useProgram(m.p);
    gl.disable(gl.BLEND);
    gl.uniformMatrix4fv(m.at.uView, false, view);
    gl.uniform3fv(m.at.uRim, a1);
    gl.uniform3fv(m.at.uFill, mix(a2, [1, 1, 1], 0.55));
    gl.uniform1f(m.at.uDay, light ? 1 : 0);
    gl.uniform1f(m.at.uSat, cur.sat);
    gl.uniform1f(m.at.uLight, cur.light);
    gl.uniform1f(m.at.uRimAmt, cur.rim * (1 + 0.15 * cur.glow * Math.sin(flow * 2.4))); // in whole-system mode its light breathes
    gl.uniform1f(m.at.uGlowAmt, cur.glow);
    gl.uniform1f(m.at.uRed, cur.tears);
    gl.uniform1f(m.at.uScan, cur.scan);
    gl.uniform1f(m.at.uUnder, cur.under);
    gl.uniform1f(m.at.uScanY, ((flow * 0.9) % 1.6) * 2.4 - 1.4);
    gl.uniform3fv(m.at.uEarAt, MODEL.ear);
    gl.uniform3fv(m.at.uEyeAt, MODEL.eye);
    gl.uniform1f(m.at.uOpen, open);
    gl.uniform1f(m.at.uDroop, cur.droop);
    for (const [name, sides, model, lift] of [["head", [1, -1], head, 0], ["eyes", [1, -1], gaze, 0.03], ["glints", [1], gaze, 0.04]]) {
      const { places, count, verts, faces } = parts[name], size = places * 8 + 8;
      gl.bindBuffer(gl.ARRAY_BUFFER, verts);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
      const attr = (name, type, off) => {
        gl.enableVertexAttribArray(m.at[name]);
        gl.vertexAttribPointer(m.at[name], 4, type, type !== gl.SHORT, size, off);
      };
      for (let i = 0; i < places; i++) attr(PLACE[i], gl.SHORT, i * 8);
      attr("aNormal", gl.BYTE, places * 8);
      attr("aColor", gl.UNSIGNED_BYTE, places * 8 + 4);
      gl.uniformMatrix4fv(m.at.uModel, false, model);
      gl.uniform1f(m.at.uEye, places > 1 ? 1 : 0);
      gl.uniform1f(m.at.uLift, lift);
      for (const side of sides) {
        gl.uniform1f(m.at.uSide, side);
        gl.uniform1f(m.at.uEar, earTurn(side));
        if (name === "eyes") gl.uniform4fv(m.at.uStars, stars(side));
        gl.frontFace(side > 0 ? gl.CCW : gl.CW); // mirrored, what went around one way goes around the other
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
      }
    }
    for (const attr of [...PLACE, "aNormal", "aColor"]) gl.disableVertexAttribArray(m.at[attr]);

    // points of light: gathering in while busy, drifting up while connected, orbiting in whole-system mode
    const pts = [];
    const put = (p, c, alpha, size, spark = 0) => alpha > 0.004 && pts.push(...p, ...c, Math.min(alpha, 1), size, spark);
    for (let i = 0; i < 30 && cur.gather > 0.01; i++) {
      const s = hash(i), p = (flow * 0.42 + s) % 1, r = 1.9 * (1 - p) + 0.55, a = s * 19 + p * 3.4;
      put([r * Math.cos(a), (hash(i + 50) - 0.5) * 1.9 * (1 - p) + 0.1, r * Math.sin(a) * 0.75], p1, Math.sin(p * Math.PI) * cur.gather, 0.07 + 0.06 * (1 - p));
    }
    for (let i = 0; i < 14 && cur.drift > 0.01; i++) {
      const s = hash(i + 9), p = (flow * 0.09 + s) % 1, a = s * 23 + flow * 0.22, r = 1.28 + Math.sin(flow + i) * 0.12;
      put([r * Math.cos(a), -1.25 + p * 2.7, r * Math.sin(a) * 0.6], pale, Math.sin(p * Math.PI) * 0.75 * cur.drift, 0.06);
    }
    for (let i = 0; i < 32 && cur.stars > 0.01; i++) {
      const ring = i % 2, th = (i / 32) * Math.PI * 2 * 2 + flow * (ring ? -0.5 : 0.62), tilt = ring ? 0.5 : -0.42;
      const q = apply(turn([1, 0, 0.3 * (ring ? 1 : -1)], tilt), [1.4 * Math.cos(th), 0, 1.4 * Math.sin(th)]);
      const tw = 0.5 + 0.5 * Math.sin(flow * 3.1 + i * 1.7);
      put(add(q, [0, 0.12, 0]), i % 3 === 0 ? white : i % 3 === 1 ? p1 : p2, (0.35 + 0.65 * tw) * cur.stars, 0.09 + 0.07 * tw, tw * tw);
    }
    // the rays of each eye's glint, out past the eye's edge at its brightest
    for (const side of [-1, 1]) {
      const l = bright(along(side, 0)), [x, y, z] = MODEL.eye;
      put(toward(apply(gaze, [side * x + 0.034, y + 0.025, z + 0.08]), 0.5), [1, 1, 1], alight * l ** 3 * 0.45, 0.17 + 0.17 * l, 1);
    }
    // tears: from each eye's lower corner, welling up, then running down and falling
    for (let i = 0; i < 6 && cur.tears > 0.01; i++) {
      const side = i % 2, p = (flow * 0.32 + hash(i + 70)) % 1, from = apply(head, side ? MODEL.tear : flip(MODEL.tear));
      const fall = Math.max(0, p - 0.25) / 0.75;
      put([from[0] + (side ? 1 : -1) * fall * 0.08, from[1] - 0.02 - fall * fall * 1.6, from[2] + 0.06], light ? [0.2, 0.55, 1] : [0.7, 0.85, 1], cur.tears * Math.min(1, p * 6) * (1 - fall), 0.09 + 0.06 * Math.min(1, p * 4), 0.3);
    }
    const b = (t - ev.burst) / 1.1;
    for (let i = 0; i < 26 && b >= 0 && b < 1; i++) {
      const a = (i / 26) * Math.PI * 2, r = 0.7 + b * 1.4;
      put([r * Math.cos(a), r * Math.sin(a) * 0.9 + 0.1, 0.2], pale, (1 - b) * (1 - b), 0.11, 0.4);
    }
    if (!pts.length) return;
    const d = dots;
    gl.useProgram(d.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindBuffer(gl.ARRAY_BUFFER, dotBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
    for (const [attr, size, off] of [["aPos", 3, 0], ["aColor", 4, 3], ["aSize", 1, 7], ["aSpark", 1, 8]]) {
      gl.enableVertexAttribArray(d.at[attr]);
      gl.vertexAttribPointer(d.at[attr], size, gl.FLOAT, false, 9 * 4, off * 4);
    }
    gl.uniformMatrix4fv(d.at.uView, false, view);
    gl.uniform1f(d.at.uPx, h / (2 * Math.tan(FOV / 2)));
    gl.uniform1f(d.at.uDay, light ? 1 : 0);
    gl.drawArrays(gl.POINTS, 0, pts.length / 9);
    for (const attr of ["aPos", "aColor", "aSize", "aSpark"]) gl.disableVertexAttribArray(d.at[attr]);
  }

  // ── Running: every frame while the window has focus (as the backdrop moves), else until the mood settles ────
  let raf = 0, last = 0, t = 0, focused = document.hasFocus();
  // What goes on and on (the stars turning, the points of light, its breath) has a clock of its own, flow: out of focus
  // it slows to a stop, back in focus it picks up again. pace: how far along that is, 0 stopped to 1 at full speed
  let flow = 0, pace = 0;
  const SLOWS = 3, STARTS = 2; // seconds
  // nothing on its way: the mood reached, the look turned
  const calm = () =>
    phaseNow() === phase && Object.keys(cur).every((key) => Math.abs(cur[key] - goalNow()[key]) < 0.002) &&
    Math.abs(ev.pop) + Math.abs(ev.popV) < 0.002 && Math.abs(look.x - look.tx) + Math.abs(look.y - look.ty) + Math.abs(look.perk - look.tperk) < 0.002 &&
    t - ev.burst > 1.1;
  // out of focus it stops once it's calm and slowed down, no blink or twitch midway
  const settled = () => calm() && pace === 0 && t - ev.blink > 0.17 && t - ev.twitch > 0.32;
  function frame(now) {
    if (now - last > 1000) pace = 0; // out of sight till now, with no frames: it picks up from a stop
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    t += dt;
    pace = Math.max(0, Math.min(1, pace + (focused || !calm() ? dt / STARTS : -dt / SLOWS)));
    flow += dt * pace * pace * (3 - 2 * pace);
    draw(t, dt);
    raf = focused || !settled() ? requestAnimationFrame(frame) : 0;
  }
  let lost = false; // the context gone: let go of with less motion, or the GPU reset
  const drawing = () => gl && !lost && full();
  const wake = () => {
    if (raf || !drawing()) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const stop = () => (cancelAnimationFrame(raf), (raf = 0), wrap.classList.remove("has-fox"));
  let lose = null; // WEBGL_lose_context: to let go of the context and take it again
  /** As motion is now: the fox drawn (its context taken the first time), or the power icon in its place, no context kept. */
  function follow() {
    if (!full()) {
      stop();
      if (gl && !lost) lose?.loseContext(); // its GPU memory back; webglcontextlost follows
      return;
    }
    if (gl === false || !MODEL) return; // no WebGL here
    if (!gl) return start();
    if (lost) return lose?.restoreContext(); // webglcontextrestored follows
    wrap.classList.add("has-fox");
    wake();
  }
  function start() {
    gl = canvas.getContext("webgl", { antialias: true, premultipliedAlpha: true }) ?? false;
    if (!gl) return;
    try {
      init();
    } catch (err) {
      console.error("fox3d:", err);
      gl = false;
      return;
    }
    lose = gl.getExtension("WEBGL_lose_context");
    listen();
    wrap.classList.add("has-fox"); // the power icon gives way to the fox
    wake();
  }
  new MutationObserver(follow).observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
  follow();
  // the theme changed: as it is in it at once, in the picture the window opens on (theme.js), and drawn if nothing else is
  new MutationObserver(() => {
    for (const key of ["light", "rim"]) cur[key] = goalNow()[key];
    if (drawing()) draw(t, 0);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  window.addEventListener("focus", () => ((focused = true), wake()));
  window.addEventListener("blur", () => (focused = false));

  // Once it's started: what it follows, what it's sized by
  function listen() {
    // Sized in device pixels, also anew on a display of another scale; a new size clears it, so it's drawn again at once
    const fit = () => {
      const [w, h] = [canvas.clientWidth, canvas.clientHeight].map((v) => Math.round(v * devicePixelRatio));
      if (w === canvas.width && h === canvas.height) return;
      [canvas.width, canvas.height] = [w, h];
      if (!raf && drawing()) draw(t, 0);
    };
    new ResizeObserver(fit).observe(canvas);
    const rescaled = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => (fit(), rescaled()), { once: true });
    rescaled();
    document.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      look.tx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 420));
      look.ty = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 320));
      wake();
    });
    document.documentElement.addEventListener("pointerleave", () => ((look.tx = look.ty = 0), wake()));
    const orb = document.querySelector("#orb");
    orb.addEventListener("pointerenter", () => ((look.tperk = 1), wake()));
    orb.addEventListener("pointerleave", () => ((look.tperk = 0), wake()));
    new MutationObserver(wake).observe(document.body, { attributes: true, attributeFilter: ["data-phase", "data-unentitled", "data-lost"] });
    canvas.addEventListener("webglcontextlost", (e) => (e.preventDefault(), (lost = true), stop()));
    canvas.addEventListener("webglcontextrestored", () => {
      lost = false;
      if (!full()) return lose?.loseContext(); // motion reduced meanwhile
      init();
      wrap.classList.add("has-fox");
      wake();
    });
  }
})();
