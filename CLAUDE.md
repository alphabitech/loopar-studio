# Loopar Studio

Read README.md first: what it does and how it is made.

- It is not part of Loopar. Never import from a Loopar: ask it through `src/loopar/contract.ts`. If an op is missing, it is added in Loopar first (`packages/loopar/bin/agent.ts`), and the contract only grows.
- `src/engine` imports nothing of the screen (`src/ui`, `src/*.ts`); a test checks both rules.
- Nothing is written in an app without the user's approval, and never outside `apps/<app>`.
- The key is never shown, logged nor sent anywhere but its provider.
- TypeScript that Bun runs as it is: `import type`, relative imports with their extension, `declare` for class fields, no enums. English in the code and the texts.
- Small and plain: no abstraction before it has a second use, comments say why.
- Before finishing: `bun run check` and `bun run test`.
