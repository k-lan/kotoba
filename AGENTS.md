# Kotoba

Read HANDOFF.md before changing card behavior. Use pnpm and strict TypeScript. Run pnpm check before committing.

- Keep features independent under src/features. Each owns its UI, data contracts and behavior. Only the composition root wires public index.ts exports together. No sibling feature imports.
- No source comments. Permit at most one narrowly scoped @ts-expect-error for an untraceable external API type mismatch in a feature's external folder. Format the reason as “external API …”. Prefer runtime validation. No explicit any.
- Keep startup small. Load optional imports on demand. Separate server dependencies from client code. Do not introduce services until a feature needs them.
- Keep private exports, screenshots, recordings and templates under ignored private/. Never stage them or send them to providers by default. Do not run imported scripts.
- Preserve original Anki data and history. Test imports against synthetic fixtures. Get confirmation before destructive migrations.
- In src, avoid type assertions and non-null assertions. Use runtime checks or narrowing. Only the Anki parser may import papaparse. Cover changes to tools/checker.mjs with regression tests.
