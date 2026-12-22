import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const base = 'dist/manager/';

function crc(b) {
  let c = 0xffffffff;
  for (const v of b) {
    c ^= v;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(t, b) {
  const type = Buffer.from(t);
  const n = Buffer.alloc(4);
  const c = Buffer.alloc(4);
  n.writeUInt32BE(b.length);
  c.writeUInt32BE(crc(Buffer.concat([type, b])));
  return Buffer.concat([n, type, b, c]);
}

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const mixRgb = (c1, c2, t) => {
  const k = clamp(t);
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * k),
    Math.round(c1[1] + (c2[1] - c1[1]) * k),
    Math.round(c1[2] + (c2[2] - c1[2]) * k),
  ];
};

function sdRoundedBox(x, y, hx, hy, r) {
  const qx = Math.abs(x - 80) - hx + r;
  const qy = Math.abs(y - 80) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

// Smooth polyline SDF for curves (exact capsule distance along finely sampled points)
function buildCurvePoints(fn, steps = 28) {
  const pts = [];
  for (let i = 0; i <= steps; i++) pts.push(fn(i / steps));
  return pts;
}

function sdPolyline(px, py, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = sdSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (seg < d) d = seg;
  }
  return d;
}

// Precompute smooth vector centerlines matching Public/brands/jc-services.svg
const jCurvePts = [
  [68.5, 46.5],
  [57.2, 82.5],
  ...buildCurvePoints((t) => {
    // Quadratic bezier from (57.2, 82.5) via (52.5, 94.5) to (39.5, 94.5)
    const u = 1 - t;
    return [
      u * u * 57.2 + 2 * u * t * 52.5 + t * t * 39.5,
      u * u * 82.5 + 2 * u * t * 94.5 + t * t * 94.5,
    ];
  }, 16).slice(1),
  [28.5, 94.5],
];

// Smooth sleek C curve (top right -> left spine -> bottom right)
const cCurvePts = [
  [129.5, 57.5],
  [112.5, 57.5],
  ...buildCurvePoints((t) => {
    const a = -Math.PI / 2 - t * Math.PI; // -90deg -> -270deg (left semicircle)
    return [112.5 + Math.cos(a) * 20.5, 76.0 + Math.sin(a) * 18.5];
  }, 24).slice(1),
  [130.5, 94.5],
];

function samplePixel(u, v) {
  // Deep forest background gradient + subtle center emerald glow
  const tBg = (u + v) / 320;
  let col = mixRgb([23, 52, 41], [9, 21, 16], tBg);
  const glow = Math.max(0, 1 - Math.hypot((u - 80) / 74, (v - 74) / 74));
  if (glow > 0) col = mixRgb(col, [40, 92, 71], glow * glow * 0.45);

  // Outer luminous metallic rim (gold left -> emerald right)
  const dBox = Math.abs(sdRoundedBox(u, v, 76.2, 76.2, 39.2));
  const rimAlpha = (1 - smoothstep(0.6, 1.8, dBox)) * 0.88;
  if (rimAlpha > 0) {
    const rimCol = mixRgb([235, 208, 146], [127, 214, 174], (u - 12) / 136);
    col = mixRgb(col, rimCol, rimAlpha);
  }

  // Subtle elliptical orbital ring behind the J-C mark
  const oe = Math.abs(Math.hypot((u - 80) / 57, (v - 74) / 12.2) - 1);
  if (oe < 0.08 && v < 81) {
    const orbitAlpha = (1 - smoothstep(0.015, 0.08, oe)) * 0.62;
    const orbitCol = mixRgb([229, 188, 105], [139, 224, 184], (u - 22) / 116);
    col = mixRgb(col, orbitCol, orbitAlpha);
  }

  // Connecting horizontal bridge between J and C
  const dBridge = sdSegment(u, v, 62, 72, 93, 72) - 4.7;
  const bridgeAlpha = 1 - smoothstep(-0.5, 0.7, dBridge);
  if (bridgeAlpha > 0) {
    const bCol = mixRgb([207, 148, 53], [159, 232, 198], (u - 60) / 36);
    col = mixRgb(col, bCol, bridgeAlpha);
  }

  // Slanted smooth J in warm brushed gold
  const dJ = sdPolyline(u, v, jCurvePts) - 6.0;
  const jAlpha = 1 - smoothstep(-0.5, 0.7, dJ);
  if (jAlpha > 0) {
    const jCol = mixRgb([196, 135, 36], [245, 221, 163], 1 - (v - 44) / 55);
    col = mixRgb(col, jCol, jAlpha);
  }

  // Sleek smooth C in luminous emerald -> warm gold
  const dC = sdPolyline(u, v, cCurvePts) - 6.0;
  const cAlpha = 1 - smoothstep(-0.5, 0.7, dC);
  if (cAlpha > 0) {
    const tC = (u - 88) / 46;
    const cCol =
      tC < 0.45
        ? mixRgb([125, 224, 180], [63, 160, 119], tC / 0.45)
        : mixRgb([63, 160, 119], [240, 206, 132], (tC - 0.45) / 0.55);
    col = mixRgb(col, cCol, cAlpha);
  }

  // Signature floating ivory dot above the bridge
  const dDot = Math.hypot(u - 82.5, v - 48.5) - 3.8;
  const dotAlpha = 1 - smoothstep(-0.5, 0.6, dDot);
  if (dotAlpha > 0) {
    col = mixRgb(col, [247, 246, 241], dotAlpha);
  }

  return col;
}

for (const size of [192, 512]) {
  const b = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) * 160) / size;
      const v = ((y + 0.5) * 160) / size;
      const col = samplePixel(u, v);
      const i = y * (size * 3 + 1) + 1 + x * 3;
      b[i] = col[0];
      b[i + 1] = col[1];
      b[i + 2] = col[2];
    }
  }
  const h = Buffer.alloc(13);
  h.writeUInt32BE(size);
  h.writeUInt32BE(size, 4);
  h[8] = 8;
  h[9] = 2;
  writeFileSync(
    base + 'icon-' + size + '.png',
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', h),
      chunk('IDAT', deflateSync(b)),
      chunk('IEND', Buffer.alloc(0)),
    ])
  );
}

// Android peut conserver l'icône installée si son URL reste inchangée.
// Seules les URL des icônes varient, jamais l'identité ni l'adresse du manifeste.
const manifestPath = base + 'manifest.webmanifest';
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
for (const icon of manifest.icons) {
  const [path] = icon.src.split('?');
  if (!/^\/manager\/[\w.-]+\.(png|svg)$/.test(path)) {
    throw new Error('Chemin inattendu pour une icône de JC Manager : ' + path);
  }
  const data = readFileSync('dist' + path);
  const version = createHash('sha256').update(data).digest('hex').slice(0, 16);
  icon.src = path + '?v=' + version;
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log('JC Manager : icônes versionnées dans le manifeste unifié.');
