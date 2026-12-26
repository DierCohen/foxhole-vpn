// The native screens' pictures as Android vector drawables (res/drawable): the window's icons and fox (index.html's
// sprite, <symbol>s) as ic_<name>.xml and fox.xml, its flags (gui/renderer/flags/*.svg) as flag_<code>.xml, and the
// foxes of its pictures (gui/renderer/img: Firefox's curious fox and Kit's head and tail) as fox_curious.xml,
// kit_head.xml and kit_tail.xml; the fox in one color, for the status bar (ic_notify.xml) and the launcher's themed
// icons (ic_launcher_monochrome.xml); and in parts, for the notification (note_fox*.xml). Run it again after changing them: node scripts/vectors.mjs
//
// The SVG here is simple, and so is this: shapes (path, rect, circle, ellipse, line, polygon, polyline) become paths;
// groups and nested <svg>s become <group>s (a nested one clipped to its view box); fills and strokes are inherited as
// SVG has them, and a <style>'s classes are applied; linear gradients, in their shapes' own box (SVG's default, the
// fox's) or in the drawing's (userSpaceOnUse, turned by a gradientTransform that keeps their angles), are mapped onto
// the drawing, their stops' opacity in their colors; a clip-path clips a group around what it's on.
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(mobile, "..");
const out = join(mobile, "android/app/src/main/res/drawable");
const HEAD = (from) => `<?xml version="1.0" encoding="utf-8"?>\n<!-- Made by mobile/scripts/vectors.mjs from ${from}: change it there, then run the script again. -->\n`;

/** The elements of an SVG text, as a tree: { tag, attrs, kids }. Enough for the window's SVG (no text, no CDATA). */
function parse(svg) {
  const top = { tag: "#root", attrs: {}, kids: [] };
  const stack = [top];
  for (const m of svg.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([\w:-]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g)) {
    const [, close, tag, attrText, self] = m;
    if (close) {
      if (stack.pop().tag !== tag) throw new Error(`</${tag}> doesn't close what's open`);
      continue;
    }
    const attrs = Object.fromEntries([...attrText.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((a) => [a[1], a[2]]));
    const el = { tag, attrs, kids: [] };
    stack.at(-1).kids.push(el);
    if (!self) stack.push(el);
  }
  return top;
}

const num = (v, d = 0) => (v === undefined ? d : parseFloat(v));
const fmt = (n) => String(Math.round(n * 1000) / 1000);

/** A shape's outline as path data. */
function pathOf({ tag, attrs: a }) {
  switch (tag) {
    case "path":
      return a.d;
    case "rect": {
      const [x, y, w, h] = [num(a.x), num(a.y), num(a.width), num(a.height)];
      let rx = a.rx ?? a.ry, ry = a.ry ?? a.rx;
      rx = Math.min(num(rx), w / 2);
      ry = Math.min(num(ry), h / 2);
      if (!rx || !ry) return `M${fmt(x)},${fmt(y)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z`;
      const arc = (dx, dy) => `a${fmt(rx)},${fmt(ry)} 0 0 1 ${fmt(dx)},${fmt(dy)}`;
      return `M${fmt(x + rx)},${fmt(y)}h${fmt(w - 2 * rx)}${arc(rx, ry)}v${fmt(h - 2 * ry)}${arc(-rx, ry)}h${fmt(-(w - 2 * rx))}${arc(-rx, -ry)}v${fmt(-(h - 2 * ry))}${arc(rx, -ry)}Z`;
    }
    case "circle":
    case "ellipse": {
      const [cx, cy] = [num(a.cx), num(a.cy)];
      const [rx, ry] = tag === "circle" ? [num(a.r), num(a.r)] : [num(a.rx), num(a.ry)];
      return `M${fmt(cx - rx)},${fmt(cy)}a${fmt(rx)},${fmt(ry)} 0 1 0 ${fmt(2 * rx)},0a${fmt(rx)},${fmt(ry)} 0 1 0 ${fmt(-2 * rx)},0Z`;
    }
    case "line":
      return `M${fmt(num(a.x1))},${fmt(num(a.y1))}L${fmt(num(a.x2))},${fmt(num(a.y2))}`;
    case "polygon":
    case "polyline": {
      const p = a.points.trim().split(/[\s,]+/).map(Number);
      const pairs = [];
      for (let i = 0; i + 1 < p.length; i += 2) pairs.push(`${fmt(p[i])},${fmt(p[i + 1])}`);
      return `M${pairs.join("L")}${tag === "polygon" ? "Z" : ""}`;
    }
  }
  return null;
}

/** An arc's ellipse, from SVG's arc between two points: [cx, cy, rx, ry] (the radii grown as SVG grows them); null for none. */
function arcEllipse(x1, y1, rx, ry, phi, large, sweep, x2, y2) {
  const c = Math.cos((phi * Math.PI) / 180), s = Math.sin((phi * Math.PI) / 180);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  if ((!dx && !dy) || !rx || !ry) return null;
  const px = c * dx + s * dy, py = -s * dx + c * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const l = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (l > 1) [rx, ry] = [rx * Math.sqrt(l), ry * Math.sqrt(l)];
  const k = (large !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px)));
  const qx = (k * rx * py) / ry, qy = (-k * ry * px) / rx;
  return [c * qx - s * qy + (x1 + x2) / 2, s * qx + c * qy + (y1 + y2) / 2, rx, ry];
}

/**
 * The box a path's points (its ends and control points: a little wide around curves; an arc's whole ellipse: right for
 * a circle, wide for a part of one) fall in: [x, y, w, h].
 */
function box(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g);
  const xs = [], ys = [];
  let x = 0, y = 0, sx = 0, sy = 0, cmd = "M", i = 0;
  const n = () => parseFloat(tokens[i++]);
  const at = (nx, ny) => (xs.push(nx), ys.push(ny));
  const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const up = cmd.toUpperCase(), rel = cmd !== up;
    if (up === "Z") {
      [x, y] = [sx, sy];
      continue;
    }
    const v = Array.from({ length: ARGS[up] }, n);
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (up === "H") x = ox + v[0];
    else if (up === "V") y = oy + v[0];
    else if (up === "A") {
      const e = arcEllipse(x, y, v[0], v[1], v[2], v[3], v[4], ox + v[5], oy + v[6]);
      const [ex, ey] = !e ? [0, 0] : v[2] ? [Math.max(e[2], e[3]), Math.max(e[2], e[3])] : [e[2], e[3]]; // turned: its circle's
      if (e) at(e[0] - ex, e[1] - ey), at(e[0] + ex, e[1] + ey);
      [x, y] = [ox + v[5], oy + v[6]];
    }
    else {
      for (let k = 0; k + 1 < v.length; k += 2) at(ox + v[k], oy + v[k + 1]);
      [x, y] = [ox + v.at(-2), oy + v.at(-1)];
    }
    at(x, y);
    if (up === "M") {
      [sx, sy] = [x, y];
      cmd = rel ? "l" : "L"; // pairs after a move are lines
    }
  }
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  return [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0];
}

/** "#abc", "#aabbcc", a name: Android's #AARRGGBB (`alpha`: its opacity), or null for none. */
function color(c, alpha = 1) {
  if (!c || c === "none" || c === "transparent") return null;
  const a = Math.round(alpha * 255).toString(16).toUpperCase().padStart(2, "0");
  if (c === "currentColor" || c === "white") return `#${a}FFFFFF`;
  if (c === "black") return `#${a}000000`;
  const h = c.replace("#", "");
  const full = h.length === 3 ? [...h].map((d) => d + d).join("") : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`a color this doesn't know: ${c}`);
  return `#${a}${full.toUpperCase()}`;
}

/**
 * A <style>'s classes put on the elements they're on, as attributes (over the element's own, as CSS is): enough for
 * an illustrator's export (.st1{fill:url(#a)}, .st2,.st3{…}).
 */
function applyClasses(el, css) {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({
    classes: m[1].split(",").map((x) => x.trim()),
    decls: m[2].split(";").map((d) => d.split(":").map((x) => x.trim())).filter((d) => d.length === 2 && d[0]),
  }));
  const walk = (e) => {
    const mine = (e.attrs.class ?? "").split(/\s+/).filter(Boolean).map((c) => "." + c);
    for (const r of rules) {
      if (r.classes.some((c) => !/^\.[\w-]+$/.test(c))) throw new Error(`a selector this doesn't know: ${r.classes.join(",")}`);
      if (r.classes.some((c) => mine.includes(c))) for (const [k, v] of r.decls) e.attrs[k] = v;
    }
    e.kids.forEach(walk);
  };
  walk(el);
}

/** A gradient's point (x, y) through its gradientTransform: one that keeps angles (a turn, a flip, a scale and a move). */
function gradientPoint(g, x, y) {
  const t = g.attrs.gradientTransform;
  if (!t) return [x, y];
  const m = /^\s*matrix\(([^)]*)\)\s*$/.exec(t);
  if (!m) throw new Error(`a gradientTransform this doesn't know: ${t}`);
  const [a, b, c, d, e, f] = m[1].trim().split(/[\s,]+/).map(Number);
  // a linear gradient's lines stay square to it only if its angles are kept
  if (Math.abs(a * c + b * d) > 1e-9 || Math.abs(Math.hypot(a, b) - Math.hypot(c, d)) > 1e-9) throw new Error(`a gradientTransform that skews: ${t}`);
  return [a * x + c * y + e, b * x + d * y + f];
}

/** An SVG transform as a vector drawable group's attributes. */
function groupTransform(t) {
  if (!t) return "";
  const m = /^\s*(rotate|translate|scale)\(([^)]*)\)\s*$/.exec(t);
  if (!m) throw new Error(`a transform this doesn't know: ${t}`);
  const v = m[2].trim().split(/[\s,]+/).map(Number);
  if (m[1] === "rotate") return ` android:rotation="${fmt(v[0])}" android:pivotX="${fmt(v[1] ?? 0)}" android:pivotY="${fmt(v[2] ?? 0)}"`;
  if (m[1] === "translate") return ` android:translateX="${fmt(v[0])}" android:translateY="${fmt(v[1] ?? 0)}"`;
  return ` android:scaleX="${fmt(v[0])}" android:scaleY="${fmt(v[1] ?? v[0])}"`;
}

const INHERITED = ["fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "fill-opacity", "stroke-opacity"];

/** An element and what's in it as vector drawable XML, with the style it inherits. */
function draw(el, style, gradients, pad) {
  const own = { ...style };
  for (const k of INHERITED) if (el.attrs[k] !== undefined) own[k] = el.attrs[k];
  // clipped (clip-path: url(#…)): a group clipped to its clip path's shapes, around it
  const clip = /^url\(#([\w-]+)\)$/.exec(el.attrs["clip-path"] ?? "")?.[1];
  if (clip) {
    const c = gradients[clip];
    if (!c || c.tag !== "clipPath") throw new Error(`no clipPath #${clip}`);
    const shape = c.kids.map((k) => pathOf(k)).join(" ").replace(/\s+/g, " ").trim();
    const { "clip-path": _, ...rest } = el.attrs;
    return `${pad}<group>\n${pad}  <clip-path android:pathData="${shape}" />\n${draw({ ...el, attrs: rest }, style, gradients, pad + "  ")}${pad}</group>\n`;
  }
  const inner = () => el.kids.map((k) => draw(k, own, gradients, pad + "  ")).join("");
  if (el.tag === "g") return `${pad}<group${groupTransform(el.attrs.transform)}>\n${inner()}${pad}</group>\n`;
  if (el.tag === "svg") {
    // a nested view: its view box fitted to its place (same scale both ways, as these are), clipped to it
    const [vx, vy, vw, vh] = el.attrs.viewBox.split(/[\s,]+/).map(Number);
    const s = num(el.attrs.width) / vw;
    const tx = num(el.attrs.x) - vx * s, ty = num(el.attrs.y) - vy * s;
    return `${pad}<group android:scaleX="${fmt(s)}" android:scaleY="${fmt(s)}" android:translateX="${fmt(tx)}" android:translateY="${fmt(ty)}">\n` +
      `${pad}  <clip-path android:pathData="M${fmt(vx)},${fmt(vy)}h${fmt(vw)}v${fmt(vh)}h${fmt(-vw)}Z" />\n${inner()}${pad}</group>\n`;
  }
  if (["defs", "linearGradient", "stop", "title", "style", "clipPath"].includes(el.tag)) return "";
  const d = pathOf(el);
  if (d === null) throw new Error(`an element this doesn't know: <${el.tag}>`);
  const opacity = num(el.attrs.opacity, 1);
  let attrs = ` android:pathData="${d.replace(/\s+/g, " ").trim()}"`;
  let fillXml = "";
  const fill = own.fill ?? "#000";
  const grad = /^url\(#([\w-]+)\)$/.exec(fill)?.[1];
  if (grad) {
    const g = gradients[grad];
    if (!g) throw new Error(`no gradient #${grad}`);
    if (g.tag !== "linearGradient") throw new Error(`#${grad} isn't a linear gradient`);
    let ends;
    if (g.attrs.gradientUnits === "userSpaceOnUse") {
      ends = [gradientPoint(g, num(g.attrs.x1), num(g.attrs.y1)), gradientPoint(g, num(g.attrs.x2, 1), num(g.attrs.y2))];
    } else {
      if (g.attrs.gradientTransform) throw new Error(`#${grad}: a gradientTransform in its shape's box`);
      const [bx, by, bw, bh] = box(d);
      ends = [[bx + num(g.attrs.x1) * bw, by + num(g.attrs.y1) * bh], [bx + num(g.attrs.x2, 1) * bw, by + num(g.attrs.y2) * bh]];
    }
    const stops = g.kids.filter((k) => k.tag === "stop").map((s) => `${pad}      <item android:offset="${fmt(num(s.attrs.offset))}" android:color="${color(s.attrs["stop-color"], num(s.attrs["stop-opacity"], 1))}" />\n`).join("");
    fillXml = `${pad}  <aapt:attr name="android:fillColor">\n${pad}    <gradient android:type="linear" android:startX="${fmt(ends[0][0])}" android:startY="${fmt(ends[0][1])}" android:endX="${fmt(ends[1][0])}" android:endY="${fmt(ends[1][1])}">\n${stops}${pad}    </gradient>\n${pad}  </aapt:attr>\n`;
  } else if (color(fill)) attrs += ` android:fillColor="${color(fill)}"`;
  if (fill !== "none") {
    const a = opacity * num(own["fill-opacity"], 1);
    if (a !== 1) attrs += ` android:fillAlpha="${fmt(a)}"`;
  }
  const stroke = color(own.stroke);
  if (stroke) {
    attrs += ` android:strokeColor="${stroke}" android:strokeWidth="${fmt(num(own["stroke-width"], 1))}"`;
    if (own["stroke-linecap"]) attrs += ` android:strokeLineCap="${own["stroke-linecap"]}"`;
    if (own["stroke-linejoin"]) attrs += ` android:strokeLineJoin="${own["stroke-linejoin"]}"`;
    const a = opacity * num(own["stroke-opacity"], 1);
    if (a !== 1) attrs += ` android:strokeAlpha="${fmt(a)}"`;
  }
  return fillXml ? `${pad}<path${attrs}>\n${fillXml}${pad}</path>\n` : `${pad}<path${attrs} />\n`;
}

/** A drawing (its <svg> or <symbol>) as a vector drawable, `size` dp square (or [width, height]). */
function vector(el, style, gradients, size, from) {
  const [, , vw, vh] = el.attrs.viewBox.split(/[\s,]+/).map(Number);
  const [w, h] = Array.isArray(size) ? size : [size, size];
  const body = el.kids.map((k) => draw(k, style, gradients, "  ")).join("");
  const aapt = body.includes("aapt:attr") ? ' xmlns:aapt="http://schemas.android.com/aapt"' : "";
  return `${HEAD(from)}<vector xmlns:android="http://schemas.android.com/apk/res/android"${aapt}\n    android:width="${fmt(w)}dp" android:height="${fmt(h)}dp"\n    android:viewportWidth="${fmt(vw)}" android:viewportHeight="${fmt(vh)}">\n${body}</vector>\n`;
}

const all = (el, tag) => [...(el.tag === tag ? [el] : []), ...el.kids.flatMap((k) => all(k, tag))];

// index.html's sprite: the icons (the window's .i: a 1.8 stroke in the text's color, round ends) and the fox
const html = readFileSync(join(root, "gui/renderer/index.html"), "utf8");
const sprite = parse(html.slice(html.indexOf('<svg class="sprite"'), html.indexOf("</svg>", html.indexOf('<svg class="sprite"')) + 6));
const gradients = Object.fromEntries(all(sprite, "linearGradient").map((g) => [g.attrs.id, g]));
const ICON = { fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" };
let icons = 0;
for (const s of all(sprite, "symbol")) {
  const id = s.attrs.id;
  const name = id === "fox" ? "fox" : `ic_${id.replace(/^i-/, "").replace(/-/g, "_")}`;
  // a logo in its own colors (svg.brand: Cloudflare's, Google's), each of its shapes filled: drawn as it is, unstroked
  const shapes = ["path", "rect", "circle", "ellipse", "line", "polygon", "polyline"].flatMap((tag) => all(s, tag));
  const logo = shapes.length > 0 && shapes.every((p) => p.attrs.fill && p.attrs.fill !== "none");
  writeFileSync(join(out, `${name}.xml`), vector(s, id === "fox" || logo ? {} : ICON, gradients, id === "fox" ? 64 : 24, "gui/renderer/index.html"));
  icons++;
}

// the fox in one color: its head, with holes for its eyes and nose, a little bigger than they are (seen small)
{
  const [cheeks, fur, , eyes, , , nose] = all(sprite, "symbol").find((s) => s.attrs.id === "fox").kids;
  /** A path of absolute points, bigger about its own middle. */
  const bigger = (d, k) => {
    const [x, y, w, h] = box(d);
    let i = 0;
    return d.replace(/[\d.]+/g, (n) => fmt((i++ % 2 ? y + h / 2 : x + w / 2) * (1 - k) + n * k));
  };
  const holes = eyes.attrs.d.split(/(?<=Z)/).map((d) => bigger(d, 1.3)).join("");
  const { cx, cy, rx, ry } = nose.attrs;
  const hole = pathOf({ tag: "ellipse", attrs: { cx, cy, rx: rx * 1.3, ry: ry * 1.3 } });
  const shape = [fur.attrs.d + holes + hole, cheeks.attrs.d + hole]
    .map((d) => `<path android:fillColor="#FFFFFFFF" android:fillType="evenOdd"\n      android:pathData="${d}" />\n`);
  const one = (size, body) => `${HEAD("gui/renderer/index.html")}<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="${size}dp" android:height="${size}dp"\n    android:viewportWidth="${size === 24 ? 64 : size}" android:viewportHeight="${size === 24 ? 64 : size}">\n${body}</vector>\n`;
  writeFileSync(join(out, "ic_notify.xml"), one(24, shape.map((p) => "  " + p).join("")));
  // the launcher's 108 dp, the fox across 58 of them (as gui/app-icons.mjs has it)
  const k = 58 / 62;
  writeFileSync(join(out, "ic_launcher_monochrome.xml"), one(108, `  <group android:scaleX="${fmt(k)}" android:scaleY="${fmt(k)}" android:translateX="${fmt(54 - 32 * k)}" android:translateY="${fmt(54 - 32 * k)}">\n${shape.map((p) => "    " + p).join("")}  </group>\n`));
}

// the notification's fox (FoxholeService), in parts that move: its head, its eyes, their lids, and the z's of its sleep.
// Awake (note_fox.xml, which note_dozing.xml and note_looking.xml bring to life), and asleep (note_fox_asleep.xml)
{
  const [cheeks, fur, muzzle, eyes, glint, glint2, nose] = all(sprite, "symbol").find((s) => s.attrs.id === "fox").kids;
  const paths = (list, pad) => list.map((k) => draw(k, {}, gradients, pad)).join("");
  const line = (name, d, color, width, alpha, pad) => `${pad}<path android:name="${name}" android:pathData="${d}" android:strokeColor="${color}" android:strokeWidth="${width}" android:strokeLineCap="round" android:strokeLineJoin="round" android:strokeAlpha="${alpha}" />\n`;
  const fox = (asleep) => {
    const z = (name, x, y, k) =>
      `  <group android:name="${name}" android:translateX="${x}" android:translateY="${y}" android:scaleX="${k}" android:scaleY="${k}">\n${line(`${name}_line`, "M0,0h6l-6,7h6", "#FFFF9319", 2.2, asleep ? 1 : 0, "    ")}  </group>\n`;
    const open = `      <group android:name="eyes" android:pivotX="32" android:pivotY="35.4"${asleep ? ' android:scaleY="0"' : ""}>\n${paths([eyes, glint, glint2], "        ")}      </group>\n`;
    const lids = line("lids", "M20.9,35.4Q23.88,38.6 26.9,35.4M37.1,35.4Q40.12,38.6 43.1,35.4", "#FF3A1668", 1.7, asleep ? 1 : 0, "      ");
    return `${HEAD("gui/renderer/index.html")}<vector xmlns:android="http://schemas.android.com/apk/res/android" xmlns:aapt="http://schemas.android.com/aapt"\n    android:width="44dp" android:height="40dp"\n    android:viewportWidth="70.4" android:viewportHeight="64">\n  <group android:translateY="4">\n    <group android:name="head" android:pivotX="32" android:pivotY="54">\n${paths([cheeks, fur, muzzle], "      ")}${open}${lids}${paths([nose], "      ")}    </group>\n  </group>\n${z("z1", 53, 13, 0.8)}${z("z2", 60, 3, 1.1)}</vector>\n`;
  };
  writeFileSync(join(out, "note_fox.xml"), fox(false));
  writeFileSync(join(out, "note_fox_asleep.xml"), fox(true));
}

// the window's pictures of foxes (gui/renderer/img): Firefox's curious fox (Settings' Mozilla accounts), and Kit's head
// and tail, over and out of the sign-in screen's Sign in. Each as big in dp as its view box is in pixels, as the window draws them
const IMGS = ["fox-curious", "kit-head", "kit-tail"];
for (const f of IMGS) {
  const text = readFileSync(join(root, "gui/renderer/img", `${f}.svg`), "utf8");
  const svg = parse(text).kids[0];
  applyClasses(svg, [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n"));
  const defs = Object.fromEntries(all(svg, "linearGradient").concat(all(svg, "clipPath")).map((g) => [g.attrs.id, g]));
  const [, , vw, vh] = svg.attrs.viewBox.split(/[\s,]+/).map(Number);
  writeFileSync(join(out, `${f.replace(/-/g, "_")}.xml`), vector(svg, {}, defs, [vw, vh], `gui/renderer/img/${f}.svg`));
}

// Kit looking in over the edge of the Locations' invite is a picture in the window too: the same one
copyFileSync(join(root, "gui/renderer/img/kit-peek.webp"), join(out, "../drawable-nodpi/kit_peek.webp"));

// the flags. Fox Knocks Hub's (hub.svg, Firefox's logo) is soft gradients and shadows, more than a vector drawable
// draws: it's a picture, res/drawable-nodpi/flag_hub.png, that SVG drawn 192 px square. After changing it:
// rsvg-convert -w 192 -h 192 gui/renderer/flags/hub.svg -o mobile/android/app/src/main/res/drawable-nodpi/flag_hub.png
const PICTURES = new Set(["hub"]);
const flags = readdirSync(join(root, "gui/renderer/flags")).filter((f) => f.endsWith(".svg"));
for (const f of flags) {
  if (PICTURES.has(f.slice(0, -4))) continue;
  const svg = parse(readFileSync(join(root, "gui/renderer/flags", f), "utf8")).kids[0];
  writeFileSync(join(out, `flag_${f.slice(0, -4)}.xml`), vector(svg, {}, {}, 60, `gui/renderer/flags/${f}`));
}
// the flags by their location's code, for the screens (ui/Flags.kt)
const kt = join(mobile, "android/app/src/main/java/io/github/diercohen/foxhole/ui/Flags.kt");
const codes = flags.map((f) => f.slice(0, -4));
writeFileSync(
  kt,
  `// Made by mobile/scripts/vectors.mjs from gui/renderer/flags/: change them there, then run the script again.
package io.github.diercohen.foxhole.ui

import io.github.diercohen.foxhole.R

/** The locations with a flag (res/drawable/flag_<code>.xml; Fox Knocks Hub's logo a picture, drawable-nodpi), by their code; the rest show their code. */
val FLAGS: Map<String, Int> = mapOf(
${codes.map((c) => `  "${c.toUpperCase()}" to R.drawable.flag_${c},`).join("\n")}
)
`,
);
console.log(`${icons} icons, ${IMGS.length} foxes and ${flags.length} flags in ${out}, and ${kt}`);
