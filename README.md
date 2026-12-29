# Loopar Studio

Works on the apps of every [Loopar](https://github.com/alphabitech/loopar-framework) installed on a machine, with an AI model of yours, and looks after the Loopars themselves. A program of its own: it isn't part of Loopar, nor needs its server running.

```shell
curl -fsSL https://github.com/alphabitech/loopar-studio/releases/latest/download/install.sh | sh
```

For macOS and Linux (on Windows, inside WSL). It is one program, `loopar`, in `~/.loopar/bin`; it needs git, and brings Bun if it isn't there.

| | |
| --- | --- |
| `loopar` | Opens it, from any folder |
| `loopar install [folder]` | A new Loopar on this machine |
| `loopar upgrade` | Brings Studio itself up to date |
| `loopar list` | The Loopars there are, as JSON |
| `loopar restart`, `logs`, `prod`, `backup`… | Inside a Loopar's folder, any other command is one of that Loopar: the same as `bun loopar restart`. `loopar help` tells those it has |

## What it does

On the left, every Loopar with its apps; on the right, what you do with them.

| | |
| --- | --- |
| `/analyze` | The free checks (types, layers, tests), then a review of the code |
| `/repair` | Why it broke, and the change that fixes it — with the server down too |
| `/push` | What changed, a commit and its push. No AI |
| `/new` | A new app: you see its plan, change it in your words, and it is made in the site |
| your words | A question about the app, or a change to it. If it needs an entity that isn't there, you see that plan first; once it is made, it goes on with the code |
| `/undo` | Puts back the last change it made |
| `/start` `/stop` `/restart` `/open` `/logs` `/terminal` | That Loopar's server, its log and its own terminal |
| `/update` | Brings that Loopar up to date: a backup, the code, a build in production; if something fails, the code goes back |
| `/install` `/add` `/forget` | Another Loopar on this machine · one that is there already · off the list |
| `/model` | The model, its key and the monthly limit |

Nothing is written until you approve it, and only inside the app, never in the framework. Each piece of work is its own process: it goes on if you leave it or close the terminal.

## How it is made

```
src/engine/   the work: AI conversation, files, git, installs. Knows nothing of the screen
src/loopar/   what is agreed with every Loopar: the contract and the list of the machine
src/ui/       pieces of a terminal screen: buttons, text, keys, modals
src/lib/      small tools
src/*.ts      the terminal: what is shown and what each key does
```

`engine/` is apart on purpose: another face (a desktop app, say) starts a piece of work with `session.ts` and reads how it goes from its file, as the terminal does.

**With a Loopar.** They may be of different versions, so none of their code is loaded. It asks each one through a command it has, `packages/loopar/bin/agent.ts`; a Loopar without it is shown from its files and can be updated. The contract (`src/loopar/contract.ts`) is a copy of Loopar's, which only grows: a new op is added there first.

**What it knows.** Each Loopar brings a guide of how its apps are made, of its version (`packages/loopar/guide`), and so may the apps one is built on (`apps/<app>/guide`). The model has a line of each topic and reads the ones it needs; the first time it writes a kind of file without having read its topic, it is given it before anything is kept (`src/engine/guide.ts`). An app's own `CLAUDE.md` is told too. A Loopar from before there was a guide gives the rules of its `CLAUDE.md`.

**What it keeps.** In `~/.loopar`: `instances.json` (the Loopars; each adds itself when its server starts), `studio.json` (model, key and limit; only you can read it), `studio-spend.jsonl` and `bin/loopar`. In each Loopar, `.loopar/studio`: what was done and how to undo it.

## Working on it

It needs Bun 1.5.

```shell
bun install
bun start       # from the source, without building
bun run build   # makes it one program and gives it to your terminal as `loopar`
bun run check   # types and mistakes
bun run test    # those that need a Loopar use LOOPAR_DIR, or ../loopar
```

**Does the model do it well?** `bun run bench` asks yours for seven real changes to a small app (a car workshop), with the guide and without it, and tells how many come out right and what each costs. Each is checked with a test the model doesn't see. It spends on your account, up to the limit of a task each; `bun run bench --only=deliver` tries one, `bun run bench --check` is free and only proves the tests.

After a change, `bun run build` again; the one that is open keeps the old one until it closes.

**A new version.** Set it in `package.json`, commit, and push its tag:

```shell
git tag v1.0.1 && git push origin master v1.0.1
```

`.github/workflows/release.yml` makes the program for each system, installs it on Linux as anybody would, and only then publishes it; the Macs try it apart (`try-mac`), because GitHub has few of them. `bun run release` makes the same files here, in `dist/`.
