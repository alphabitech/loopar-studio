import fs from "node:fs";

/** The last `bytes` of a file as lines (the first, likely partial, dropped). */
export function readTail(file: string, bytes = 64 * 1024): string[] | null {
  try {
    const { size } = fs.statSync(file);
    const start = Math.max(0, size - bytes);
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    let lines = buf.toString("utf8").split("\n");
    if (start > 0) lines = lines.slice(1);
    if (lines[lines.length - 1] === "") lines.pop();
    return lines;
  } catch {
    return null;
  }
}
