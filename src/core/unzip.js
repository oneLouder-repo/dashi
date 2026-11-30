/**
 * A small .zip reader, for the browser and the server alike (alpha 0.8, stage 4: Common Cartridge
 * import). Reads the central directory, then each file: stored as is, or deflated (inflated with
 * the platform's DecompressionStream). No zip64, no encryption: course packages don't need them.
 *
 *   await unzip(bytes, { maxFiles, maxBytes })  → Map<name, Uint8Array>
 */
const dec = new TextDecoder();

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** @param {Uint8Array} bytes */
export async function unzip(bytes, { maxFiles = 2000, maxBytes = 200 * 1048576 } = {}) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end of central directory record: within the last 64 KB + 22 bytes.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('That isn’t a zip file.');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if (count > maxFiles) throw new Error(`Too many files in the package (${count}).`);
  const out = new Map();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('The zip’s directory is damaged.');
    const method = v.getUint16(at + 10, true);
    const csize = v.getUint32(at + 20, true);
    const size = v.getUint32(at + 24, true);
    const nameLen = v.getUint16(at + 28, true);
    const extraLen = v.getUint16(at + 30, true);
    const commentLen = v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    total += size;
    if (total > maxBytes) throw new Error('The package is too big to open here.');
    if (v.getUint32(local, true) !== 0x04034b50) throw new Error('The zip is damaged.');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + csize);
    if (method === 0) out.set(name, raw.slice());
    else if (method === 8) out.set(name, await inflate(raw));
    else throw new Error(`${name} is packed in a way Dashi can’t open.`);
  }
  return out;
}
