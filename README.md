# loopar

The command that installs and looks after every [Loopar](https://github.com/alphabitech/loopar-framework) of a machine, each with the version of Bun it is made for. And, as a plugin of it, **Loopar Studio**: a window to make and change apps, with an AI model of yours.

```shell
curl -fsSL https://loopar.build/install | sh -s my-project
```

macOS and Linux; on Windows, inside WSL. It needs curl, git and tar, never `sudo`, and goes in `~/.loopar`. That line also installs a first Loopar in `my-project`; without `-s my-project`, only the command.

## Looking after them

`loopar`, from any folder, is a screen with all of them: at the left, each with its state; at the right, the one that is chosen, with what can be done and what its server says. `Enter` goes into its own terminal, that looks the same, and `q` comes back. Nothing leaves this screen: what is being done, what it says and what it asks are seen in it.

Above them, **Machine** is what they share: its CPU, memory and disk, how much of it each one takes, and who has the ports 80 and 443, where only one of them should be. It warns when two are in the same one.

| | | |
| --- | --- | --- |
| `Enter` | `loopar console [name]` | Its own terminal: sites, backups, tests |
| `s` `r` | `loopar start`, `stop`, `restart [name \| all]` | Its server |
| `a` | `loopar repair [name]` | Why it doesn't work, and putting it right |
| `l` | `loopar logs [name]` | All it says |
| `o` | `loopar open [name]` | Its site, in the browser |
| `u` | `loopar update [name]` | A backup, the new code and its Bun, and the server on them. If something fails, all goes back |
| `b` | `loopar boot [name] [--off]` | It starts with the machine, and comes back if it falls |
| `m` | `loopar studio model` | The model of the assistant: which one, its key and the most it may spend in a month |
| `n` `+` `-` | `loopar install [folder]`, `add`, `forget` | A new one · one that is here already · off the list |
| `e` | `loopar studio [name]` | Loopar Studio |
| | `loopar list [--json]` | The same list, for another program or without a terminal |
| | `loopar clean`, `loopar upgrade` | Delete the Buns that nobody uses · the command itself, up to date |

A name is that of its folder; inside the folder it isn't needed. There, any other command is of that Loopar (`loopar backup`, `loopar build`…), and `loopar bun …` is its Bun.

### When one falls

In the list it is red, with what it said. `a` opens its repair right there, in its panel; `loopar repair` is the same in any terminal:

1. **What can be told without an AI**, and for free: whether something it uses isn't installed, another program has its port, the disk is full, the database doesn't let it in, the machine went off, its apps don't load; and what changed in the last day. Most falls end here, with something to say yes to.
2. **The assistant**, if that isn't enough and you want it. It reads the error and the code, tells why, and proposes. You can ask it, or have it do it another way. While it works you can look at the others: the list says when it waits for you. It is in the terminal, so it works in a server too. With room, it is beside the log. It comes with Loopar Studio, and uses your model: `m` chooses it.
3. **You say yes.** Where it is developed, it writes the change, checks it and starts the server; it can be undone. In production the code isn't touched: it starts it again or goes back to the release of before, and tells what to change where it is developed.

### Each one, its Bun

A Loopar says which version it is made for (`packageManager` in its `package.json`) and runs with that one, kept once in `~/.loopar/bun`, whoever uses it. Bringing one up to date never changes another, and none uses the Bun that the machine may have.

## Loopar Studio

> **Experimental**, and nothing needs it: it is only installed if you ask for it.

```shell
loopar studio          # the first time, it installs it (3 MB)
loopar studio model    # or m, in the screen of `loopar`: its model, its key and the most it may spend in a month
```

On the left, every Loopar with its apps; in the middle, the site, the code, what it proposes and the log; on the right, the conversation.

| | |
| --- | --- |
| your words | A conversation: a question about the app, or a change to it. With no app chosen, about the whole Loopar. If it needs an entity that isn't there, you see that plan first; once it is made, it goes on with the code |
| `/analyze` | The free checks (types, layers, tests), then a review of the code |
| `/repair` | Why it broke, and the change that fixes it, with the server down too |
| `/new` | A new app: you see its plan, change it in your words, and it is made in the site |

When it needs to run something (the tests, a script), it shows you the command: it runs in the terminal of the window if you press Run, and it goes on with what it said.

Studio can work on itself too: built from its repository (`bun run build`), its folder is one more of the list. What you approve is tried with its own checks and tests, and is used once you press Build and open it again.

Nothing is written until you approve it, and only inside the app. Each piece of work is its own process: it goes on if you close the window.

On a Mac, `bun run build` (below) also makes its app: **Loopar Studio**, in Applications. It needs the tools of Apple (`xcode-select --install`), which come with git. A folder dropped on its icon is the Loopar it opens. Without it, and in other systems, it opens in the browser you have, as a window of its own if it is Chrome, Edge or Brave.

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

### Extensions

An extension teaches it something more: topics the model reads when it needs them, and commands. Only texts, and none of them is run. `~/.loopar/extensions/<name>`:

```
extension.json     { "name": "…", "description": "…", "framework": true }
guide/*.md         # Title, > when to read it, > files: globs (the last one, only if it is about some files)
commands/*.md      # /name, > what it does, and what is asked, with $ARGS where what follows goes
```

`loopar studio extend ./mine` leaves it where it is and links it, to go on writing it; `loopar studio extend owner/repo` brings it with your git, so a private one works too, and again brings it up to date. `loopar studio extend --remove name` takes it away.

**Its terminals.** `Ctrl+`` ` ``, or its button, opens them (with Shift, over all the window) under what is being looked at: a shell in the folder of the app, with your own settings and the Bun of its Loopar first, and that Loopar's own terminal. Hidden, or with the page loaded again, what runs in them goes on; closing Studio ends it. With a text selected, *Ask about it* takes it to the conversation: the assistant sees nothing else of them.

**The project.** A Loopar is seen as the folder it is: the framework, its apps, its sites and its settings. What git ignores is dimmed, read when it is opened and never searched; a new folder in `.gitignore` is enough. Files are made, renamed and deleted there (right button, F2, ⌘⌫), and what is deleted goes to a trash of its own, in `.loopar/studio/trash`, for 30 days; so does how a setting was before each change, since git doesn't keep it. What is pressed says what is asked about: an app, the framework, or all of it. A change may touch several, and each is checked with its own checks; in Push each repository has its own commits.

**What the model sees.** Code, whole. Settings (`config/`, `sites/<site>/config…`), without the values of their keys. Of an `.env`, which names it has. Nothing of what the sites keep, nor of what programs make: for that it asks how the project stands (libraries that aren't installed, a build of other code, a site whose database doesn't answer), the same that is seen in Server, without an AI and with the server down.

**Its models.** Some come ready in Settings, and you add as many as you want: of OpenAI, DeepSeek, Anthropic, Google, xAI, Mistral or OpenRouter, any other that speaks as OpenAI does, or one that runs in your machine. Each needs its id and its prices, that keep your limit, and each provider its key. Try asks it for one word and to use a tool, that is what it needs to work here. One table says who works and who reviews. Settings tells too what this month went to, by model and by app.

**When it doesn't get it right.** You work with one model, and stronger ones of the same account wait for when they are needed. If the checks fail three times after what it wrote, or you say three times that it still isn't right, in any language, the next one goes on by itself, told what was tried and not to trust it. It stays for that conversation, under the same limits; a new one starts with the usual model. How many tries, and how far it may go up, are in Settings: with GPT-6 Luna, up to GPT-6.2 Sol, unless you choose otherwise; one above that is offered with a button. Under what you write you can choose the model of a conversation yourself.

**Each proposal is tried before you see it.** In a closed copy of the project, with only its code: its types, its layers, and the tests that name what changes, with those the model writes. What fails because of it goes back to the model, twice at most; then you see it with what it gave. What runs there is code that nobody has read yet, so the system closes it (Seatbelt on a Mac, bubblewrap on Linux): it writes only in the copy, reads nothing of yours, neither keys, settings nor sites, and reaches no network but its own machine. On a Mac that leaves the programs that listen in it, except databases and the servers of your Loopars. It is looked at each time, and if it isn't closed nothing is run. `loopar studio apart` says how it is in yours; `STUDIO_APART=off` leaves it out. Never in production.

**A second look.** In Settings there is a Reviewer, one for all Studio: another model, better if it is of another provider or a stronger one. It works only where you turn it on, with the eye below what you write, or ask for it in your words, and stays on in that conversation. It looks once at each change, with what you asked and not with what its author says of it. What it finds wrong it has to prove with a test that fails in the closed copy; then it corrects it itself, adds that test to those of the app, and all is tried again. What it can't prove is left as a note, for you to decide. So a test has the last word, and it doesn't go round again. Without a closed copy it only leaves notes. What is said of the code, as when you ask to evaluate a module, it checks against the code, and what isn't true is taken out before you read it. Under each answer it says who reviewed it and what it corrected. It counts in the same limits, and its provider receives the code too. With Review on, no stronger model goes on by itself; and one that is the reviewer works without review: nobody reviews their own work.

**The framework** is changed where it is developed: in a Loopar in development whose repository is on a branch. At a version it is only read, because a version doesn't change: open a branch from it, and publish the next one. In production no code is written, by hand nor by the model: it is looked into and brought back, and only its settings are changed, by hand, after asking.

## How it is made

```
install.sh          what brings the command the first time
manager/            the command: plain TypeScript that uses nothing but Bun, brought as it is
  loopar.ts         each command, and what it needs
  src/              one Loopar from outside, its Bun, its state; install, update, diagnose, repair, screen; the machine
  ui/               a terminal: its drawing (frame.ts, that only draws), its keys
studio/             the plugin
  engine/           the work: AI conversation, files, git. Knows nothing of the screen
  window/           the window: a server of this machine and its page (page/, React)
  repair.ts         the assistant of `loopar repair`, and setting the model
  loopar/           what is agreed with every Loopar
  app/              the window of the Mac, and its icon
bin/                building it: the page, the plugin, the app of the Mac, what is published
```

**The manager** is one for all, so it is part of none: `~/.loopar/manager` is this repository, and it knows a Loopar by its files, its supervisor's socket and its own commands, of whatever version. Each Loopar keeps its own supervisor, that starts it again when it falls: with this command broken, or not there, they go on running. What takes long is the same command whether it is typed or done from the screen, where its steps are told under the Loopar it is of.

**Loopar Studio** has no Bun of its own: it is its code in one file and its page in another, the same for every system, in `~/.loopar/plugins/studio`, and runs on one of the Buns that are here. `engine/` starts each piece of work with `session.ts` and reads how it goes from its file; what comes after each (approve, correct, back to the app) is in `flow.ts`.

**The window.** `loopar studio` starts its server if it isn't there (`studio/window/open.ts`), and it ends by itself when nobody has it open. The site is seen through another port, that passes it as if it were its own page (`preview.ts`): a site doesn't let another page frame it. The editor is Monaco, and the types of each file are asked to its Loopar (`code-types`). The app of the Mac (`studio/app/main.m`) is only a window: it asks `loopar studio --url` where the page is and shows it. Its bar are the headers of the page (`data-bar` in `app.css`).

**With a Loopar.** They may be of different versions, so none of their code is loaded. Studio asks each one through a command it has, `packages/loopar/bin/agent.ts`; the contract (`studio/loopar/contract.ts`) is a copy of Loopar's, which only grows: a new op is added there first.

**What it knows.** Each Loopar brings a guide of how its apps are made, of its version (`packages/loopar/guide`), and so may the apps one is built on (`apps/<app>/guide`). The model has a line of each topic and reads the ones it needs; the first time it writes a kind of file without having read its topic, it is given it before anything is kept (`studio/engine/guide.ts`). An app's own `CLAUDE.md` is told too. A Loopar from before there was a guide gives the rules of its `CLAUDE.md`.

**What is kept.** In `~/.loopar`: `instances.json` (the Loopars; each adds itself when its server starts), `bun/`, `manager/`, `plugins/`, `bin/loopar`; and of Studio, `studio.json` (model, key and limit; only you can read it), `studio-spend.jsonl`, `extensions/`, and `window.json` while the window is open. In each Loopar, `.loopar/studio`: what was done and how to undo it.

## Working on it

It needs Bun 1.5.

```shell
bun install
bun run build   # `loopar` is now the one of this folder, with its Studio (and its app, on a Mac)
bun run check   # types and mistakes
bun run test    # those that need a Loopar use LOOPAR_DIR, or ../loopar
```

What changes in `manager/` is used at once; after changing `studio/`, `bun run build` again: what is open keeps the one from before until it closes. `sh install.sh` alone does only the command.

**Does the model do it well?** `bun run bench` asks yours for seven real changes to a small app (a car workshop), with the guide and without it, and tells how many come out right and what each costs. Each is checked with a test the model doesn't see. It spends on your account, up to the limit of a task each; `bun run bench --only=deliver` tries one, `--model=sol` measures another of the list, `bun run bench --check` is free and only proves the tests.

**A new version.** In Loopar Studio, with this folder open: Push › New release. It asks for the number and what it brings (an AI writes it from the commits, and you correct it), runs the checks and the tests here, and pushes the tag; then it tells how it goes on GitHub. Any repository whose workflow starts with a tag like `v1.2.3` has it. By hand: set it in `package.json`, commit, and push its tag. The command is brought from the branch, so it is out with the push; Studio, with the tag:

```shell
git tag v2.0.0 && git push origin master v2.0.0
```

`.github/workflows/release.yml` makes the plugin, installs all as anybody would, on Linux and on a Mac, and publishes it. `bun run release` makes the same files here, in `dist/`.

The icons of files and folders are of [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT).
