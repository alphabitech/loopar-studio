# Loopar Studio

Read README.md first: what it does and how it is made.

- It is not part of Loopar. Never import from a Loopar: ask it through `src/loopar/contract.ts`. If an op is missing, it is added in Loopar first (`packages/loopar/bin/agent.ts`), and the contract only grows.
- `src/engine` imports nothing of the screen (`src/ui`, `src/window`, `src/*.ts`); a test checks both rules.
- Nothing is written in an app without the user's approval, and never outside `apps/<app>`, or what `src/engine/files.ts` opens of the framework when an extension asks for it.
- The key is never shown, logged nor sent anywhere but its provider.
- What both faces do is in `src/engine`; the terminal and the window only show it and ask for it.
- The window answers only to its own page: every new thing it is asked goes in `GET` or `POST` of `src/window/server.ts`, with its Loopar through `rootOf` and its app through `appOf`. A `GET` changes nothing.
- What one piece of work is told of the ones before, and of what is open in front, is in `src/engine/talk.ts`.
- Looking at a page is `src/engine/site.ts`. What it gives to the model never has a record of the desk: a new thing that is told of a page goes through that.
- Each step says what it was (`did`, in `src/engine/session.ts`): it is what is told of the work in a line, once it is done.
- A conversation with the model goes on from its own messages (`src/engine/kept.ts`), and what was sent is never rewritten: a different word near the start, or a tool more, and the provider's cache is lost. What changes from one time to the next (what is open, what happened since) goes at the end, as a message.
- An extension is only text: nothing of it is run.
- In the page, purple is for what waits for you, and only that.
- TypeScript that Bun runs as it is: `import type`, relative imports with their extension, `declare` for class fields, no enums. English in the code and the texts.
- Small and plain: no abstraction before it has a second use, comments say why.
- Before finishing: `bun run check` and `bun run test`.
