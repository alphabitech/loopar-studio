/**
 * A signature without a name ("ad hoc") for a program for Mac, made on any
 * system: what `codesign --sign -` does, which only a Mac has. Bun signs the
 * ones for Apple chips; the ones for Intel come with Bun's own signature,
 * that no longer matches. A signature is the hash of each page of the file.
 */
import fs from "node:fs";

const SEGMENT = 0x19, SIGNATURE = 0x1d, PAGE = 4096;
const ADHOC = 0x2;

export function signForMac(file: string, name = "loopar", flags = ADHOC) {
  const old = fs.readFileSync(file);
  if (old.readUInt32LE(0) !== 0xfeedfacf) throw new Error(`${file} isn't a program for Mac`);
  let at = 0, linkedit = 0, text = { offset: 0n, size: 0n };
  for (let i = 0, p = 32; i < old.readUInt32LE(16); i++, p += old.readUInt32LE(p + 4)) {
    const kind = old.readUInt32LE(p);
    if (kind === SIGNATURE) at = p;
    if (kind !== SEGMENT) continue;
    const segment = old.toString("latin1", p + 8, p + 24).replace(/\0+$/, "");
    if (segment === "__LINKEDIT") linkedit = p;
    if (segment === "__TEXT") text = { offset: old.readBigUInt64LE(p + 40), size: old.readBigUInt64LE(p + 48) };
  }
  if (!at || !linkedit) throw new Error(`${file} has no place for a signature`);

  const end = old.readUInt32LE(at + 8);
  const pages = Math.ceil(end / PAGE);
  const id = Buffer.from(`${name}\0`);
  const hashes = 88 + id.length;
  const directory = Buffer.alloc(hashes + pages * 32);
  const size = 20 + directory.length;

  // The header says where the signature is, and it is signed too: first it, then the hashes.
  const out = Buffer.concat([old.subarray(0, end), Buffer.alloc(size)]);
  const from = Number(out.readBigUInt64LE(linkedit + 40));
  out.writeUInt32LE(size, at + 12);
  out.writeBigUInt64LE(BigInt(Math.ceil((end + size - from) / PAGE) * PAGE), linkedit + 32);
  out.writeBigUInt64LE(BigInt(end + size - from), linkedit + 48);

  // magic, length, version, flags, where the hashes and the name are, special ones, pages, what is signed
  [0xfade0c02, directory.length, 0x20400, flags, hashes, 88, 0, pages, end].forEach((n, i) => directory.writeUInt32BE(n, i * 4));
  directory.set([32, 2, 0, Math.log2(PAGE)], 36); // SHA-256
  directory.writeBigUInt64BE(text.offset, 64);
  directory.writeBigUInt64BE(text.size, 72);
  directory.writeBigUInt64BE(1n, 80); // the main program
  directory.set(id, 88);
  for (let i = 0; i < pages; i++) directory.set(new Bun.CryptoHasher("sha256").update(out.subarray(i * PAGE, Math.min((i + 1) * PAGE, end))).digest(), hashes + i * 32);

  [0xfade0cc0, size, 1, 0, 20].forEach((n, i) => out.writeUInt32BE(n, end + i * 4));
  out.set(directory, end + 20);
  fs.writeFileSync(file, out);
}
