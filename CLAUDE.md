# The command `loopar`, and Loopar Studio

Read README.md first: what it does and how it is made.

- Two things: `manager/`, the command that looks after the Loopars of a machine, stable; and `studio/`, its plugin, experimental. The manager works without the plugin, imports nothing of it nor any package, and is brought as it is, without building. Studio may use the manager's.
- The manager looks after; Studio makes and changes. What is only for keeping a Loopar alive goes in the manager, and what needs an AI in Studio.
- A Loopar keeps its own supervisor: nothing here has to run for them to run.
- The screen looks as each Loopar's own terminal (`packages/tui` there): the column of blocks, the head with its buttons, the boxes. `Enter` goes from one to the other, so what changes in one changes in the other (`manager/ui/buttons.ts`).
- A Loopar works whole without this command, and its own terminal shows all of it, the machine too: here goes only what is seen by looking at several (`manager/src/machine.ts`).
- Nothing leaves the screen: a command that asks something is asked in its panel, through its `Face`.
- A key of the screen (`manager/src/screen.ts`) has its command (`manager/loopar.ts`), and what takes long is that command, told in its place (`manager/src/jobs.ts`). `manager/ui/frame.ts` only draws: a new thing on the screen goes in its test, that tries every size.
- The model of the assistant is Studio's: the manager asks its plugin and tells it (`manager/src/assistant.ts`, `studio/engine/model.ts`), with the key by where it isn't seen, and never reads it.
- What `loopar repair` can tell by itself is in `manager/src/diagnose.ts`: a kind of fall that is seen twice gets its line there, with its test, before leaving it to the assistant.
- What tells and asks as it goes (`repair`, the assistant) does it through a `Face` (`manager/src/face.ts`), and doesn't know if it is the screen or a terminal. Studio's does it in lines of JSON: its `studio/repair.ts` prints nothing else.
- It has to work over SSH and in a small terminal, and without a terminal it tells the same and asks nothing.
- `install.sh` runs in the sh of a Mac, and its `BUN` is that of `package.json`.
- They are not part of Loopar. Never import from a Loopar: ask it through `studio/loopar/contract.ts`. If an op is missing, it is added in Loopar first (`packages/loopar/bin/agent.ts`), and the contract only grows.
- `studio/engine` imports nothing of the screen (`studio/window`, `studio/*.ts`, `manager/ui`); a test checks these rules.
- What is worked on is the whole folder of a Loopar. What each thing of it is (code, a setting, keys, records, what programs make) is in `studio/lib/kinds.ts`, by its path, and everything that lists, reads, searches or writes asks it: nothing decides that by itself.
- Nothing is written without the user's approval, and only what `writable` (`studio/engine/files.ts`) lets: the framework where it is on a branch and in development, nothing of the code in production.
- A model never gets a key nor a record: of a setting, its text without keys (`withoutKeys`, `studio/lib/redact.ts`); of an `.env`, its names. What is missing or old of the rest, `studio/engine/state.ts` says.
- What git doesn't keep is kept by `studio/engine/trash.ts` before it is changed or taken away. An app and a site aren't folders to be moved or deleted: they have tables.
- Each app is its own repository: what is asked of git asks it in the one the file is of (`partOf`, `reposOf`).
- The key is never shown, logged nor sent anywhere but its provider.
- What is done is in `studio/engine`; the window and `studio/repair.ts` only show it and ask for it. In production no code is written: `explain`, in `studio/engine/tasks.ts`.
- The window answers only to its own page: every new thing it is asked goes in `GET` or `POST` of `studio/window/server.ts`, with its Loopar through `rootOf` and its app through `appOf`. A `GET` changes nothing.
- Its terminals (`studio/window/terminals.ts`) are a shell of whoever uses it, as any editor's: they are let in as the rest of the window is, by its cookie and its origin.
- What one piece of work is told of the ones before, and of what is open in front, is in `studio/engine/talk.ts`.
- Looking at a page is `studio/engine/site.ts`. What it gives to the model never has a record of the desk: a new thing that is told of a page goes through that.
- Each step says what it was (`did`, in `studio/engine/session.ts`): it is what is told of the work in a line, once it is done.
- A conversation with the model goes on from its own messages (`studio/engine/kept.ts`), and what was sent is never rewritten: a different word near the start, or a tool more, and the provider's cache is lost. What changes from one time to the next (what is open, what happened since) goes at the end, as a message.
- An extension is only text: nothing of it is run.
- Which model goes on is `studio/engine/ladder.ts`, by what the checks and the user said, never by what a model thinks of itself. How strong each is (`power`) and its price are written in `settings.ts`: a new model of the list needs both.
- Releasing (`studio/engine/release.ts`) is only of the user: no tool of the model starts it. What is published is made on GitHub, from the tag.
- A command the model wants is asked for (`studio/engine/command.ts`) and run by the user, in a terminal of the window: the model runs nothing.
- Studio is worked on from Studio (`studio/engine/itself.ts`): its folder is one more of the list, with no server, sites nor apps, its checks are `bun run check` and `bun run test`, and what is kept of that work is out of its repository, that is public. What is of a Loopar asks `isStudio` or `whole` first.
- In the page, purple is for what waits for you, and only that.
- TypeScript that Bun runs as it is: `import type`, relative imports with their extension, `declare` for class fields, no enums. English in the code and the texts.
- Small and plain: no abstraction before it has a second use, comments say why.
- Before finishing: `bun run check` and `bun run test`.
