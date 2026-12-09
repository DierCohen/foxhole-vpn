// The 3D fox's model (renderer/fox3d.js draws it), made from the logo, renderer/index.html's #fox: its outline, blown
// up as a balloon is, so that from the front it's the logo itself; the muzzle's blown up again on it, with the nose and
// the eyes. Written as renderer/foxmodel.js, and for the Android app (its ui/Fox.kt) as res/raw/fox.bin. After changing
// the logo: node gui/fox-model.mjs
//
// The logo's units here (64 across, x right, y down, its axis x = 32), z toward the viewer; the right half only, which
// the fox mirrors. In the file they're the fox's own: x right, y up, the head turning about 0.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const OUT = new URL("./renderer/foxmodel.js", import.meta.url);
const ANDROID = new URL("../mobile/android/app/src/main/res/raw/fox.bin", import.meta.url);
const html = readFileSync(new URL("./renderer/index.html", import.meta.url), "utf8");

const AXIS = 32; // the logo's middle, left to right
const MIDDLE = 37.5; // the height the head turns about
const UNIT = 0.0405; // the logo's unit in the fox's
const SCALE = 20000; // and the fox's in the file's, whole numbers of 16 bits

// How the head's blown up
const DEEP = 14.6; // the face, at its deepest
const ROUND = 2.3; // 2: round as a ball; more: flatter in front, rounder at its edge
const BEHIND = 0.85; // the back of the head, to the face
const SWEEP = 6.5; // how far back the cheeks' tips are swept
const EAR = { x: 42.9, thin: 0.6, lean: 1.2, deep: 3.4, hollow: "M43.1 11.4C45 11.4 46.5 15.2 47.3 18.6C48.1 22.3 46.3 26.4 43 26.4C39.7 26.4 37.2 23 38.1 19.4C39 15.6 41.3 11.4 43.1 11.4Z" }; // thinner than the head, leaning back, hollowed in front
const SNOUT = { out: 9.2, up: 0.8, down: 0.56 }; // how far it's out, and how round: softly out of the brow, rounder below
const EYE_OUT = 0.7, NOSE = { x: 2.55, y: 1.9, z: 1.75 }; // the eyes' bulge, the nose's size

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => ((v = clamp((v - a) / (b - a))), v * v * (3 - 2 * v));
const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
const unit = (a) => ((l) => a.map((v) => v / l))(Math.hypot(...a) || 1);
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const middle = (...p) => p[0].map((_, k) => p.reduce((s, q) => s + q[k], 0) / p.length);

// ── The logo's shapes, as lines of points ──────────────────────────────────────────────────────────────────────

const symbol = /<symbol id="fox"[\s\S]*?<\/symbol>/.exec(html)?.[0];
const [CHEEKS, FUR, MUZZLE, EYES] = [...(symbol ?? "").matchAll(/<path [^>]*d="([^"]*)"/g)].map((m) => parse(m[1]));
if (!EYES) throw new Error("renderer/index.html's #fox has changed: update gui/fox-model.mjs");

/** A path's parts (moves, lines and curves between points), each a list of segments { from, c?, to }. */
function parse(d) {
  const parts = [];
  let at = null;
  for (const [, cmd, args] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const v = (args.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    if (cmd === "M") (parts.push([]), (at = v));
    else if (cmd === "L") parts.at(-1).push({ from: at, to: (at = v) });
    else if (cmd === "C") parts.at(-1).push({ from: at, c: [v.slice(0, 2), v.slice(2, 4)], to: (at = v.slice(4)) });
  }
  return parts;
}
/** A segment's point, t of the way along it. */
const along = ({ from, c, to }, t) => {
  const m = 1 - t;
  return from.map((v, k) => (c ? m ** 3 * v + 3 * m * m * t * c[0][k] + 3 * m * t * t * c[1][k] + t ** 3 * to[k] : m * v + t * to[k]));
};
/** Segments as points on them: one more each `turn` (radians) of the curve, and each `len` along it. */
function line(segs, turn, len) {
  const out = [segs[0].from];
  for (const s of segs) {
    let was = s.from, way = null, turned = 0, gone = 0;
    for (let i = 1; i < 400; i++) {
      const p = along(s, i / 400), now = Math.atan2(p[1] - was[1], p[0] - was[0]);
      if (way !== null) turned += Math.abs(Math.atan2(Math.sin(now - way), Math.cos(now - way)));
      gone += far(p, was);
      [way, was] = [now, p];
      if ((turned > turn && gone > 0.12) || gone > len) (out.push(p), (turned = gone = 0));
    }
    if (out.length > 1 && far(out.at(-1), s.to) < 0.1) out.pop();
    out.push(s.to);
  }
  return out;
}
/** A path's right half: its segments from the axis, at the top, around to it again at the bottom. */
const rightHalf = (segs) => segs.slice(0, segs.findIndex((s) => s.to[0] === AXIS) + 1);

const NOTCH = CHEEKS[0][0].to; // where the fur's edge and the cheeks' meet, on the outline
const furTop = FUR[0].slice(0, FUR[0].findIndex((s) => far(s.to, NOTCH) === 0) + 1);
const outline = line([...furTop, ...rightHalf(CHEEKS[0].slice(1))], 0.12, 0.6);
const muzzle = line(rightHalf(MUZZLE[0]), 0.1, 0.5);
const hollow = line(parse(EAR.hollow)[0], 0.2, 0.8);
const furEdge = line([FUR[0][furTop.length]], 0.12, 0.7); // the fur's lower edge, from the notch in, then level to the muzzle:
const level = furEdge.at(-1)[1];
{
  const i = muzzle.findIndex((p, k) => k && muzzle[k - 1][1] <= level && p[1] > level && p[0] > AXIS + 3);
  const [a, b] = [muzzle[i - 1], muzzle[i]];
  const meet = add(a, sub(b, a), (level - a[1]) / (b[1] - a[1]));
  for (let x = furEdge.at(-1)[0] - 0.5; x > meet[0] + 0.3; x -= 0.5) furEdge.push([x, level]);
  furEdge.push(meet);
  // the muzzle's line has that point too, in place of those right beside it
  muzzle.splice(i, 0, meet);
  for (const k of [i + 1, i - 1]) if (far(muzzle[k], meet) < 0.28) muzzle.splice(k, 1);
}

const inPoly = (poly) => ([x, y]) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
  }
  return c;
};
/** Whether a point's in a right half: closed a little past the axis, so what's on the axis is in. */
const inHalf = (l) => inPoly([[AXIS - 1, l[0][1]], ...l, [AXIS - 1, l.at(-1)[1]]]);
const inHead = inHalf(outline), inMuzzle = inHalf(muzzle), inHollow = inPoly(hollow);
const inFur = inHalf([...outline.slice(0, outline.findIndex((p) => far(p, NOTCH) === 0) + 1), ...furEdge.slice(1), [AXIS, level]]);
/** How far a point is from a line. */
function off(l, [x, y]) {
  let best = Infinity;
  for (let i = 1; i < l.length; i++) {
    const [ax, ay] = l[i - 1], dx = l[i][0] - ax, dy = l[i][1] - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

// ── How high each is, blown up ─────────────────────────────────────────────────────────────────────────────────

/**
 * A half shape blown up: u, where ∇²u = -4 in it and u = 0 on its edge (a disc's √u is half a ball). Solved on a grid,
 * its edge where it really is between the grid's points. Gives u at a point, 0 to 1.
 */
function inflate(l, G = 0.125) {
  const nx = 34 / G + 1, ny = 64 / G + 1, N = nx * ny;
  const u = new Float64Array(N), cells = [];
  // from each grid point, how far the edge is each way, at most a step
  const [left, right, up, down] = [0, 1, 2, 3].map(() => new Float64Array(N).fill(G));
  const crossings = (at, k) => l.slice(1).flatMap((b, i) => ((a) => (a[k] > at !== b[k] > at ? [a[1 - k] + ((b[1 - k] - a[1 - k]) * (at - a[k])) / (b[k] - a[k])] : []))(l[i]));
  const near = (lo, hi, id, at, v) => (v > at ? (hi[id] = Math.min(hi[id], v - at)) : (lo[id] = Math.min(lo[id], at - v)));
  for (let j = 0; j < ny; j++) {
    const xs = crossings(j * G + 1e-7, 1);
    for (let i = 0; i < nx; i++) {
      for (const v of xs) near(left, right, j * nx + i, AXIS + i * G, v);
      if (xs.filter((v) => v > AXIS + i * G).length % 2) cells.push(j * nx + i);
    }
  }
  for (let i = 0; i < nx; i++) {
    const ys = crossings(AXIS + i * G + 1e-7, 0);
    for (let j = 0; j < ny; j++) for (const v of ys) near(up, down, j * nx + i, j * G, v);
  }
  for (let round = 0; round < 2000; round++) {
    let most = 0;
    for (const k of cells) {
      const half = k % nx === 0; // on the axis: the other half's the same
      const gap = (g) => Math.max(g[k], G * 0.02);
      const r = gap(right), a = half ? r : gap(left), t = gap(up), b = gap(down);
      const ur = r < G ? 0 : u[k + 1], ua = half ? ur : a < G ? 0 : u[k - 1], ut = t < G ? 0 : u[k - nx], ub = b < G ? 0 : u[k + nx];
      const v = (ua / a + ur / r) / (a + r) + (ut / t + ub / b) / (t + b);
      const d = (v + 2) / (1 / (a * r) + 1 / (t * b)) - u[k];
      u[k] += d * 1.97;
      most = Math.max(most, Math.abs(d));
    }
    if (most < 1e-5) break;
  }
  const top = u.reduce((m, v) => Math.max(m, v), 0);
  return (x, y) => {
    const fx = Math.abs(x - AXIS) / G, fy = y / G, i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j, k = j * nx + i;
    return ((u[k] * (1 - a) + u[k + 1] * a) * (1 - b) + (u[k + nx] * (1 - a) + u[k + nx + 1] * a) * b) / top;
  };
}
const headUp = inflate(outline), muzzleUp = inflate(muzzle), hollowUp = inflate(hollow);

const earness = (y) => smooth(25.5, 15, y); // 1 up in the ears, 0 from below their base
const bending = (x, y) => smooth(27, 16, y) * smooth(1.5, 7, x - AXIS); // how much a point goes with an ear as it bends
/** The middle of the head's thickness: swept back to the sides, the ears leaning back. */
const core = (x, y) => -SWEEP * ((x - AXIS) / 31) ** 2 - EAR.lean * smooth(24, 9, y);
const puff = (x, y) => {
  const r = Math.sqrt(1 - clamp(headUp(x, y))); // 0 in the middle, 1 at the edge
  return DEEP * (1 - r ** ROUND) ** (1 / ROUND) * (1 + (EAR.thin - 1) * earness(y));
};
/** The face's surface; without its muzzle, `snout` false. */
function front(x, y, snout = true) {
  x = AXIS + Math.abs(x - AXIS);
  let z = core(x, y) + puff(x, y);
  if (inHollow([x, y])) z -= EAR.deep * smooth(0, 1, hollowUp(x, y));
  if (snout && inMuzzle([x, y])) z += SNOUT.out * clamp(muzzleUp(x, y)) ** (SNOUT.up + (SNOUT.down - SNOUT.up) * smooth(39, 46, y));
  return z;
}
/** The back of the head's. */
const back = (x, y) => core(x, y) - BEHIND * puff(x, y);
/** Which way a surface faces: toward the viewer (or away, `way` -1). */
function facing(f, x, y, way = 1) {
  const h = clamp(off(outline, [x, y]) * 0.45, 0.05, 0.3);
  const gx = x - AXIS < 1e-6 ? 0 : (f(x + h, y) - f(x - h, y)) / (2 * h), gy = (f(x, y + h) - f(x, y - h)) / (2 * h);
  return unit([-gx * way, -gy * way, way]);
}

// ── Its colors: the logo's gradients ───────────────────────────────────────────────────────────────────────────

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** A gradient of index.html's, down a shape from y0 to y1: the color at a height. */
function gradient(id, y0, y1) {
  const stops = [...new RegExp(`<linearGradient id="${id}"[\\s\\S]*?</linearGradient>`).exec(html)[0].matchAll(/offset="([^"]*)" stop-color="([^"]*)"/g)]
    .map(([, o, c]) => [y0 + Number(o) * (y1 - y0), hex(c)]);
  return (y) => {
    const i = stops.findIndex(([at]) => at >= y);
    if (i < 1) return (i ? stops.at(-1) : stops[0])[1];
    const [[a, p], [b, q]] = [stops[i - 1], stops[i]];
    return p.map((v, k) => v + ((q[k] - v) * (y - a)) / (b - a));
  };
}
const span = (pts, k = 1) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))]; // from its top to its foot; k 0: from side to side
const [noseX, noseY, noseWide, noseHigh] = /<ellipse [^>]*cx="([^"]*)" cy="([^"]*)" rx="([^"]*)" ry="([^"]*)"/.exec(symbol).slice(1).map(Number);
const eyeLine = line(EYES.find((p) => p[0].from[0] > AXIS), 0.15, 0.6).slice(0, -1);
const [eyeTop, eyeLow] = span(eyeLine), [eyeNear, eyeFar] = span(eyeLine, 0);
const PAINT = {
  fur: gradient("g-fox", span(outline)[0], level),
  cheek: gradient("g-cheek", NOTCH[1], span(outline)[1]),
  muzzle: () => hex(/fill="(#[0-9a-f]{6})"/.exec(symbol)[1]),
  eye: gradient("g-eye", eyeTop, eyeLow),
  nose: () => hex(/<ellipse [^>]*fill="(#[0-9a-f]{6})"/.exec(symbol)[1]),
};
const KIND = { eye: 1, glint: 2, nose: 3 }; // what's lit its own way (fox3d.js's shader); the rest, fur: 0

// ── The meshes ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Points' triangles, as even as they can be (Delaunay's): each one's three points' numbers. */
function triangles(pts) {
  const n = pts.length;
  // a hair off where they are, so no four are on a circle; and three far off, around them all
  const p = [...pts.map(([x, y], i) => [x + Math.sin(i * 12.9898) * 1e-6, y + Math.sin(i * 78.233) * 1e-6]), [-1000, -1000], [1000, -1000], [0, 2000]];
  const tri = (a, b, c) => {
    const [[ax, ay], [bx, by], [cx, cy]] = [p[a], p[b], p[c]], d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const [A, B, C] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
    const x = (A * (by - cy) + B * (cy - ay) + C * (ay - by)) / d, y = (A * (cx - bx) + B * (ax - cx) + C * (bx - ax)) / d;
    return { t: [a, b, c], x, y, r: (ax - x) ** 2 + (ay - y) ** 2 };
  };
  let all = [tri(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const open = new Map(), kept = []; // the hole the point makes: its edges, those of two triangles taken out again
    for (const f of all) {
      if ((p[i][0] - f.x) ** 2 + (p[i][1] - f.y) ** 2 >= f.r) kept.push(f);
      else for (const [a, b] of [[f.t[0], f.t[1]], [f.t[1], f.t[2]], [f.t[2], f.t[0]]]) {
        const k = `${Math.min(a, b)},${Math.max(a, b)}`;
        open.set(k, open.has(k) ? null : [a, b]);
      }
    }
    all = [...kept, ...[...open.values()].filter(Boolean).map(([a, b]) => tri(a, b, i))];
  }
  return all.map((f) => f.t).filter((t) => t.every((k) => k < n));
}

/** Points in the head, none nearer another than it's put to: lines as they are, then rows in from them, then the rest. */
function scatter() {
  const pts = [];
  const put = (p, gap = 1e-4) => pts.every((q) => far(p, q) >= gap) && pts.push(p);
  const row = (l, d, gap, ok) => {
    for (const p of [[AXIS, l[0][1] + d], [AXIS, l.at(-1)[1] - d]]) if (l[0][0] === AXIS && ok(p)) put(p, gap * 0.5);
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]], len = far(a, b), n = Math.ceil(len / 0.12);
      const way = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]; // in, from a line that goes around clockwise
      for (let k = 0.5; k < n; k++) {
        const p = add(add(a, sub(b, a), k / n), way, d);
        if (p[0] > AXIS + gap * 0.45 && off(l, p) > Math.abs(d) * 0.97 && ok(p)) put(p, gap);
      }
    }
  };
  return { pts, put, row };
}
const centre = (pts, t) => middle(...t.map((i) => pts[i]));

const rim = outline.map((p, i) => { // which way the outline faces: out
  const ways = [[i - 1, i], [i, i + 1]].filter(([a, b]) => a >= 0 && b < outline.length).map(([a, b]) => unit(sub(outline[b], outline[a])));
  const [x, y] = ways.reduce((s, [dx, dy]) => [s[0] + dy, s[1] - dx], [0, 0]);
  return unit([i === 0 || i === outline.length - 1 ? 0 : x, y, 0]);
});

const verts = [], faces = []; // the head's
/** A surface's points and triangles as the head's, `way` 1 facing the viewer, -1 away; `paint` colors a triangle by its middle. */
function surface(pts, tris, f, way, paint) {
  const ids = new Map();
  const vert = (i, color) => {
    const k = `${i} ${color}`;
    if (!ids.has(k)) {
      const [x, y] = pts[i], edge = i < outline.length; // the outline's are its first
      // the muzzle meets the face in a crease: its edge faces one way as the muzzle's, another as the face's
      const n = edge ? rim[i] : !muzzle.includes(pts[i]) ? facing(f, x, y, way) : color === "muzzle" ? facing(f, ...add(pts[i], unit(sub([AXIS, 46], pts[i])), 0.25)) : facing((x, y) => front(x, y, false), x, y);
      ids.set(k, verts.push({ p: [x, y, edge ? core(x, y) : f(x, y)], n, color: PAINT[color](y), ear: bending(x, y) }) - 1);
    }
    return ids.get(k);
  };
  for (const t of tris) {
    const [a, b, c] = t.map((i) => pts[i]), color = paint(centre(pts, t));
    const clockwise = (b[0] - a[0]) * (c[1] - a[1]) > (b[1] - a[1]) * (c[0] - a[0]);
    faces.push((clockwise === way > 0 ? [t[0], t[2], t[1]] : t).map((i) => vert(i, color)));
  }
}

{ // the face
  const { pts, put, row } = scatter();
  const lines = [outline, furEdge, muzzle];
  for (const p of lines.flat()) put(p);
  // a point in no circle on a stretch of the lines: then each is a triangle's side, or colors would cross them
  const free = (p) => inHead(p) && lines.every((l) => l.every((b, i) => !i || dot(sub(p, l[i - 1]), sub(p, b)) > 0));
  for (const [d, gap] of [[0.01, 0.45], [0.5, 0.5], [1, 0.5], [1.6, 0.55], [2.3, 0.65], [3.2, 0.8], [-0.5, 0.5], [-1.1, 0.6]]) row(hollow, d, gap, free);
  for (const [d, gap] of [[0.35, 0.5], [0.8, 0.65], [1.5, 0.9], [2.6, 1.3], [4.2, 1.6]]) row(outline, d, gap, (p) => free(p) && off(muzzle, p) > 0.3);
  for (const [d, gap] of [[0.3, 0.45], [0.7, 0.5], [1.2, 0.55], [1.8, 0.65], [2.6, 0.8], [3.6, 1]]) row(muzzle, d, gap, (p) => free(p) && inMuzzle(p));
  for (const [d, gap] of [[-0.35, 0.5], [-0.8, 0.7], [-1.5, 1]]) row(muzzle, d, gap, (p) => free(p) && off(outline, p) > 0.3);
  for (const [r, n] of [[1.1, 12], [1.28, 12], [1.6, 10]]) for (let k = 0; k <= n; k++) put([noseX + Math.sin((k / n) * Math.PI) * noseWide * r, noseY + Math.cos((k / n) * Math.PI) * noseHigh * r], 0.3); // around the nose
  for (let y = outline[0][1]; y < outline.at(-1)[1]; y += 0.1) {
    const p = [AXIS, y], edge = Math.min(off(outline, p), off(muzzle, p));
    if (edge > 0.25) put(p, edge < 1.2 ? 0.45 : 1);
  }
  for (let j = 0, y = 9; y < 55; y += 1.3, j++) for (let x = AXIS + (j % 2 ? 0.75 : 1.5); x < 63; x += 1.5) if (free([x, y])) put([x, y], off(outline, [x, y]) > 3 ? 1.2 : 1.5);
  const tris = triangles(pts).filter((t) => inHead(centre(pts, t)));
  surface(pts, tris, front, 1, (p) => (inMuzzle(p) ? "muzzle" : inFur(p) ? "fur" : "cheek"));
}
{ // the back of the head: little of it's ever seen
  const { pts, put, row } = scatter();
  for (const p of outline) put(p);
  for (const [d, gap] of [[0.3, 0.6], [0.8, 0.8], [1.6, 1.1], [3, 1.6], [4.6, 2.2]]) row(outline, d, gap, inHead);
  for (let y = outline[0][1]; y < outline.at(-1)[1]; y += 0.2) if (off(outline, [AXIS, y]) > 0.5) put([AXIS, y], off(outline, [AXIS, y]) < 2 ? 0.9 : 2.4);
  for (let j = 0, y = 9; y < 55; y += 2.2, j++) for (let x = AXIS + (j % 2 ? 1.3 : 2.6); x < 63; x += 2.6) if (inHead([x, y]) && off(outline, [x, y]) > 4.4) put([x, y], 2);
  surface(pts, triangles(pts).filter((t) => inHead(centre(pts, t))), back, -1, (p) => (p[1] > NOTCH[1] ? "cheek" : "fur"));
}
{ // the nose, a ball set in the muzzle, facing as it does there
  const at = [noseX, noseY, front(noseX, noseY)], out = facing(front, noseX, noseY), across = [1, 0, 0], over = cross(out, across);
  const rows = 7, cols = 14, first = verts.length;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const a = (r / rows) * Math.PI * 0.56, b = (c / cols) * Math.PI, d = [Math.sin(a) * Math.sin(b), Math.sin(a) * Math.cos(b), Math.cos(a)];
    const place = ([x, y, z]) => across.map((_, k) => across[k] * x + over[k] * y + out[k] * z);
    verts.push({ p: add(at, place([d[0] * NOSE.x, d[1] * NOSE.y, d[2] * NOSE.z])), n: unit(place([d[0] / NOSE.x, d[1] / NOSE.y, d[2] / NOSE.z])), color: PAINT.nose(), kind: KIND.nose });
    if (r && c) {
      const i = first + r * (cols + 1) + c;
      faces.push([i - cols - 2, i - 1, i], ...(r > 1 ? [[i - cols - 2, i, i - cols - 1]] : []));
    }
  }
  // each turned to face out
  for (const f of faces) if (f[0] >= first) { const [a, b, c] = f.map((i) => verts[i].p); if (dot(cross(sub(b, a), sub(c, a)), verts[f[2]].n) > 0) f.reverse(); } // y down, so the cross product's the other way
}

// ── The eye: the logo's, bulging from the face; shut, a curve where its lower lid is; sad, its upper lid drooping ──

const eyeAt = [(eyeNear + eyeFar) / 2, (eyeTop + eyeLow) / 2], eyeWide = (eyeFar - eyeNear) / 2, eyeHigh = (eyeLow - eyeTop) / 2;
const overFace = (x, y) => front(x, y) + 0.12;
const bulge = (x, y) => overFace(x, y) + EYE_OUT * Math.sqrt(1 - clamp(((x - eyeAt[0]) / eyeWide) ** 2 + ((y - eyeAt[1]) / eyeHigh) ** 2));
function shut([x, y]) {
  const u = (x - eyeAt[0]) / eyeWide, arch = 1 - u * u, v = (y - eyeAt[1]) / eyeHigh / Math.max(0.25, Math.sqrt(1 - u * u * 0.94));
  const [sx, sy] = [eyeAt[0] + u * eyeWide * 1.1, eyeAt[1] + 0.5 + 1.25 * arch + clamp(v, -1, 1) * (0.24 + 0.42 * arch)];
  return [sx, sy, overFace(sx, sy)];
}
function sad([x, y]) {
  const low = eyeLow - (eyeLow - y) * (0.94 - 0.5 * smooth(-1.1, 1.1, (x - eyeAt[0]) / eyeWide));
  return [x, low, bulge(x, low)];
}
const eye = { verts: [], faces: [] }, glints = { verts: [], faces: [] };
{
  const rows = [0.3, 0.6, 0.84, 1], n = eyeLine.length;
  const vert = (p) => eye.verts.push({ p: [...p, bulge(...p)], shut: shut(p), sad: sad(p), color: PAINT.eye(p[1]), kind: KIND.eye });
  vert(eyeAt);
  for (const r of rows) for (const p of eyeLine) vert(add(eyeAt, sub(p, eyeAt), r));
  for (let r = 0; r < rows.length; r++) for (let k = 0; k < n; k++) {
    const [a, b] = [1 + r * n + k, 1 + r * n + ((k + 1) % n)];
    if (r === 0) eye.faces.push([0, a, b]);
    else eye.faces.push([a - n, a, b], [a - n, b, b - n]);
  }
  // the light in each, on the same side of both, as the logo's
  for (const m of symbol.matchAll(/<circle [^>]*cx="([^"]*)" cy="([^"]*)" r="([^"]*)"/g)) {
    const [cx, cy, r] = m.slice(1).map(Number), mirror = cx < AXIS ? -1 : 1, first = glints.verts.length;
    const there = (x, y) => [x, y, bulge(AXIS + (x - AXIS) * mirror, y) + 0.12]; // the left eye's the right's, mirrored
    const closed = there(AXIS + (eyeAt[0] - AXIS) * mirror + 0.4, shut(eyeAt)[1]);
    for (let k = -1; k < 16; k++) {
      const [x, y] = k < 0 ? [cx, cy] : [cx + Math.cos((k / 16) * Math.PI * 2) * r, cy + Math.sin((k / 16) * Math.PI * 2) * r];
      glints.verts.push({ p: there(x, y), shut: closed, sad: there(x, y + 1.3), color: [255, 255, 255], kind: KIND.glint });
      if (k >= 0) glints.faces.push([first, first + 1 + k, first + 1 + ((k + 1) % 16)]);
    }
  }
}
// each turned to face the viewer, and lit as a dome of glass
const outward = facing(front, ...eyeAt);
for (const part of [eye, glints]) {
  for (const f of part.faces) { const [a, b, c] = f.map((i) => part.verts[i].p); if ((b[0] - a[0]) * (c[1] - a[1]) > (b[1] - a[1]) * (c[0] - a[0])) f.reverse(); }
  for (const v of part.verts) v.n = unit(add(outward, [(v.p[0] - eyeAt[0]) / eyeWide, (v.p[1] - eyeAt[1]) / eyeHigh, 0], 0.55));
}

// ── How much of the sky each point of the head sees: the hollows darker ────────────────────────────────────────
{
  const REACH = 15; // how far what's in the way counts
  const WAYS = 400; // the directions looked in, all around
  const solid = faces.flatMap((f) => [1, -1].map((side) => f.map((i) => [AXIS + (verts[i].p[0] - AXIS) * side, verts[i].p[1], verts[i].p[2]])));
  for (const v of verts) v.seen = v.all = 0;
  for (let k = 0; k < WAYS; k++) {
    const h = 1 - (2 * k + 1) / WAYS, r = Math.sqrt(1 - h * h), d = [r * Math.cos(k * 2.399963), r * Math.sin(k * 2.399963), h];
    const t = unit(cross(d, Math.abs(d[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])), b = cross(d, t), flat = (p) => [dot(p, t), dot(p, b), dot(p, d)];
    const cell = (x, y) => Math.floor(x / 2) * 1000 + Math.floor(y / 2), cells = new Map(); // the head seen from there, in squares
    for (const f of solid) {
      const [p, q, o] = f.map(flat), lo = [0, 1].map((i) => Math.min(p[i], q[i], o[i])), hi = [0, 1].map((i) => Math.max(p[i], q[i], o[i]));
      for (let x = Math.floor(lo[0] / 2) * 2; x <= hi[0]; x += 2) for (let y = Math.floor(lo[1] / 2) * 2; y <= hi[1]; y += 2) {
        const c = cell(x, y);
        cells.has(c) ? cells.get(c).push([p, q, o]) : cells.set(c, [[p, q, o]]);
      }
    }
    for (const v of verts) {
      const facing = dot(v.n, d);
      if (facing <= 0) continue;
      const [x, y, z] = flat(add(v.p, v.n, 0.12));
      let hit = REACH; // the nearest of it that way
      for (const [p, q, o] of cells.get(cell(x, y)) ?? []) {
        const area = (q[0] - p[0]) * (o[1] - p[1]) - (q[1] - p[1]) * (o[0] - p[0]);
        const i = ((q[0] - x) * (o[1] - y) - (q[1] - y) * (o[0] - x)) / area, j = ((o[0] - x) * (p[1] - y) - (o[1] - y) * (p[0] - x)) / area;
        if (!(i >= 0 && j >= 0 && i + j <= 1)) continue;
        const gone = i * p[2] + j * q[2] + (1 - i - j) * o[2] - z;
        if (gone > 0.02 && gone < hit) hit = gone;
      }
      v.seen += (facing * hit) / REACH;
      v.all += facing;
    }
  }
  // evened out with what's beside it
  const sum = verts.map((v) => [v.seen / v.all, 1]);
  for (const f of faces) for (const i of f) for (const j of f) if (i !== j) (sum[i][0] += verts[j].seen / verts[j].all, sum[i][1]++);
  verts.forEach((v, i) => (v.open = sum[i][0] / sum[i][1]));
}

// ── The files ──────────────────────────────────────────────────────────────────────────────────────────────────

const there = ([x, y, z]) => [(x - AXIS) * UNIT, (MIDDLE - y) * UNIT, z * UNIT];
const round = (p) => p.map((v) => Math.round(v * 1000) / 1000);
/** A part's vertices as the GPU takes them: where each is (three 16-bit numbers, and one for how much an ear's it is), shut and sad as well in an eye; then in bytes which way it faces and its kind, its color and how much of the sky it sees. */
function pack({ verts, faces }, morphs) {
  const size = morphs ? 32 : 16, data = Buffer.alloc(verts.length * size), index = Buffer.alloc(faces.length * 6);
  verts.forEach((v, i) => {
    let at = i * size;
    for (const p of morphs ? [v.p, v.shut, v.sad] : [v.p]) {
      [...there(p), p === v.p ? v.ear ?? 0 : 0].forEach((x, k) => data.writeInt16LE(Math.round(x * SCALE), at + k * 2));
      at += 8;
    }
    [v.n[0], -v.n[1], v.n[2]].forEach((x, k) => data.writeInt8(Math.round(x * 127), at + k));
    data.writeInt8(v.kind ?? 0, at + 3);
    [...v.color, 255 * (v.open ?? 1)].forEach((x, k) => data.writeUInt8(Math.round(clamp(x, 0, 255)), at + 4 + k));
  });
  faces.flat().forEach((i, k) => index.writeUInt16LE(i, k * 2));
  return { data, index };
}
const tearAt = [eyeAt[0] + eyeWide * 0.55, eyeLow - 0.4];
const points = { ear: [EAR.x, 24, core(EAR.x, 24)], eye: [...eyeAt, bulge(...eyeAt)], tear: [...tearAt, front(...tearAt) + 0.5] };
for (const name in points) points[name] = round(there(points[name]));
const parts = { head: pack({ verts, faces }), eyes: pack(eye, true), glints: pack(glints, true) };

const entry = (name) => `${name}: { count: ${parts[name].index.length / 2}, verts: "${parts[name].data.toString("base64")}", faces: "${parts[name].index.toString("base64")}" }`;
writeFileSync(
  OUT,
  `// Made by gui/fox-model.mjs from the logo (index.html's #fox): don't edit, run it again. The 3D fox's head (fox3d.js), its
// right half, and the eyes' glints: vertices and triangles as the GPU takes them, in base64.
window.FOX_MODEL = {
  scale: ${SCALE},
  ear: [${points.ear}], // what it turns about
  eye: [${points.eye}],
  tear: [${points.tear}], // where they well up
  ${entry("head")},
  ${entry("eyes")},
  ${entry("glints")},
};
`,
);

// Android's (ui/Fox.kt FoxModel): the same as numbers of 4 bytes, the scale and the points, then each part, how many
// bytes before its vertices and before its triangles; all little-endian
const four = (write, list) => Buffer.concat(list.map((v) => ((b) => (b[write](v), b))(Buffer.alloc(4))));
const sized = (b) => [four("writeInt32LE", [b.length]), b];
mkdirSync(new URL(".", ANDROID), { recursive: true });
writeFileSync(ANDROID, Buffer.concat([four("writeFloatLE", [SCALE, ...Object.values(points).flat()]), ...Object.values(parts).flatMap((p) => [...sized(p.data), ...sized(p.index)])]));
console.log(`${verts.length} vertices and ${faces.length} triangles to half a head, ${eye.faces.length} to an eye, in ${OUT.pathname} and ${ANDROID.pathname}`);
