import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcIconPath = path.join(rootDir, 'build', 'icon.png');
const resDir = path.join(rootDir, 'android', 'app', 'src', 'main', 'res');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0;
    rgba.copy(raw, rowOff + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodeRgbaPng(pngBuf) {
  let offset = 8;
  let width = 0;
  let height = 0;
  const idatChunks = [];
  while (offset < pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.toString('ascii', offset + 4, offset + 8);
    const data = pngBuf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const colorType = data[9];
      if (colorType !== 6) {
        throw new Error(`Expected RGBA PNG (colorType 6), got ${colorType}`);
      }
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * 4;
  const rgba = Buffer.alloc(stride * height);

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const srcStart = y * (stride + 1) + 1;
    const dstStart = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = inflated[srcStart + i];
      const a = i >= 4 ? rgba[dstStart + i - 4] : 0;
      const b = y > 0 ? rgba[dstStart - stride + i] : 0;
      const c = y > 0 && i >= 4 ? rgba[dstStart - stride + i - 4] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 0xff;
      else if (filter === 2) val = (x + b) & 0xff;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (x + paethPredictor(a, b, c)) & 0xff;
      rgba[dstStart + i] = val;
    }
  }
  return { width, height, rgba };
}

function resizeRgbaBilinear(src, dstW, dstH, options = {}) {
  const { roundMask = false, paddingRatio = 0 } = options;
  const out = Buffer.alloc(dstW * dstH * 4);
  const padX = dstW * paddingRatio;
  const padY = dstH * paddingRatio;
  const innerW = dstW - padX * 2;
  const innerH = dstH - padY * 2;
  const cx = dstW / 2;
  const cy = dstH / 2;
  const radius = Math.min(dstW, dstH) / 2;

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const dstIdx = (y * dstW + x) * 4;
      if (roundMask) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > radius * radius) {
          continue;
        }
      }
      const nx = (x - padX) / innerW;
      const ny = (y - padY) / innerH;
      if (nx < 0 || nx >= 1 || ny < 0 || ny >= 1) {
        continue;
      }
      const sx = nx * (src.width - 1);
      const sy = ny * (src.height - 1);
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const y1 = Math.min(src.height - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;

      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src.rgba[i00 + c] * (1 - fx) + src.rgba[i10 + c] * fx;
        const bot = src.rgba[i01 + c] * (1 - fx) + src.rgba[i11 + c] * fx;
        out[dstIdx + c] = Math.round(top * (1 - fy) + bot * fy);
      }
    }
  }
  return out;
}

if (!fs.existsSync(srcIconPath)) {
  throw new Error(`Missing source icon: ${srcIconPath}`);
}

const src = decodeRgbaPng(fs.readFileSync(srcIconPath));

const densities = [
  { folder: 'mipmap-mdpi', launcher: 48, foreground: 108 },
  { folder: 'mipmap-hdpi', launcher: 72, foreground: 162 },
  { folder: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
  { folder: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
  { folder: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
];

for (const d of densities) {
  const dir = path.join(resDir, d.folder);
  fs.mkdirSync(dir, { recursive: true });

  const square = resizeRgbaBilinear(src, d.launcher, d.launcher);
  fs.writeFileSync(path.join(dir, 'ic_launcher.png'), encodeRgbaPng(d.launcher, d.launcher, square));

  const round = resizeRgbaBilinear(src, d.launcher, d.launcher, { roundMask: true });
  fs.writeFileSync(
    path.join(dir, 'ic_launcher_round.png'),
    encodeRgbaPng(d.launcher, d.launcher, round)
  );

  // Place icon cleanly inside the Android adaptive icon 66% safe zone (~18% padding on each side)
  const fg = resizeRgbaBilinear(src, d.foreground, d.foreground, { paddingRatio: 0.18 });
  fs.writeFileSync(
    path.join(dir, 'ic_launcher_foreground.png'),
    encodeRgbaPng(d.foreground, d.foreground, fg)
  );
}

console.log(`Generated Android mipmap launcher icons from ${srcIconPath}!`);
