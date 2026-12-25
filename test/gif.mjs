// A small GIF reader, so the tests check what a viewer would show and not what the encoder meant to write.
export function readGif(b) {
  let p = 13; const u16 = i => b[i] | b[i + 1] << 8, w = u16(6), h = u16(8), frames = [], screen = new Uint8Array(w * h * 3);
  const table = f => { const n = 3 * 2 ** ((f & 7) + 1), t = b.subarray(p, p + n); p += n; return t; };
  const blocks = () => { const out = []; while (b[p]) { out.push(b.subarray(p + 1, p + 1 + b[p])); p += b[p] + 1; } p++; return Buffer.concat(out); };
  const global = b[10] & 128 ? table(b[10]) : null; let loop = null, gce = {};
  for (;;) {
    const kind = b[p++];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const type = b[p++];
      if (type === 0xf9) { gce = { delay: u16(p + 2) * 10, clear: b[p + 1] & 1 ? b[p + 4] : -1, dispose: b[p + 1] >> 2 & 7 }; blocks(); }
      else { const d = blocks(); if (type === 0xff && d.toString('latin1', 0, 11) === 'NETSCAPE2.0') loop = d[12] | d[13] << 8; }
      continue;
    }
    if (kind !== 0x2c) throw Error(`bad GIF block ${kind} at ${p - 1}`);
    const x = u16(p), y = u16(p + 2), fw = u16(p + 4), fh = u16(p + 6), flags = b[p + 8]; p += 9;
    const colors = flags & 128 ? table(flags) : global, size = b[p++], idx = lzw(blocks(), size, fw * fh); let painted = 0;
    for (let i = 0; i < idx.length; i++) if (idx[i] !== gce.clear) { const at = ((y + Math.floor(i / fw)) * w + x + i % fw) * 3, c = idx[i] * 3; screen[at] = colors[c]; screen[at + 1] = colors[c + 1]; screen[at + 2] = colors[c + 2]; painted++; }
    frames.push({ ...gce, painted, pixels: screen.slice() }); gce = {};
  }
  return { w, h, loop, frames, trailing: b.length - p };
}
function lzw(data, size, count) {
  const out = new Uint8Array(count), clear = 1 << size, prefix = new Int32Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let width = size + 1, next = clear + 2, old = -1, first = 0, bits = 0, acc = 0, n = 0;
  for (const byte of data) {
    acc |= byte << bits; bits += 8;
    while (bits >= width) {
      let c = acc & (1 << width) - 1; acc >>>= width; bits -= width;
      if (c === clear) { width = size + 1; next = clear + 2; old = -1; continue; }
      if (c === clear + 1) return n === count ? out : fail(n, count);
      if (old < 0) { out[n++] = first = c; old = c; continue; }
      const now = c; let top = 0;
      if (c >= next) { stack[top++] = first; c = old; }
      while (c >= clear) { stack[top++] = suffix[c]; c = prefix[c]; }
      first = suffix[c]; stack[top++] = first;
      while (top) out[n++] = stack[--top];
      if (next < 4096) { prefix[next] = old; suffix[next++] = first; if (next === 1 << width && width < 12) width++; }
      old = now;
    }
  }
  return n === count ? out : fail(n, count);
}
const fail = (n, count) => { throw Error(`frame has ${n} pixels, expected ${count}`); };

// Share of pixels that differ visibly. Small differences come from the palette and from font rasterising on other CPUs.
export function difference(a, b, stepA = 3, stepB = 3, tolerance = 48) {
  const n = a.length / stepA; if (n !== b.length / stepB) return 1; let bad = 0;
  for (let i = 0; i < n; i++) if (Math.abs(a[i * stepA] - b[i * stepB]) > tolerance || Math.abs(a[i * stepA + 1] - b[i * stepB + 1]) > tolerance || Math.abs(a[i * stepA + 2] - b[i * stepB + 2]) > tolerance) bad++;
  return bad / n;
}
