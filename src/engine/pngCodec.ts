import { unzlibSync, zlibSync } from 'fflate';

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// Standard IEEE 802.3 CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(data: Uint8Array, initial = 0xffffffff): number {
  let c = initial >>> 0;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeUint32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeUint32BE(chunk, 0, data.length);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crcInput = chunk.subarray(4, 8 + data.length);
  writeUint32BE(chunk, 8 + data.length, crc32(crcInput));
  return chunk;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export interface DecodedPng {
  width: number;
  height: number;
  /** Straight (non-premultiplied) 8-bit RGBA pixels of length width * height * 4. */
  pixels: Uint8ClampedArray;
}

/**
 * Losslessly encodes straight 8-bit RGBA pixel data into a standard PNG byte array.
 * Works identically in browser and Node environments with zero DOM dependencies.
 */
export function encodeRgbaToPng(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  if (width <= 0 || height <= 0 || !Number.isInteger(width) || !Number.isInteger(height)) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`);
  }
  const expectedLen = width * height * 4;
  if (pixels.length !== expectedLen) {
    throw new Error(`Invalid RGBA buffer length (${pixels.length}), expected ${expectedLen}.`);
  }

  // Raw scanlines: 1 filter byte (0 = None for exact lossless speed) + width * 4 bytes per row
  const stride = width * 4;
  const raw = new Uint8Array(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const rowOut = y * (1 + stride);
    raw[rowOut] = 0; // Filter type: None
    const rowIn = y * stride;
    raw.set(pixels.subarray(rowIn, rowIn + stride), rowOut + 1);
  }

  const compressed = zlibSync(raw, { level: 6 });

  const ihdr = new Uint8Array(13);
  writeUint32BE(ihdr, 0, width);
  writeUint32BE(ihdr, 4, height);
  ihdr[8] = 8; // Bit depth
  ihdr[9] = 6; // Color type: RGBA
  ihdr[10] = 0; // Compression: deflate
  ihdr[11] = 0; // Filter: adaptive
  ihdr[12] = 0; // Interlace: none

  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let pos = 0;
  out.set(PNG_SIGNATURE, pos);
  pos += PNG_SIGNATURE.length;
  out.set(ihdrChunk, pos);
  pos += ihdrChunk.length;
  out.set(idatChunk, pos);
  pos += idatChunk.length;
  out.set(iendChunk, pos);
  return out;
}

/**
 * Decodes an 8-bit non-interlaced PNG (RGBA, RGB, Grayscale, or Grayscale+Alpha)
 * into straight 8-bit RGBA pixels while validating signature, chunk bounds, and CRCs.
 */
export function decodePngToRgba(pngBytes: Uint8Array): DecodedPng {
  if (pngBytes.length < 33) {
    throw new Error('Invalid PNG file: too small.');
  }
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (pngBytes[i] !== PNG_SIGNATURE[i]) {
      throw new Error('Invalid PNG signature.');
    }
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let sawIhdr = false;
  let sawIend = false;
  const idatChunks: Uint8Array[] = [];

  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    if (offset + 12 + length > pngBytes.length) {
      throw new Error('Corrupted PNG: truncated chunk.');
    }

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7],
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const storedCrc = readUint32BE(pngBytes, dataEnd);
    const computedCrc = crc32(pngBytes.subarray(offset + 4, dataEnd));
    if (storedCrc !== computedCrc) {
      throw new Error(`Corrupted PNG: CRC mismatch in ${type} chunk.`);
    }

    const data = pngBytes.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      if (length !== 13) throw new Error('Corrupted PNG: invalid IHDR length.');
      width = readUint32BE(data, 0);
      height = readUint32BE(data, 4);
      bitDepth = data[8];
      colorType = data[9];
      const compression = data[10];
      const filter = data[11];
      const interlace = data[12];
      if (width <= 0 || height <= 0 || width > 1024 || height > 1024) {
        throw new Error(`Unsupported PNG dimensions: ${width}x${height}.`);
      }
      if (bitDepth !== 8) {
        throw new Error(`Unsupported PNG bit depth: ${bitDepth} (expected 8-bit).`);
      }
      if (compression !== 0 || filter !== 0) {
        throw new Error('Unsupported PNG compression/filter method.');
      }
      if (interlace !== 0) {
        throw new Error('Interlaced PNG layers are not supported.');
      }
      sawIhdr = true;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }

    offset = dataEnd + 4;
  }

  if (!sawIhdr || !sawIend || idatChunks.length === 0) {
    throw new Error('Corrupted PNG: missing required chunks.');
  }

  let channels: number;
  if (colorType === 6) channels = 4; // RGBA
  else if (colorType === 2) channels = 3; // RGB
  else if (colorType === 4) channels = 2; // Gray + Alpha
  else if (colorType === 0) channels = 1; // Gray
  else throw new Error(`Unsupported PNG color type: ${colorType}.`);

  const totalIdatLen = idatChunks.reduce((acc, c) => acc + c.length, 0);
  const combinedIdat = new Uint8Array(totalIdatLen);
  let pos = 0;
  for (const c of idatChunks) {
    combinedIdat.set(c, pos);
    pos += c.length;
  }

  let inflated: Uint8Array;
  try {
    inflated = unzlibSync(combinedIdat);
  } catch {
    throw new Error('Corrupted PNG: failed to decompress image data.');
  }

  const stride = width * channels;
  const expectedInflatedLen = height * (1 + stride);
  if (inflated.length !== expectedInflatedLen) {
    throw new Error('Corrupted PNG: unexpected decompressed image size.');
  }

  const decodedScanlines = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filterType = inflated[y * (1 + stride)];
    const srcStart = y * (1 + stride) + 1;
    const dstStart = y * stride;
    const prevStart = dstStart - stride;

    for (let x = 0; x < stride; x++) {
      const rawByte = inflated[srcStart + x];
      const left = x >= channels ? decodedScanlines[dstStart + x - channels] : 0;
      const up = y > 0 ? decodedScanlines[prevStart + x] : 0;
      const upLeft = y > 0 && x >= channels ? decodedScanlines[prevStart + x - channels] : 0;

      let recon: number;
      switch (filterType) {
        case 0:
          recon = rawByte;
          break;
        case 1:
          recon = (rawByte + left) & 0xff;
          break;
        case 2:
          recon = (rawByte + up) & 0xff;
          break;
        case 3:
          recon = (rawByte + ((left + up) >> 1)) & 0xff;
          break;
        case 4:
          recon = (rawByte + paethPredictor(left, up, upLeft)) & 0xff;
          break;
        default:
          throw new Error(`Corrupted PNG: invalid scanline filter (${filterType}).`);
      }
      decodedScanlines[dstStart + x] = recon;
    }
  }

  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    const s = i * channels;
    if (channels === 4) {
      pixels[p] = decodedScanlines[s];
      pixels[p + 1] = decodedScanlines[s + 1];
      pixels[p + 2] = decodedScanlines[s + 2];
      pixels[p + 3] = decodedScanlines[s + 3];
    } else if (channels === 3) {
      pixels[p] = decodedScanlines[s];
      pixels[p + 1] = decodedScanlines[s + 1];
      pixels[p + 2] = decodedScanlines[s + 2];
      pixels[p + 3] = 255;
    } else if (channels === 2) {
      const g = decodedScanlines[s];
      pixels[p] = g;
      pixels[p + 1] = g;
      pixels[p + 2] = g;
      pixels[p + 3] = decodedScanlines[s + 1];
    } else {
      const g = decodedScanlines[s];
      pixels[p] = g;
      pixels[p + 1] = g;
      pixels[p + 2] = g;
      pixels[p + 3] = 255;
    }
  }

  return { width, height, pixels };
}
