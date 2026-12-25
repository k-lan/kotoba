Run every command through `./run`. It finds Node 24 and pnpm, and installs dependencies when they are missing. A bare `pnpm` can crash on this machine's older default Node.

| Command | Use |
| --- | --- |
| `./run check` | Required before committing. About 15 seconds |
| `./run control` | Drives the real Mac app or website with sample data, one command at a time. `--help` lists the commands |
| `./run dev` | Web version. Uses the shared preview data where it has access, otherwise a sample deck, and prints which. Add `--mode sample` to force the sample deck |
| `./run app` | Mac app with a sample library and a stand-in YouTube page. Add `--live` for real YouTube. Cards still go to the sample library |
| `./run phone` | Writes the shared code the iPhone app needs and opens it in Xcode. `generate` only writes the code. `synced` records that the phone matches the web screens |

After changing the interface, mining or `tools/desktop`, follow `.claude/skills/verify-kotoba/SKILL.md` to prove the change in the running app. Don't write a separate browser or Electron script. Say what you didn't verify.

A feature change isn't finished until its steps in `.claude/skills/verify-kotoba/features/` have been run and updated in the same commit. `./run check` fails when a page, tab or menu item has no steps.

The Mac app and mining are tested only on the user's Mac. In a cloud session, use `./run control open web` for everything else and say mining is unverified. `./run control` opens the app invisibly and without focus, so it may run while the user works. Ask before `./run app` or `./run desktop`: they open a real window.

`./run desktop` and the installed app, `~/Applications/復習.app`, use the real library. Don't create or grade cards there.

`tools/checker.mjs` rejects code comments, `any`, type assertions, unlisted dependencies, unregistered effects and imports that skip a feature's `index.ts`. `src/phone/` uses `shared.ts` instead.

A rule the iPhone app also needs goes in the feature's `shared.ts`: no React, no browser APIs. `src/phone/core.ts` runs those files on the phone, and `worker/` may import them too. Don't write such a rule again in Swift. `ios/parity.json` says which features the phone has. When `./run check` reports a changed web screen, make the same change in `ios/Kotoba`, or decide that the phone doesn't need it, then run `./run phone synced`. Never run it only to pass the check. See **iPhone app** in `README.md`.

No feature may exist only in local development. Mining runs only in the Mac app, so don't add a browser version for testing. Guard desktop features on `window.kotoba`, never on `localhost`.

Pushing to `main` deploys the website. Apply new files in `migrations/` first. Fetch before starting a large change.

Keep real decks, screenshots, recordings and templates in ignored `private/`. Use synthetic test data.

Every imported Migaku word with status `KNOWN` was marked by hand, including words with no card. Treat these words as known. Migaku doesn't export when each word was marked, so many share an import date. Don't read that as a bulk mark, and don't use the date as evidence of when a word was learned.

Provider keys live in Cloudflare Secrets Store. Read **Provider keys** in `README.md` before asking where a key is or adding one. Never read, print or copy a value.
