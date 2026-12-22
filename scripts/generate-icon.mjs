import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(__dirname, '../build/icon.png');

// Generate a crisp 512x512 Matte Obsidian (#09090B) + Warm Amber (#F59E0B) barbell PNG icon
const W = 512;
const H = 512;
const raw = Buffer.alloc((W * 4 + 1) * H);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const idx = y * (W * 4 + 1) + 1 + x * 4;
  raw[idx] = r;
  raw[idx + 1] = g;
  raw[idx + 2] = b;
  raw[idx + 3] = a;
}

function insideRoundedRect(x, y, rx, ry, rw, rh, rad) {
  if (x < rx || x >= rx + rw || y < ry || y >= ry + rh) return false;
  const cx = x < rx + rad ? rx + rad : x > rx + rw - rad ? rx + rw - rad : x;
  const cy = y < ry + rad ? ry + rad : y > ry + rh - rad ? ry + rh - rad : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= rad * rad;
}

for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0; // filter byte
  for (let x = 0; x < W; x++) {
    // Rounded obsidian squircle background
    if (!insideRoundedRect(x, y, 16, 16, 480, 480, 96)) {
      setPixel(x, y, 0, 0, 0, 0);
      continue;
    }

    // Subtle amber outer border ring
    const isInner = insideRoundedRect(x, y, 28, 28, 456, 456, 86);
    if (!isInner) {
      setPixel(x, y, 245, 158, 11, 255); // #F59E0B
      continue;
    }

    // Deep obsidian card interior (#09090B -> #111114 subtle vertical gradient)
    const t = y / H;
    setPixel(x, y, Math.round(9 + t * 10), Math.round(9 + t * 10), Math.round(11 + t * 12), 255);

    // Warm Amber Barbell Icon
    const outerLeft = insideRoundedRect(x, y, 76, 214, 34, 84, 12);
    const outerRight = insideRoundedRect(x, y, 402, 214, 34, 84, 12);
    const innerLeft = insideRoundedRect(x, y, 118, 180, 50, 152, 16);
    const innerRight = insideRoundedRect(x, y, 344, 180, 50, 152, 16);
    const bar = insideRoundedRect(x, y, 168, 234, 176, 44, 10);

    if (innerLeft || innerRight || bar) {
      setPixel(x, y, 245, 158, 11, 255); // #F59E0B
    } else if (outerLeft || outerRight) {
      setPixel(x, y, 252, 211, 77, 255); // #FCD34D highlight plates
    }
  }
}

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

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(raw, { level: 9 });
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', idat),
  chunk('IEND', Buffer.alloc(0)),
]);

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, png);
console.log(`Generated ${outPath} (${png.length} bytes)`);

// Also wrap a crisp 256x256 PNG inside a standard Windows .ico container (build/icon.ico)
// so electron-builder embeds the Windows app & installer icon directly without external converters.
const IW = 256;
const IH = 256;
const rawSmall = Buffer.alloc((IW * 4 + 1) * IH);
for (let y = 0; y < IH; y++) {
  rawSmall[y * (IW * 4 + 1)] = 0;
  for (let x = 0; x < IW; x++) {
    const srcIdx = (y * 2) * (W * 4 + 1) + 1 + (x * 2) * 4;
    const dstIdx = y * (IW * 4 + 1) + 1 + x * 4;
    rawSmall[dstIdx] = raw[srcIdx];
    rawSmall[dstIdx + 1] = raw[srcIdx + 1];
    rawSmall[dstIdx + 2] = raw[srcIdx + 2];
    rawSmall[dstIdx + 3] = raw[srcIdx + 3];
  }
}
const ihdrSmall = Buffer.alloc(13);
ihdrSmall.writeUInt32BE(IW, 0);
ihdrSmall.writeUInt32BE(IH, 4);
ihdrSmall[8] = 8;
ihdrSmall[9] = 6;
const png256 = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdrSmall),
  chunk('IDAT', zlib.deflateSync(rawSmall, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

// ICO header (6 bytes) + 1 ICONDIRENTRY (16 bytes) + PNG payload
const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type 1 = ICO
icoHeader.writeUInt16LE(1, 4); // image count = 1

const icoEntry = Buffer.alloc(16);
icoEntry[0] = 0; // 0 = 256px width
icoEntry[1] = 0; // 0 = 256px height
icoEntry[2] = 0; // palette colors
icoEntry[3] = 0; // reserved
icoEntry.writeUInt16LE(1, 4); // color planes
icoEntry.writeUInt16LE(32, 6); // bits per pixel
icoEntry.writeUInt32LE(png256.length, 8); // bytes in resource
icoEntry.writeUInt32LE(22, 12); // offset = 6 + 16

const icoPath = path.resolve(__dirname, '../build/icon.ico');
const icoBuf = Buffer.concat([icoHeader, icoEntry, png256]);
fs.writeFileSync(icoPath, icoBuf);
console.log(`Generated ${icoPath} (${icoBuf.length} bytes)`);
