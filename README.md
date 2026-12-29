# Loopar Studio

Works on the apps of every [Loopar](https://github.com/alphabitech/loopar-framework) installed on a machine, with an AI model of yours, and looks after the Loopars themselves. A program of its own: it isn't part of Loopar, nor needs its server running.

```shell
curl -fsSL https://github.com/alphabitech/loopar-studio/releases/latest/download/install.sh | sh
```

For macOS and Linux (on Windows, inside WSL). It is one program, `loopar`, in `~/.loopar/bin`; it needs git, and brings Bun if it isn't there.

| | |
| --- | --- |
| `loopar` | Opens it, from any folder |
| `loopar studio` | The same in a window: the conversation, the code and the site, side by side |
| `loopar install [folder]` | A new Loopar on this machine |
| `loopar upgrade` | Brings Studio itself up to date |
| `loopar extend [what]` | Its extensions, or adds one: a folder, `owner/repo` or an address of git |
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
| `/studio` | All this in a window |

Nothing is written until you approve it, and only inside the app. Each piece of work is its own process: it goes on if you leave it or close the terminal.

## The window

On a Mac, `bun run build` also makes the app: **Loopar Studio**, in Applications, with its icon and a window of its own. It needs the tools of Apple (`xcode-select --install`), which come with git. Open it as any other, or with `loopar studio`; a folder dropped on its icon is the Loopar it opens. Without it, and in other systems, `loopar studio` opens it in the browser you have, as a window of its own if it is Chrome, Edge or Brave. It is the same work as the terminal's: what is started in one is seen in the other.

- **Site** — a site of that Loopar, signed in as you want, as a computer, a tablet or a phone sees it. It is loaded again when something is written.
- **Code** — the files of the app are under it, in the menu; here they are written, with the types Loopar gives them. What has errors isn't saved: they are told, and what you wrote stays there.
- **Proposal** — what it would write, next to what there is.
- **Push** — what changed, the message, the version, and up.
- **Log** — what the server says.

The conversation is at its side. The file that is open goes with what you ask, and what is selected of it, unless you take it off: "why this?" is enough. Each conversation remembers the files it knew, so a file has its conversations and a conversation is about as many files as it takes. All of them are in its history, to be found by their words or by a file, and gone on with.

A conversation goes on from all that was read and said in it, not from a summary: it doesn't read the same files twice, and what is sent again is taken from the provider's cache, at a tenth of its price or less. When it gets too long, what it read first is left out, and it can read it again. A proposal that waits for you goes on waiting while you ask about it, and what you ask to change is added to it. What was said is kept in `.loopar/studio/talks`, out of git, for the last 60.

The assistant can see the site too, with a browser that nobody sees (Chrome, Edge, Brave or Chromium; on a Mac without one, its own). Ask it to look at a page or, when a change shows in one, that page is opened before and after writing it: what fails since then is told, and it can correct it. The desk is looked at as the Administrator, with a session of five minutes that Loopar gives only in development, and nothing is pressed in it. The pictures are for you, and stay in `.loopar/studio/shots`; the model gets the errors, the labels of the desk and never its records, and the text of the pages that anybody can read.

The files that are open go together by their entity, page or folder: one tab for each, with a menu of its files. All of them are closed with the button at their right.

The box over the files finds them by their name and, under them, any text inside: in the app or in all of them (`⌘⇧F`). `⌘` and a click on a name, or `F12`, goes to where it is defined, in Loopar and in other apps too, where it is only read.

What is between two panels is dragged, and pressed twice it goes back. The menu and the conversation fold (`⌘B` and `⌘J`, or `Ctrl`), and long lines are wrapped with `Alt+Z` or the button over the code.

It is served by this machine to this machine only: on `127.0.0.1`, to who opened it with a key of one use. It brings everything with it; nothing comes from the internet. Closed, what works goes on.

## Extensions

An extension teaches it something more: topics the model reads when it needs them, and commands. Only texts, and none of them is run. `~/.loopar/extensions/<name>`:

```
extension.json     { "name": "…", "description": "…", "framework": true }
guide/*.md         # Title, > when to read it, > files: globs (the last one, only if it is about some files)
commands/*.md      # /name, > what it does, and what is asked, with $ARGS where what follows goes
```

`loopar extend ./mine` leaves it where it is and links it, to go on writing it; `loopar extend owner/repo` brings it with your git, so a private one works too, and again brings it up to date. `loopar extend --remove name` takes it away.

**The framework.** With an extension that says `"framework": true`, each Loopar in development that is a repository has `framework` above its apps, to be asked and changed as one more: only `packages/`, `apps/loopar/`, `bin/` and `test/`, with its types, its layers and the tests of what changed. And when an app can't go on because of something of Loopar, it stops and says what; you may have that changed first, and then it goes back to the app and goes on by itself. Without one, the framework is only read. `/model` may give it a model of its own.

## How it is made

```
src/engine/   the work: AI conversation, files, git, installs. Knows nothing of the screen
app/          the window of the Mac, and its icon
src/window/   the window: a server of this machine and its page (page/, React)
src/loopar/   what is agreed with every Loopar: the contract and the list of the machine
src/ui/       pieces of a terminal screen: buttons, text, keys, modals
src/lib/      small tools
src/*.ts      the terminal: what is shown and what each key does
```

`engine/` is apart on purpose: the terminal and the window are two faces of it. Each starts a piece of work with `session.ts` and reads how it goes from its file; what comes after each (approve, correct, back to the app) is in `flow.ts`.

**The app of the Mac.** `app/main.m` is only a window: it asks `loopar studio --url` where the page is and shows it, so a new program is a new app without making it again. Its bar are the headers of the page (`data-bar` in `app.css`): what isn't a button there moves the window. `bin/app.ts` makes it when that file or the icon change (`app/icon.svg` is what `icon.icns` is drawn from).

**The window.** `loopar studio` starts its server if it isn't there (`src/window/open.ts`), and it ends by itself when nobody has it open. The site is seen through another port, that passes it as if it were its own page (`preview.ts`): a site doesn't let another page frame it. The editor is Monaco, and the types of each file are asked to its Loopar (`code-types`). `bin/page.ts` builds the page and puts it, in one file, inside the program.

**With a Loopar.** They may be of different versions, so none of their code is loaded. It asks each one through a command it has, `packages/loopar/bin/agent.ts`; a Loopar without it is shown from its files and can be updated. The contract (`src/loopar/contract.ts`) is a copy of Loopar's, which only grows: a new op is added there first.

**What it knows.** Each Loopar brings a guide of how its apps are made, of its version (`packages/loopar/guide`), and so may the apps one is built on (`apps/<app>/guide`). The model has a line of each topic and reads the ones it needs; the first time it writes a kind of file without having read its topic, it is given it before anything is kept (`src/engine/guide.ts`). An app's own `CLAUDE.md` is told too. A Loopar from before there was a guide gives the rules of its `CLAUDE.md`.

**What it keeps.** In `~/.loopar`: `instances.json` (the Loopars; each adds itself when its server starts), `studio.json` (model, key and limit; only you can read it), `studio-spend.jsonl`, `extensions/`, `window.json` while the window is open, and `bin/loopar`. In each Loopar, `.loopar/studio`: what was done and how to undo it.

## Working on it

It needs Bun 1.5.

```shell
bun install
bun start       # from the source, without building; `bun start studio` for the window
bun run build   # makes it one program and gives it to your terminal as `loopar`
bun run check   # types and mistakes
bun run test    # those that need a Loopar use LOOPAR_DIR, or ../loopar
```

**Does the model do it well?** `bun run bench` asks yours for seven real changes to a small app (a car workshop), with the guide and without it, and tells how many come out right and what each costs. Each is checked with a test the model doesn't see. It spends on your account, up to the limit of a task each; `bun run bench --only=deliver` tries one, `bun run bench --check` is free and only proves the tests.

After a change, `bun run build` again; the one that is open keeps the old one until it closes.

**A new version.** Set it in `package.json`, commit, and push its tag:

```shell
git tag v1.1.0 && git push origin master v1.1.0
```

`.github/workflows/release.yml` makes the program for each system, installs it on Linux as anybody would, and only then publishes it; the Macs try it apart (`try-mac`), because GitHub has few of them. `bun run release` makes the same files here, in `dist/`.
