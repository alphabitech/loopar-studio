/**
 * A Loopar to try things on, for the tests that need one: LOOPAR_DIR, or the
 * folder `loopar` beside this one. They run in it, make apps/loopar-test-*
 * and take it away. Without one those tests are skipped.
 */
import { test as all } from "node:test";
import path from "node:path";
import { isLoopar } from "../studio/loopar/instances.ts";

const dir = path.resolve(process.env.LOOPAR_DIR || path.join(import.meta.dirname, "../../loopar"));
export const LOOPAR = isLoopar(dir) ? dir : null;
if (LOOPAR) process.chdir(LOOPAR);
else console.log(`Without a Loopar (LOOPAR_DIR) the tests that need one are skipped: there is none in ${dir}`);

export const withLoopar = (name: string, fn: () => unknown) => (LOOPAR ? all(name, fn as any) : all.skip(name, fn as any));
