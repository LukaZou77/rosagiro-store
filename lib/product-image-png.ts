import "server-only";

import { promisify } from "node:util";
import { crc32, deflate, inflate } from "node:zlib";

const compress = promisify(deflate);
const decompress = promisify(inflate);
const signature = Buffer.from("89504e470d0a1a0a", "hex");
const supportedChunks = new Set([
  "IHDR", "IDAT", "IEND", "PLTE", "tRNS", "bKGD", "gAMA", "sRGB", "iCCP", "sBIT",
  "cHRM", "pHYs", "tEXt", "zTXt", "iTXt", "eXIf", "tIME"
]);

// Accept only a bounded, non-interlaced 8-bit RGB/RGBA image. The allowlist
// excludes animation, signatures and unknown extensions. Never unpack metadata.
function readImageData(source: Buffer) {
  if (source.length < 45 || !source.subarray(0, 8).equals(signature)) return;
  const parts: Buffer[] = [];
  let rowBytes = 0;
  let height = 0;
  let start = 0;
  let end = 0;
  let offset = 8;
  for (let count = 0; count < 1024 && offset + 12 <= source.length; count++) {
    const size = source.readUInt32BE(offset);
    const next = offset + size + 12;
    if (next > source.length) return;
    const type = source.toString("latin1", offset + 4, offset + 8);
    if (!supportedChunks.has(type) || crc32(source.subarray(offset + 4, next - 4)) !== source.readUInt32BE(next - 4)) return;
    const data = source.subarray(offset + 8, next - 4);
    if (count === 0) {
      if (type !== "IHDR" || size !== 13 || data[8] !== 8 || data[10] || data[11] || data[12]) return;
      const width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const channels = data[9] === 2 ? 3 : data[9] === 6 ? 4 : 0;
      if (!channels || !width || !height || width > 4096 || height > 4096 || width * height > 3_000_000) return;
      rowBytes = 1 + width * channels;
    } else if (type === "IHDR") {
      return;
    } else if (type === "IDAT") {
      if (end && offset !== end) return;
      if (!start) start = offset;
      parts.push(data);
      end = next;
    } else if (type === "IEND") {
      if (size || next !== source.length || !start) return;
      return { start, end, rowBytes, expected: rowBytes * height, compressed: Buffer.concat(parts) };
    }
    offset = next;
  }
}

// Only replace IDAT. Keep the original filtered scanlines (including hidden
// RGB in transparent pixels), orientation, profiles and all other chunks intact.
export async function optimizeProductPng(source: Buffer) {
  try {
    const image = readImageData(source);
    if (!image) return source;
    const { start, end, rowBytes, expected, compressed } = image;
    // Node's types omit the info:true overload. Reject trailing data instead
    // of silently discarding anything beyond the first zlib stream.
    const decoded = await decompress(compressed, { info: true, maxOutputLength: expected }) as unknown as {
      buffer: Buffer; engine: { bytesWritten: number };
    };
    if (decoded.engine.bytesWritten !== compressed.length) return source;
    const rows = decoded.buffer;
    if (rows.length !== expected) return source;
    for (let i = 0; i < expected; i += rowBytes) {
      if (rows[i] > 4) return source;
    }
    const smaller = await compress(rows, { level: 6, maxOutputLength: end - start - 12 });
    if (smaller.length + 12 >= end - start) return source;
    const verified = await decompress(smaller, { maxOutputLength: expected });
    if (!verified.equals(rows)) return source;

    const result = Buffer.alloc(source.length - (end - start) + smaller.length + 12);
    source.copy(result, 0, 0, start);
    result.writeUInt32BE(smaller.length, start);
    result.write("IDAT", start + 4);
    smaller.copy(result, start + 8);
    result.writeUInt32BE(crc32(result.subarray(start + 4, start + 8 + smaller.length)), start + 8 + smaller.length);
    source.copy(result, start + 12 + smaller.length, end);
    return result;
  } catch {
    // A corrupt stream or a larger candidate must never block the original upload.
    return source;
  }
}
