/** A version of a repository that publishes itself with a tag: tested before, pushed whole or not at all, and followed on GitHub. */
import { afterAll, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { onGitHub, publishes, release, releasing } from "../studio/engine/release.ts";
import { STUDIO } from "../studio/engine/files.ts";

const DIR = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-release-"))), ROOT = path.join(DIR, "it"), UP = path.join(DIR, "up.git");
afterAll(() => fs.rmSync(DIR, { recursive: true, force: true }));
const put = (f: string, t: string) => { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), t); };
const sh = (cwd: string, ...a: string[]) => { const r = Bun.spawnSync(["git", ...a], { cwd }); if (r.exitCode) throw new Error(r.stderr.toString()); return r.stdout.toString().trim(); };
const FLOW = ".github/workflows/release.yml", PACKAGE = '{\n  "name": "it",\n  "version": "1.0.0",\n  "other": { "version": "9.9.9" }\n}\n';
put("package.json", PACKAGE); put(FLOW, 'on:\n  push:\n    tags: ["v*"]\n'); put(".github/workflows/check.yml", "on:\n  push:\n    branches: [\"**\"]\n");
sh(DIR, "init", "-q", "--bare", "-b", "master", UP); sh(ROOT, "init", "-q", "-b", "master"); sh(ROOT, "config", "user.name", "x"); sh(ROOT, "config", "user.email", "x@x");
const save = (m: string) => { sh(ROOT, "add", "-A"); sh(ROOT, "commit", "-qm", m); };
save("First"); sh(ROOT, "remote", "add", "origin", UP); sh(ROOT, "push", "-q", "-u", "origin", "master");

const ran: string[] = [];
let ok = true, meanwhile = () => {};
const check = async (what: any) => { ran.push(what); meanwhile(); return { name: what, ok: ok || what !== "tests", note: "1 fail", problems: ok ? [] : [{ file: "test/a.test.ts", line: 0, text: "a is small" }] }; };
const go = async (version: string, notes = "- It does more\n\n# And this") => { const job = await release(ROOT, STUDIO, { version, notes }, check); while (job.on) await Bun.sleep(10); return job; };
const tags = () => sh(UP, "tag", "--list");

test("only where a workflow starts with the tag", () => {
  expect([publishes(ROOT, STUDIO), publishes(ROOT, "gym")]).toEqual(["release.yml", ""]);
  put(FLOW, 'on:\n  push:\n    tags: ["app-*"]\n');
  expect(publishes(ROOT, STUDIO)).toBe("");
  put(FLOW, 'on:\n  push:\n    tags: ["v*"]\n');
});

test("the one package.json says, while it isn't out; its tests first, and what it brings goes in its tag", async () => {
  const before = (await releasing(ROOT, STUDIO))!;
  expect([before.next, before.last, before.why, before.commits]).toEqual([["1.0.0", "1.0.1", "1.1.0", "2.0.0"], "", "", ["First"]]);
  await expect(release(ROOT, STUDIO, { version: "7.0.0", notes: "x" }, check)).rejects.toThrow("next versions");
  await expect(release(ROOT, STUDIO, { version: "1.0.0", notes: " " }, check)).rejects.toThrow("what it brings");
  const job = await go("1.0.0");
  expect([job.error, job.steps.map((s) => s.state).join(), ran.join()]).toEqual(["", "ok,ok,ok,ok,ok", "types,tests"]);
  expect([tags(), sh(UP, "tag", "--list", "--format=%(contents)", "v1.0.0")]).toEqual(["v1.0.0", "- It does more\n\n# And this"]);
  expect((await releasing(ROOT, STUDIO))!.why).toBe("Nothing was committed since the last one.");
});

test("what doesn't pass, or changes while it is tested, isn't published", async () => {
  put("a.ts", "1");
  expect((await releasing(ROOT, STUDIO))!.why).toBe("1 file isn't committed: a version is of what is committed.");
  save("A file");
  ok = false;
  expect((await go("1.0.1")).error).toBe("Its tests don't pass: 1 fail. Nothing was published.\ntest/a.test.ts a is small");
  ok = true; meanwhile = () => put("a.ts", "2");
  expect((await go("1.0.1")).error).toMatch(/Something changed while/);
  meanwhile = () => {}; save("Another");
  expect([tags(), fs.readFileSync(path.join(ROOT, "package.json"), "utf8")]).toEqual(["v1.0.0", PACKAGE]);
});

test("one that can't be pushed leaves no tag, and can be tried again", async () => {
  const hook = path.join(UP, "hooks", "pre-receive");
  fs.mkdirSync(path.dirname(hook), { recursive: true }); fs.writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  expect((await go("1.1.0")).error).not.toBe("");
  expect(sh(ROOT, "tag", "--list")).toBe("v1.0.0");
  fs.rmSync(hook);
  expect((await releasing(ROOT, STUDIO))!.next[0]).toBe("1.1.0");
  expect((await go("1.1.0")).error).toBe("");
  expect([tags(), sh(UP, "log", "--format=%s", "-1", "v1.1.0"), sh(UP, "show", "v1.1.0:package.json")]).toEqual(["v1.0.0\nv1.1.0", "Version 1.1.0", PACKAGE.replace("1.0.0", "1.1.0").trim()]);
  // Somebody else's, that isn't here.
  put("a.ts", "3"); save("More"); sh(UP, "tag", "v1.1.1", "master");
  sh(ROOT, "config", "remote.origin.tagOpt", "--no-tags");
  expect((await go("1.1.1")).error).toMatch(/in the repository already/);
});

test("how it goes on GitHub: made, failed with its reason, or published", async () => {
  let run: any = null, out: any = null, asked = 0;
  const api = Bun.serve({ port: 0, fetch(req) {
    asked++;
    const p = new URL(req.url).pathname.replace("/repos/me/it/", "");
    const r = p.startsWith("releases/") ? out : p === "actions/runs" ? { workflow_runs: run ? [run] : [] } : p.endsWith("/jobs") ? { jobs: [{ id: 5, name: "build", status: "completed", conclusion: "failure", steps: [{ name: "Tests", conclusion: "failure" }] }, { id: 6, name: "publish", status: "completed", conclusion: "skipped" }] } : [{ annotation_level: "failure", message: "exit code 1" }];
    return r ? Response.json(r) : new Response("", { status: 404 });
  } });
  process.env.STUDIO_GITHUB = `http://127.0.0.1:${api.port}`;
  try {
    const see = (tag: string) => onGitHub("https://github.com/me/it.git", tag);
    expect((await see("v1.0.0")).state).toBe("none");
    run = { id: 7, status: "in_progress" };
    expect((await see("v2.0.0")).state).toBe("running");
    run = { id: 7, status: "completed", conclusion: "failure" };
    expect(await see("v3.0.0")).toEqual({ tag: "v3.0.0", state: "failed", url: "https://github.com/me/it/actions/runs/7", jobs: [{ name: "build", state: "fail", step: "Tests" }], problems: ["build: exit code 1"] });
    out = { draft: false };
    const n = asked;
    expect([(await see("v4.0.0")).state, (await see("v4.0.0")).url, asked - n]).toEqual(["published", "https://github.com/me/it/releases/tag/v4.0.0", 1]);
    expect((await onGitHub("git@example.com:me/it.git", "v4.0.0")).state).toBe("unknown");
  } finally { void api.stop(true); delete process.env.STUDIO_GITHUB; }
});
