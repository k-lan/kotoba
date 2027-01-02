# Japanese review

A single-owner Japanese review app. A Cloudflare Worker serves the passkey-protected UI and schedules reviews with FSRS. D1 holds the collection and review history. R2 stores private recordings and images.

## Navigation

- **今日** shows the cards left today, the past week and recent cards. Open a recent card to see its sentence, image and audio. Active sessions keep dictionary and vocabulary lookups in dialogs so the current card stays in place.
- **おすすめの動画** on 今日 lists videos near your level. See [Suggested videos](#suggested-videos).
- The Mac app adds quick links to **今日**: **YouTube**, **動画ファイル** for an MKV and **手入力でカードを作る**. Leaving a video for reviews or 単語帳 pauses it, and **続きを見る** returns to the same moment. New video cards store the clip time and source type. MKV names and file paths stay on the device.
- **単語帳** holds the vocabulary list, with the dictionary one tap away. The large **語彙** and **言えなかった表現** counts above the list switch between your words and missed expressions. The search field in the header filters it from any page. **単語帳のみ** limits results to your own words, and a button below them names dictionary words it left out. It starts on when you search from 単語帳 and off when you search from another page. The list shows 50 words a page. **未習得**, **学習中** and **習得済み** filter by estimated knowledge. **習熟度** filters by review performance. **言えなかった表現** saves an English prompt, context and notes independently of the review queue. Request Japanese suggestions when you want them.
- **メニュー** holds statistics, including [study time](#study-time), the audio-first setting, the appearance (system, light or dark) and sign-out.

## Development

```sh
./run dev
./run check
./run control --help
```

`./run` runs any pnpm command with Node 24 and the pinned pnpm, and downloads either one if it's missing. [AGENTS.md](AGENTS.md) lists the commands. Claude Code sessions also get both on their PATH from `.claude/settings.json`.

### Testing the apps

`./run control` opens the app or website with sample data and drives it one command at a time: read the screen, click, press keys, load a video, take a screenshot. Agents follow [the verification skill](.claude/skills/verify-kotoba/SKILL.md), which maps each feature to the commands that prove it.

`tools/dev/electron.cjs` starts the real main process and redirects fluffest.com to an in-memory Worker and YouTube to a stand-in page, so it needs no sign-in or network and can't reach the real library. Passkey sign-in, real YouTube and the installed app aren't covered. Testing the Mac app needs a Mac, FFmpeg and ffprobe. The website can be driven on Linux too, including cloud sessions.

Use `useEffect` only to synchronize with external systems such as playback, browser events and timers. Register each named effect in `externalEffects` in `tools/checker.mjs`. Wrap view changes in `smoothly` from `src/ui.tsx` and loading states in `Crossfade`, so nothing jumps. Native view transitions swallow taps while they run, so flipping and grading use `fadeCopies` instead. Derive values during render, handle user actions in event handlers and use React Query for data fetching.

`./run dev` uses the shared preview data when it has access and an in-memory sample deck otherwise. It prints which one. See [Which sign-in applies](#which-sign-in-applies). Integration tests always run the Worker in-process with synthetic data in memory. No `.env`, production credentials or deck files are required.

The React entry point composes features through their public index files. TanStack Router handles navigation. TanStack Query caches study data in memory and serializes grading and undo requests. Run `pnpm check` to check feature boundaries, strict TypeScript, Node tests and the production bundle. GitHub Actions also runs the Python sentence analysis tests in parallel.

## 言いたかったけど、言えなかったリスト

Open **単語帳 → 言えなかった表現**. Enter what you wanted to say in English, optionally adding who you were talking to and any Japanese you already have. **保存のみ** saves the note privately. **提案を見る** saves first, then asks Claude for a casual phrasing (タメ口), a polite one (丁寧語) and another suited to your situation (別の言い方). Each comes with an English usage note. The entry also includes reusable words and patterns. You can request suggestions on a saved note later, including after a failed request. Only the selected entry’s English, context and Japanese notes go to Anthropic.

Open an entry for its own page with the suggestions and terms. Tap a word in a Japanese sentence for its reading and dictionary entry. Bookmark a term you couldn't recall. **練習候補** ranks terms by the number of entries you marked, then by the number of distinct entries containing the term. Selecting a term shows its source notes. The directory matches spelling and reading, normalizes kana and excludes known or ignored terms from practice unless you mark them. **単語帳** also searches these terms, readings and English glosses. No imported vocabulary status or review schedule changes.

### Translation setup

- Apply `migrations/0011_expressions.sql` to the existing D1 database before deploying. The Claude key comes from Secrets Store. See [Provider keys](#provider-keys).
- `./run dev` runs without a key. Saving, browsing and importing work, and the tests simulate the provider.
- The Vercel AI SDK calls Anthropic directly. The model defaults to `claude-opus-5-5`. Add an `ANTHROPIC_MODEL` text binding in `cloudflare.config.ts` to change it. To switch providers, change `translationModel` in `worker/translate.ts` to return another SDK language model and update its secret and the in-app disclosure.

## Mac desktop app

Open **~/Applications/復習.app**. A packaged launch requests a compatible interface from the authenticated fluffest.com deployment. About 復習 shows the interface build and whether it came from fluffest.com or the bundled fallback. The session keeps that interface until relaunch. The fallback also handles initial passkey sign-in, network failure, and dictionary version mismatches. The hosted library still requires a connection.

Run `./run app` for local development with sample data, or `./run desktop` to use the live library. For changes to Electron, its bridge, the YouTube overlay or packaged dictionary, quit the app and run `pnpm desktop:build` on macOS. It packages and ad-hoc signs the native shell for the current CPU, verifies it, installs it in ~/Applications and sends the previous copy to Trash. This personal build has no Developer ID or notarization.

### Updating from inside the app

The installed app checks `main` on GitHub when it opens, when you return to it and every 15 minutes. **アップデート** appears in the top bar when a file inside the Mac app has changed. Website-only changes don't show it, because they arrive the next time the app opens. Choose it to build the new version in the background while you keep working. When the build is ready, **再起動して更新** closes the app, installs the new version, sends the old one to Trash and opens it again. Nothing is installed until then. **再試行** means the build failed and the current app is unchanged. Details are in `update.log` in the app's data folder.

The app builds from its own copy of the repository in `~/Library/Application Support/Kotoba/source`, using this Mac's Git sign-in. It never touches your checkout. An app built from uncommitted or unmerged work never offers an update, since updating would remove that work from it. Run `./run desktop:build` from an up-to-date `main` to turn updates on again.

### Building by hand

The icon is こ, drawn in three files because each place crops it differently: `tools/desktop/icon.svg` for the Mac app, `tools/icons/favicon.svg` for browser tabs and `tools/icons/phone.svg` for the phone home screen. The build turns the last two into `/favicon.ico` and `/apple-touch-icon.png`, which load without signing in. Don't link them from `src/index.html`: installed Mac apps reject a hosted interface that links anything except its scripts and styles.

Use `pnpm clean` for a fresh build. It removes generated web, desktop and Worker outputs, the local dictionary cache under `.build/`, and generated Cloudflare output and types. This leaves dependencies, local extensions, private data and the installed app in place. Run `pnpm check` again before a prebuilt deployment.

`./run desktop` and the packaged app use the live library at `https://fluffest.com`. Desktop study, vocabulary, mining, reviews, and undo use the same authenticated Worker as mobile. Cards and review data live in D1, and selected clips and images live in R2. An internet connection is required. Electron stores no local copy of the library.

Choose **ブラウザでログイン**, then **復習アプリにログイン** in the system browser and confirm your existing passkey. Electron requests a challenge from `/auth` and opens `/desktop`. The browser returns the signed response to a temporary loopback listener on this Mac. The listener closes after one response or three minutes. Only the dedicated study session receives the desktop cookie. Use **メニュー → ログアウト** to end that session. Your browser and YouTube sign-ins are separate.

- **⌘1** and **⌘2** open 今日 and 単語帳. The app reads selected MKVs in place, prepares a temporary MP4, and streams it locally. Install FFmpeg and ffprobe for video files.
- Choose **YouTube** on 今日. The tabs and word search stay on top. Opening 今日 or 単語帳 pauses the video, and **YouTube** returns to it. The app keeps the last video's ID, title and time in `watching.json` in its support folder on this Mac, so **続きを見る** works after quitting too. A video within ten seconds of its end is forgotten. An MKV stays open until you close it in **続きを見る**, open another or quit. Find videos with YouTube's own search or the signed-in account's history. Japanese captions appear automatically when available. Click the subtitle icon in the player or **字幕とカード** in the top bar for mining controls. YouTube uses a separate persistent browser profile. The sign-in and consent pages have no mining access. If Google blocks embedded sign-in, **ブラウザで開く** opens YouTube in your default browser. Its session stays separate. Protected content is unsupported. Install yt-dlp for timed Japanese captions, or use visible captions or a subtitle file.
- The app checks Homebrew and `~/.local/bin` for media tools. It runs no local AI. The same React features, scheduling logic and media capture code serve both desktop and web. The desktop shell serves bundled assets and local video on a private protocol. It forwards only approved study requests. YouTube runs in a separate sandboxed view.

## iPhone app

`ios/` holds a native SwiftUI app for reviews. It keeps the next seven days of due cards with their audio and pictures on the phone, so reviews work without a connection. New cards for the day arrive when it connects. Statistics, card editing, word pop-ups, the dictionary and mining stay on the website and the Mac app.

### What is shared

| Part | Where it lives | How the phone gets it |
| --- | --- | --- |
| Scheduling, card order, study day, card text, replay counts | `src/features/*/shared.ts` | `src/phone/core.ts` bundles them, and the app runs the bundle in JavaScriptCore |
| Offline queue, undo and sync | `src/phone/core.ts` | The same bundle |
| Data types | `src/phone/core.ts` and `src/contracts.ts` | `tools/phone/core.mjs` writes the Swift types and one typed method per exported function |
| Colors | `src/style.css` | Written to Swift |
| Screens, audio and files | `ios/Kotoba` | Written in Swift |

`./run phone generate` writes the bundle, types and colors to `ios/Kotoba/Generated`, which Git ignores. A change that breaks the phone therefore fails its build.

`ios/parity.json` gives every part in the feature map a place: `phone`, `web` or `desktop`. It also stores a fingerprint of each web screen that Swift copies. `./run check` fails when a part has no place or a copied screen changed. Update the Swift file or decide the phone doesn't need the change, then run `./run phone synced`.

### Offline reviews

The phone saves each action on disk with its own ID and the time it happened, and `/api/phone` applies them in order. The ID makes a retry harmless. A grade is skipped when the website reviewed the same card later, and the app says how many were skipped. The server works out every schedule again from the grade and its time. A sync extends the phone's sign-in by another week.

Sign-in opens `/phone` in the system's sign-in sheet for the passkey and returns through the `fluffest` link scheme. The session is kept in the Keychain.

### Testing and TestFlight

The `phone` workflow builds the app on a GitHub Mac and reviews the sample library in the simulator: offline, across a restart, then syncing. Its screenshots are attached to the run. On a Mac, start `./run dev --mode sample`, then run the tests in Xcode.

On `main` the workflow also uploads to TestFlight once these exist in the repository's Actions settings:

- Variables `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_ISSUER_ID`
- Secret `APPLE_API_KEY`: the contents of an App Store Connect team key (`.p8`) with the Admin role, which lets Apple manage the signing certificate

The archive is unsigned and Apple signs it during the upload. Signing the archive too would need a registered iPhone and create a new development certificate on every run. An unsigned archive carries no entitlements, so adding a capability such as push notifications means changing this step.

The app record in App Store Connect uses the bundle ID `com.fluffest.kotoba`. A build expires after 90 days, so the workflow also runs on the first of each month. GitHub turns that schedule off after 60 days without activity in the repository. Turn it back on from the workflow's page under Actions.

## Word marks, duplicates and undo

The miner groups conjugated forms such as 致します, 食べちゃった and 知らねえ under 致す, 食べる and 知る for lookups, marks and card targets. The original subtitle remains intact. Hover over a subtitle word or open its lookup in the MKV or YouTube player. Use **1** for Unknown, **2** for Learning, **3** for Known, or **4** for Ignore. The same actions appear in the lookup. Select a phrase first to mark the whole phrase. Press a different number to correct a mark. Marks affect the vocabulary estimate and subtitle colouring without creating a card, grading a review or awarding listening credit. Later reviews can change the estimate. Ignore hides the term and leaves a reversible exclusion. Apply `migrations/0013_word_marks.sql` before deploying.

Quick save checks a selected word against active card targets when the dictionary can identify it unambiguously. If a card already covers the word, including an alternate spelling, use **E** to intentionally save another context. Vocabulary and listening totals count unambiguous variants of one JMdict entry with the same reading once. Search retains each original spelling and its review history.

When no word is selected, **Q** uses the unknown word in the line or marked lines, even with **未習得に色** off. If there are several, it asks which one. Press its number, **0** to save without a word or **Escape** to cancel. A line with no unknown words saves without one. Selecting the entire line counts as selecting no word, unless the line has no unknown words. **E** never picks a word for you.

Quick save also puts the word's reading and first English meaning on the card, in the same layout as generated cards. The first meaning may not fit the sentence. Correct it with the pencil during review. The meaning stays blank when the card has no word or the dictionary has no entry. Cards saved from the editor keep exactly what you typed.

Saving a card moves its word to **学習中** and lists it in 単語帳 straight away, before the first review. Words already **習得済み** or ignored keep their state. Undoing the save restores the earlier state. A save also lists the words of older unreviewed cards that are missing.

After saving a card, click **取り消す** in the ten-second notification. In the same mining screen or YouTube video, **⌘Z** or **Ctrl+Z** also undoes recent saves, newest first, for up to five minutes per card. The shortcut leaves text editing alone. Duplicates add no undo entry. Undo removes the new card, its schedule, context and captured media. Editing or reviewing a card protects it from removal. Review undo remains separate.

## Dictionary

Choose **単語帳 → 辞書**, or tap the book icon during review. The book in a word popup opens a search for its dictionary form. Search by Japanese spelling or reading, romaji, or English. Exact hits and recognized inflections appear together with Japanese prefix matches. English search returns up to 20 indexed suggestions. Select **頻出語のみ** to filter. **単語一覧** opens the common list, with a selector to browse the full dictionary by initial reading.

Tap a result for its senses, other spellings, readings, related words and example sentences where available. Open **英訳** under an example to reveal the translation. Your own matching examples and grades are separate. Conjugations, shortened forms and example furigana are generated and can be inaccurate, especially for irregular verbs. Words sharing kanji may have different meanings.

Paste a Japanese sentence or several words into **辞書** or **単語帳** (with **単語帳のみ** off). For example, **統計を見る** gives **統計**, **を** and **見る** in order. The list keeps a matching expression and shows each distinct word once. Inflected forms link to the dictionary entry. Word boundaries and readings are estimates. In **単語帳**, matching study records remain accessible beside the results. Looking up a sentence records the query and individual word activity without adding words to your collection.

### Offline dictionary

Open **辞書** online once in the browser or installed web app you want to use. Search results update as you type. The first visit downloads about 48 MiB in the background. Wait for **オフラインで利用可能** before disconnecting. Opening the site without a connection then offers a dictionary-only screen with readings, definitions, conjugations, related words and JMdict examples. Reviews, personal examples and shared history still require a connection.

The production service worker caches only the static interface and dictionary files. It checks for missing files when you reopen the dictionary online and reuses unchanged packs. If the browser evicts site data, reopen **辞書** online to download it again. The unpacked files use about 150 MiB before browser overhead. The Mac app already bundles these files.

### Failed downloads

Some browsers remember a failed `import()` until the page reloads, so one dropped connection could leave every lookup failing for the rest of a session. The build therefore fetches the files behind each lazy import first, with one retry, and imports them only once they arrive (`tools/imports.mjs`). The next lookup tries again. Files with a hash in their name stay in the browser cache, so this doesn't download them twice.

### Translation

Type a phrase or sentence into the **単語帳** search. Japanese script selects English output. English input produces Japanese. After a 400 ms pause outside IME composition, the authenticated Worker sends just the input to Qwen3.8-27B via Workers AI. The app saves no translation history. Recent results stay in memory for one minute after leaving a query. Local development requires a test binding. The separate missed-expressions generator uses Anthropic when its optional secret is configured.

### History and vocabulary evidence

**検索履歴** repeats past queries, even those with no results. **最近見た単語** and **回数順** show recent and frequent words, including words outside the collection. Counts separate dictionary entry opens from quick lookups during study or mining. Only activity inside Kotoba is recorded.

The authenticated `/api/dictionary` endpoint summarizes `observations` in the same library as study. The website and updated Mac app share dictionary history in D1. The web interface queues dictionary activity in IndexedDB, including quick lookups from review. It syncs in batches while connected and retries when the app launches, reconnects or returns to the foreground. Unsynced activity stays on the device until acknowledged. Clearing site data before sync loses those records. Only the synthetic browser development library resets on restart. No schema change is needed. Spelling and reading identify a word across features. Each observation has its own ID for retries, a session and a timestamp. Dictionary events also include the originating screen and the review card when available.

| Event | What it records |
| --- | --- |
| `dictionarySearch` | The query on submission, opening a result or after 500 ms of settled input, excluding ongoing IME composition |
| `dictionaryView` | A result row at least half visible, once per displayed list position. Includes source, rank, spelling, reading, JMdict ID and common flag |
| `dictionaryOpen` | Explicit selection with the query, source, result position, inflection path and parent entry ID where applicable |
| `dictionaryTime` | Milliseconds with the entry visible, flushed on hide or exit. This can include idle time |
| `dictionaryExample` | Translation reveal with the Tatoeba sentence number |
| `lookup` | Quick lookups |

These are best-effort activity records. They never assign grades, mark a word known, add a card or change scheduling. A displayed result alone stays out of the recent and frequent word lists.

### Study time

**メニュー → 統計** shows today's study time, the last seven days and the split between 視聴, 復習, 採集 and 辞書. Days start at 04:00 Japan time.

| Activity | What counts |
| --- | --- |
| 視聴 | Clock time while a video plays in the Mac app, at any speed. A YouTube video counts when it has Japanese captions or kana in its title. Ads, buffering, Shorts and pages outside the video don't count. Every MKV counts |
| 採集 | Time with a word meaning, the card editor or a word choice open, or while a card is being saved. It stops after a minute without input |
| 復習 | The active time saved with each grade, up to 60 seconds a card |
| 辞書 | `dictionaryTime`, up to five minutes for each uninterrupted view |

The Mac app saves 視聴 and 採集 about once a minute as `time` rows in `observations`, with `activity`, `durationMs` and the video ID or `mine` as `source`. No migration is needed. Time before this was added can't be recovered. Quitting can lose up to the last minute. Speaking and anything outside Kotoba aren't recorded. A video left playing keeps counting. The meter is `src/features/mining/time.ts`.

### Dictionary data and updates

Words and example links come from [JMdict and JMdict_e_examp](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project), property of the Electronic Dictionary Research and Development Group, under the [EDRDG licence](https://www.edrdg.org/edrdg/licence.html) and [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The adapted prefix index is distributed under that licence. **Common** uses JMdict priority tags `news1`, `ichi1`, `spec1`, `spec2` or `gai1`. This is a priority classification, independent of a top-20,000 frequency cutoff. [Tatoeba](https://tatoeba.org/) examples carry individual credits under [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/).

The pinned [@johnmorrisdotca/jisho](https://www.npmjs.com/package/@johnmorrisdotca/jisho) package supplies the unfiltered Japanese–English data and the deinflection engine. Check monthly for updates with `pnpm outdated @johnmorrisdotca/jisho`, update with `pnpm add --save-exact @johnmorrisdotca/jisho@latest`, then run `pnpm check`. The build reads the package's two reading manifests, verifies the row count and groups headwords by initial character. The application loads the needed files locally or through the authenticated Worker assets binding. No search text goes to a dictionary provider. Package notices ship in `/assets/heads/credits.txt`.

## Review

Home (`/`) and review (`/review`) share an in-memory vocabulary index and review queue. Start a session from **今日**. Use the back arrow or Escape to leave without grading. Tap anywhere on the front to reveal, except on controls. On the answer, tap open space on the left half for Again or the right half for Good. There are no grade buttons. Older Hard and Easy grades stay in the history. Scrolling, selecting text and tapping a word leave the grade unchanged. Select a word for its reading and available pitch or audio. The pencil edits card text. Click outside to save or press Escape to cancel.

Audio plays first when available. Use **メニュー → 音声付きカード** to toggle between **音声から** and **単語から** on this device. Word prompts show the target or, if empty, the sentence. Both modes use the same card schedule. The answer shows the scene and plays the sentence. Card text uses a local Mincho font where available.

A small red × or green check confirms Again or Good. The listening prompt animates with playback unless reduced motion is enabled. Drag the thin slider and release to replay from that position. Seeking before revealing the answer counts as assisted listening.

The client buffers up to 24 cards and fetches upcoming audio. On entering review it also preloads every due image in the background, with two workers for the longer queue. This can use mobile data. Flipping and advancing through buffered cards work while media and grades are in flight. The client writes in order. A failed write restores the card, cancels dependent writes and requests the current schedule. Keep the app open until the grades have synced. A connection is still required to save and refill the queue.

| Key | Action |
| --- | --- |
| Space | Reveal or grade Good |
| 1 | Grade Again |
| 2 or 3 | Grade Good |
| R | Replay the recording |
| ⌘Z or Ctrl+Z | Undo the last rating |

## Sentence mining

### YouTube in the Mac app

Choose **YouTube** on 今日 and open a video. Use **字幕とカード** in the top bar or the subtitle icon in the player to open the menu. The app uses yt-dlp for timed Japanese captions when available. It can also follow visible YouTube captions with approximate timing. **ファイルを追加** in the **字幕** panel loads your own SRT, VTT, ASS or SSA file.

When saving, the player replays the selected interval in real time and restores your position and speed. The card includes a JPEG, WebM audio, sentence and target. With no text, the last five seconds open in the editor. Only capture content you have permission to use.

| While mining on YouTube | Action |
| --- | --- |
| Click a word | Pause and show its reading and English meaning |
| Q | Save one sentence card for the selected word. With none selected, use the line's coloured word, or choose when there are several |
| E | Preview and edit |
| A / ←, S / ↓, D / → | Previous, replay, next |
| W / ↑ | Toggle captions |
| L | Mark a line. Mark a second line to select every line between them (up to five), then Q or E makes one card from the group. Escape clears it |
| G | Open or close the timed transcript |
| Shift + G | Open or minimize the menu, including when hidden |
| C | Copy the current line |

The Japanese captions of every video you open are kept in the `captions` folder in the app's data folder, one JSON file per video, and are used again when YouTube can't be reached.

The player records only selected clips and skips ads and protected video. Navigation to unseen lines requires a timed transcript. Use **−** to minimize the menu to an icon that fades with the YouTube controls. **×** hides the menu and icon. Subtitles and mining shortcuts keep working in either state. **W** toggles subtitle visibility independently.

#### Generate Japanese subtitles on demand

In the **字幕** panel, choose **AI字幕** on a normal YouTube watch page, even when captions already exist. The app checks its local cache first. For a new transcription, the gray amount beside it estimates the whole charge: $0.10 an hour for speech and $0.45 for the subtitle lines. Choosing it uploads the audio at once, without asking. A saved transcript shows **保存済み** and costs nothing to reopen. A transcript that can't be read is kept in the `subtitles` folder and tried again without another upload. Failures and subtitle writing times are listed in `subtitles.log` in the app's data folder. **中止** stops pending work. An upload already sent may still be billed. Choose **YouTube** to return to the original track, or **再生成** for a fresh paid transcription, also without asking. Use only videos you have permission to save and send for transcription. Sign-in-only videos, protected or live streams and videos longer than 119 minutes are unsupported.

The Azure key comes from Secrets Store. See [Provider keys](#provider-keys). The `AZURE_SPEECH_REGION` text binding in `cloudflare.config.ts` must match the [Azure Speech resource](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/mai-transcribe) and currently uses `westus2`. Both Macs use their existing authenticated Kotoba sessions. They never receive the provider key. Deploy the updated Worker and rebuild the desktop shell on each Mac. Install yt-dlp, FFmpeg and ffprobe on both.

The app prefers Japanese audio and falls back to other available audio without browser cookies. It sends compressed audio through the authenticated Worker to Microsoft. The Worker streams the audio without saving it to D1 or R2. The Worker then sends the transcript to Claude Sonnet 5.6, up to twenty sections at a time, with speakers, silences and a little surrounding context. Claude writes the subtitle lines, for up to about $0.45 per hour of video. Claude can correct a wrong speaker label. The app checks that every word is still there and unchanged, drops any line nobody said, then takes the text and times from the original transcript. A section that fails the check is asked again in halves, and a small piece that still fails uses local rules. Subtitles can overlap in time when people talk over each other.

Reopening a saved transcript on the same Mac uses local processing only, even if AI grouping failed or was interrupted. In that case, **区切りを再試行** sends just the saved transcript to Claude, which may incur a charge. It never retranscribes audio. Review names, overlapping speech and clip boundaries before saving.

Timed words and subtitle lines stay on each Mac under `~/Library/Application Support/Kotoba/subtitles/`. Removing the video's JSON file clears its cached track. A second Mac will transcribe the same video separately. The app removes temporary audio after conversion. Saved cards continue to use the shared library.

### Local files and manual cards

Open **今日** in the desktop app. Drop an MKV on the links or recent cards with an optional subtitle file, or write a card with optional MP3 and image attachments. Local video files require FFmpeg and ffprobe.

- **Japanese transcript retrieval** needs a current [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation) with its default dependencies on your PATH. Install with `pipx install 'yt-dlp[default]'` and update with `pipx upgrade yt-dlp`. Restart the app after installation.
- The app prefers Japanese audio, then the default track. On YouTube it uses Japanese creator captions when available, then Japanese automatic captions. Check generated text and timing before saving. When captions are unavailable, add your own or use the five-second shortcut.
- The **字幕** panel holds the subtitle track, audio track, timing offset and **互換モード**. Japanese dialogue is preferred over dubs and commentary. **ファイルを追加** loads SRT, VTT, ASS or SSA, including Shift JIS. Positive offsets delay the text. Image-based tracks need a text subtitle file. Try **互換モード** if the app cannot play the source codecs. Conversion to H.264/AAC can take several minutes.
- **G** opens the transcript, where you can search and click a line to jump. Use **←** or **→** to move by line, **R** to replay and **Q** to save the selected word. With none selected, it uses the coloured word in the line. **E** opens the editor, **W** shows or hides subtitles, **L** marks lines for a grouped card and **F** toggles fullscreen. Without subtitles, pause and mine the last five seconds.
- **未習得に色** colours likely unknown words in captions and the transcript. Click a transcript word to pause and see a dictionary entry. Drag across words to target a phrase. Escape clears the target. The vocabulary feature splits lines with the bundled JMdict reader, resolves conjugated and casual forms to their dictionary form, and matches those terms, readings and compounds against the cached list. Unknown words are green when JMdict marks any entry with that spelling or reading **Common**, and oak when none is, including words missing from the dictionary, so rarer words are easy to skip. A word that is clear from parts you already know, such as 何もない or 魔法学校, isn't coloured unless you marked it 未習得. Idioms (手を出す), compound verbs, names and loanwords still are. A pop-up looks in the short everyday dictionary first and then in all of JMdict, so every phrase the splitter finds in JMdict has a meaning. The line on screen is split first and the rest of the track follows in batches. Until a line is ready it shows rough, uncoloured boundaries. Known and ignored matches, explicit exclusions, common hesitation sounds and recognized bracketed sound cues stay unmarked. Reload an open video after changing exclusions on another device. Inflections, names and ambiguous readings can be misclassified.
- Preview the actual audio and frame, adjust the clip (up to 60 seconds), or join the next line. Select sentence text to fill the target. Save with **⌘/Ctrl + Enter**. The authenticated API stores the note, media ranges and fresh FSRS schedule in D1 and the attachments in R2. Keep the full form under 8 MiB.

Full videos stay on this computer. Subtitle lines containing ambiguous words go to Google as described below. Saving sends the card fields and selected attachments to the app. For YouTube, the card context also records the video ID and final clip and frame times in milliseconds. Share parameters and filenames are omitted.

### Source boundaries

The mining model uses seconds for cues, clip bounds and frame times. A source supplies a duration and a cancellable capture function. The desktop app prepares MKVs for playback and capture. YouTube link parsing lives in the mining feature. Caption retrieval and conversion live in `tools/mining/youtube.mjs`. The desktop YouTube player in `src/youtube` uses the same editor, vocabulary annotator and card creation API. Its preload communicates with the main process through Electron IPC. The app entry point connects Vocabulary, Mining and Study. The Worker stores a card's media in one pack using the existing range reader. The initial card context uses the existing trigger from migration 0007.

### Ambiguous words

Captions appear at once with the local splitter. When a track is Japanese, `src/features/vocabulary/doubts.ts` then lists the words with several dictionary entries (いった as 行く or 言う) and the cuts `Intl.Segmenter` disagrees with. The authenticated Worker sends each of these with up to one neighbouring line on either side to Gemini Decision 2, which picks an entry, a cut or neither. Answers below 0.8 confidence leave the local result in place, as does any failure. YouTube captions, AI subtitles and MKV or external files all take this path. Captions read from the YouTube player itself, used only when no timed track is available, keep the local result.

The Mac app stores answers in `word-senses.json` in its data folder, keyed by a hash of the question, so replaying a video sends nothing. The key comes from Secrets Store. See [Provider keys](#provider-keys). Use a key from a paid project: Google may use free tier requests to improve its products, and the free tier allows only 50,000 tokens a minute. Without a key the local splitter works alone.

## Deleting cards

**メニュー → カードを削除** on an answer asks first, then hides that card. The same dialog can also mark its word 未習得. It works on every card, and the undo button brings it back at once. **メニュー → 削除したカード** lists deleted cards, newest first, and **元に戻す** restores one with its progress.

Nothing is erased. The card's row in `schedules` is suspended and a `cardDeleted` row in `observations` records the card, its word and the word's earlier mark. Restoring reverses both, and puts the earlier mark back unless the word was marked again since. While a card is deleted, no generated card is made or shown for its word. Mining the word again still works.

## Generated cards

Kotoba can write listening cards for common words that aren't in the deck yet. This is off until **メニュー → 自動作成カード → 復習に加える** is turned on.

- **Words** come from Kotoba's own list, stored privately as `lists/words.json` in the media bucket. `node tools/words.mjs <folder>` builds it from the NINJAL everyday conversation list (CEJC) and [Jiten](https://jiten.moe)'s YouTube, drama, anime and non-fiction lists. Conversation counts most and non-fiction least, so written words come later instead of being dropped. CEJC may not be republished, so never commit the list or its sources. Without it, the build's `assets/frequency.json` is used. `tools/skipped-words.txt` lists names, places and fragments to leave out. Known, ignored and mined words are skipped when a card is made. So are words that only add a common ending or prefix to one of them, such as 絶対に and お花.
- **Order:** words go by how common they are in speech, including words you asked for. A word moves back for each kanji reading you don't know yet, and forward when those readings open up other words on the list. Claude picks out waiting words that are easy to mix up, such as およそ and ざっと, and those start at least seven days apart. The order, the pairs and the written cards are saved in one row of `observations`, `generatedOrder`. Every hourly run rebuilds it.
- **Written words** are ones found much more often in non-fiction than in speech. Their sentence reads like a notice, letter or news story, and the front shows it as text under 書き言葉 instead of playing it.
- **Cards** are ordinary rows with IDs starting `gen-`. Claude names the one or two situations where the word comes up most, writes a sentence someone would really say or write in the most common one, and picks a speaker and a mood. The prompt gives no sample sentences or moods, so the word decides the tone and cards don't sound alike. Test a prompt change on real sentences, old prompt against new, before merging it. The meaning comes from the dictionary, and a Gemini voice acts it out. The card shows the target's reading and meaning, with no translation of the sentence, because the target is the only unknown word. `worker/sentence.ts` rejects a sentence if any word other than the target isn't known. After five rejected attempts the word waits a day. After three such days it is dropped.
- **Reuse:** each prompt also lists up to 100 words from cards already studied that count as known. Claude may build the sentence around one when people would naturally say both. The least reused words come first, then the ones remembered least well. The words used are saved as `reused` in the card's context.
- **Rewriting:** `edition` in `worker/generated.ts` is the version of the prompt. Raise it to have the hourly run rewrite cards nobody has reviewed yet, in the order they will be studied. Each gets a new sentence and recording and keeps its place. The old sentence stays in `contexts`. Rewrites and new cards share the run's ten places, and the one that will be studied sooner goes first. Rewriting stops at 90 recordings a day. A run that rewrites cards logs `Rewritten cards: 10`.
- **Timer:** while the switch is on, the production Worker checks every hour and keeps 50 cards ready, making at most 10 per run because Gemini allows 10 speech requests a minute and 100 a day. **5枚作成** makes cards at any time, including while the switch is off.
- **Logs:** each hourly run writes one line, such as `Hourly cards: 13 made, 2 failed, 26 of 50 waiting` or `Hourly cards: switched off`. Each skipped word gets its own line with the reason. Open **kotoba → Observability** in the Cloudflare dashboard and search for `Hourly cards`. Cloudflare keeps logs for up to 7 days. Per-request logs stay off.
- **Daily limit:** as many new cards as fit in 45 minutes of cards a day, at most 30, counted from 4 a.m. in Japan. The time for the day's reviews comes first: the cards due before the next 4 a.m., times your average seconds per card over the last 14 days. New cards fill what is left, at the average time a new card takes on its first day. The number is set once, the first time the queue loads after 4 a.m., and saved as `generatedLimit` in `observations`. Later reviews and newly written cards don't raise it that day. If fewer cards were ready, the smaller number stands. A card marked known, rejected or deleted before its first review is replaced by one other card. Mined cards count first and are never held back. Cards come back when the estimated chance of remembering them falls to 85%, set by `request_retention` in `worker/study.ts`.
- **知っている** marks the word known. **却下** removes the card. Both show only the first time you see the card, until you grade it. Undoing that grade brings them back, and both can be undone themselves. A rejected word gets one different sentence, then is dropped. To drop the word at once, or to remove a card you've already graded, delete the card instead.

Turning the switch off hides every generated card and stops the timer's work. Turning it back on restores the cards with their progress. Review history and words marked known stay as they are. The switch, rejections and failures are rows in `observations`.

`migrations/0014_generated_translation.sql` removes the sentence translation from cards made before this change. Apply it to the live database after deploying, so no card made in between keeps one. It leaves edited meanings alone and can be run again safely.

## Provider keys

Every provider key lives in one place: **Cloudflare dashboard → Secrets Store**, in the account that owns the **kotoba** Worker. Secrets Store never shows a value again after saving. Keep the originals with each provider or in a password manager. Never put a value in the repository, a chat, a command or a log.

| Secret name | Worker binding | Used for |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | `ANTHROPIC_KEY` | Missed expressions, generated cards, sample sentences and subtitle lines |
| `AZURE_SPEECH_KEY` | `AZURE_KEY` | Generated subtitles |
| `GEMINI_API_KEY` | `GEMINI_KEY` | Ambiguous subtitle words, generated card voices and sample audio |
| `KOTOBA_PREVIEW_KEY` | `PREVIEW_KEY` | Signing in to Previews. Never bound in production |

`cloudflare.config.ts` holds the store ID and the bindings. Neither is secret. `AZURE_SPEECH_REGION` is a plain text binding there. Worker code reads keys only through `readKey` in `worker/keys.ts`.

### How each environment gets a key

- **Production** reads Secrets Store through its bindings.
- **Local tools** never receive a key. `pnpm samples` starts a helper on `127.0.0.1:8788` that calls the `Samples` export of the deployed Worker through a remote binding. The binding needs a Cloudflare sign-in for this account. `Samples` has no public route. It accepts up to 120 characters to speak, or one word to write a sentence for. `speaker` (`woman` or `man`) and `delivery` (a short direction in English) are optional. Each clip uses a random voice for that speaker.
- **`./run dev`, tests and GitHub Actions** use no provider keys. `./run dev` may use the preview key, described in [Previews](#previews). Tests use the value `synthetic`.
- **Previews** bind the same three secrets from the same store. See [Previews](#previews).
- **Mac app** calls the production Worker with its Kotoba session.

### Previews

A Preview runs a branch of the app on its own `workers.dev` address. All Previews, and `./run dev` where it has access, use one shared preview database (`kotoba-preview`) and bucket (`kotoba-preview-media`). The live library is never bound to either. The address and IDs live in `previews.ts`. None of them is secret.

- **Sign-in:** a single preview key, separate from the passkey. People type it once per Preview address and stay signed in for seven days. Cloud agents send it in a header. The Worker answers 403 when the key is missing or shorter than 32 characters. `https://fluffest.com` never accepts it, even if the secret were bound there by mistake.
- **Bindings:** `cloudflare.config.ts` returns separate bindings when `isPreview` is true. A Preview gets the three provider keys, `AZURE_SPEECH_REGION`, `AI` and the web assets, plus the preview database and bucket and the preview key. It has no hourly timer. `pnpm check` builds the Preview configuration and fails if a binding is added or the live database or bucket is used.
- **Addresses:** `previewUrls: true` also gives each production version its own address. The production Worker answers only `https://fluffest.com`, so those return 404.
- **Shared data:** every branch and computer sees the same cards. Use synthetic data only. A migration applied for one branch affects all of them.
- Code in a Preview can use the real keys and spends the same allowances. If preview builds are on, every pushed branch is uploaded, and its code could reveal those keys, so give push access only to people and agents you trust.
- A service binding always calls the deployed Worker, so `pnpm samples` reaches production and never a Preview.
- Don't add keys to **Previews Base** in the dashboard. The bindings come from the configuration file.

#### Which sign-in applies

Nobody chooses. Production always uses the passkey, and no local command connects to the live library except the Mac app and `pnpm samples`. `./run dev` runs the code in your checkout, picks its data and prints the choice:

| Where it runs | Data |
| --- | --- |
| A computer signed in with `./run exec cf auth login` | Shared preview data, directly |
| A cloud agent whose service holds the preview key | Shared preview data, through the Preview at `address` in `previews.ts` |
| Anywhere else, or if the preview can't be reached | The in-memory sample deck |

Run `./run dev --mode sample` to force the sample deck. Tests always use it. With shared data, only requests from the same computer are accepted, and translation, speech and suggestions stay unavailable because local code has no provider keys.

#### Cloud agents

Save the preview key once in the service's secret settings, as a secret its proxy adds to requests where offered. Limit it to `*.kaelan-trowbridge.workers.dev` and allow that host if the network is restricted. Anyone can publish on `*.workers.dev`, so never send the key to that whole range. Never give an agent a Cloudflare API token for this: a D1 token covers every database in the account, including the live one.

- **Claude:** open the project's cloud environment, select **Network secrets → Add secret** and keep **Bearer**. Nothing else is needed.
- **Services that use a placeholder or a plain variable:** name it `KOTOBA_PREVIEW_KEY`.
- **A hosted Preview:** send `Authorization: Bearer <key>`, or submit the key in the sign-in form.

The key allows reading, changing and deleting preview data, including with raw SQL through `/preview/data`, and using every feature of a hosted Preview that spends the provider allowances, including paid Gemini. It can't deploy, read the provider keys or reach the live library. All agents share it, so replacing it in Secrets Store signs everyone out, including browsers.

#### Preview database

`./run preview:database` applies pending migrations to the preview database and adds the sample deck if it has no cards. It stops unless the database is named `kotoba-preview`. Run it from your own computer after adding a migration. Never run `cf d1 migrations apply` on the live database: its migrations were applied by hand, so the command would run them all again.

#### The `dev` Preview

`address` in `previews.ts` points to a permanent Preview named `dev`, which gives cloud agents the preview data. A new cloud service only needs the key. Upload it again after changing `worker/preview.ts`, or if it was deleted:

```sh
./run check --web
./run exec cf previews deploy --mode release --preview-name dev
```

A Preview for every branch is optional. In **kotoba → Settings → Builds**, set up Worker Previews and enable preview builds. Keep the build command and set the preview command to `./node_modules/.bin/cf previews deploy --mode release`. Cloudflare says this switch can't be reversed.

### Prerequisites

- To add or edit a secret: the Super Administrator or Secrets Store Admin role. Give each secret the **Workers** scope.
- To deploy the bindings: the Super Administrator or Secrets Store Deployer role, or an API token with **Account Secrets Store Edit**. The token used by Workers Builds needs this too.
- For `pnpm samples`: Node 24, a deployed Worker that includes `Samples`, and `./node_modules/.bin/cf auth login`.

### Billing

Anthropic and Azure must never bill separately. The account settings enforce this, not the code. Check them before replacing a key:

- **Anthropic:** the key's organization uses promotional credits and has auto-reload off. Requests stop when the organization has no credits left.
- **Azure Speech:** the resource stays on **Free (F0)**. It is used only for generated subtitles.

Gemini uses a paid project, so subtitle checks and card voices are billed there. Speech from `gemini-3.8-flash-tts` costs about $0.81 per hour of audio until the end of 2026 and $1.62 after that. Fifteen cards a day is about 35 minutes a month.

### Add or replace a key

1. In **Secrets Store**, create or edit the secret under the exact name above.
2. For a new provider, add it to `StoredKeys` in `worker/keys.ts`, bind it under `shared` in `cloudflare.config.ts`, add it to `tools/previews.mjs` and add a row to the table.
3. Create the secret before deploying a binding that refers to it.

### Verify without showing values

- **Names and scopes:** open **Secrets Store** in the dashboard, or run `./node_modules/.bin/cf secrets-store secrets list --store-id <STORE_ID>`. It returns metadata only.
- **Bindings:** open **kotoba → Settings → Bindings** and look for the three binding names.
- **Preview bindings:** run `pnpm check`. It reads the built Preview configuration and makes no Cloudflare calls.
- **Failures:** the Worker logs `Secrets Store could not read <binding>` and the feature responds as if its key is unset.
- **Live check:** with `pnpm samples` running, this records one short clip with Gemini and saves it. An error is saved as JSON.

```sh
curl -H 'Content-Type: application/json' -d '{"text":"こんにちは。","speaker":"man","delivery":"cheerful shopkeeper"}' -o private/voice.wav http://127.0.0.1:8788/
```

## Hosting

Cloudflare Workers Builds watches `main`. It runs `node tools/check.mjs --web` and deploys with `./node_modules/.bin/cf deploy --prebuilt`. Rules, tests and all three TypeScript checks run concurrently with bundling and must all pass before deployment. Local `pnpm check` and GitHub Actions also stage the desktop app and verify a deployment dry run.

The production trigger uses the build image's default Node 24. Keep the Node 24 requirement in `package.json` and GitHub Actions. Documentation, tests, workflow files, the YouTube overlay and native-only Electron files are excluded from Workers Builds. Mixed pushes still deploy. Keep `tools/desktop/interface.mjs` and `src/features/desktop` in scope because the web bundle uses them.

Vite caches the generated dictionary JSON in `.build/dictionary/pages`. A matching lockfile, installed dictionary versions, generation scripts and checksum are required for a hit. Missing or damaged caches regenerate automatically. GitHub Actions restores this file on all checks and saves it only on successful pushes to `main`. Workers Builds sets `KOTOBA_DICTIONARY_CACHE` to a dedicated subdirectory of the cached pnpm store. The build log reports whether the dictionary was reused.

The Worker uses the `AI`, `DB`, `MEDIA` and `ASSETS` bindings in `cloudflare.config.ts`. Apply schema migrations in order on a fresh database. Existing databases retain their migration history. Apply all pending files in `migrations/` before publishing. Vocabulary marks require `0013_word_marks.sql`. Undo records pending media deletions in the same D1 transaction as the card removal. If R2 is unavailable, subsequent card saves and undo attempts retry the queued packs. A replacement card gets a new pack key.

For initial enrollment only, run `pnpm invite` in a private terminal with `CLOUDFLARE_ACCOUNT_ID`, `KOTOBA_D1_ID` and `CLOUDFLARE_API_TOKEN` set. The single-use link expires after 24 hours. Once enrolled, only the owner's passkey can sign in.

## Vocabulary and word history

Tap a word and choose 用例・履歴 for up to five other sentences and historical ratings by skill. The numerator counts Hard, Good and Easy. An example can contain a different sense of the same word.

### Vocabulary estimates

Open **単語帳** and tap a number to see its records. Counts use normalized spelling and reading. The estimates cover tracked targets and imported vocabulary only.

- **語彙** includes imported KNOWN entries with no Again or Hard in their last five grades, including entries with no grades. It also includes words classified as 安定 and words in 聞き取り. The owner marked the KNOWN entries by hand in Migaku, so treat them as known even without a card or grade. Migaku doesn't export when each word was marked, so many share an import date.
- **聞き取り** counts targets with unassisted Good or Easy audio reviews on at least two separate study days since the last assisted or unsuccessful listening review. Days start at 04:00 Japan time. A front replay, image hint or word lookup counts as help. Text prompts and undone grades contribute nothing. Older audio attempts with recorded assistance fields predate playback confirmation. New attempts must start playback before reveal. Recognizing a familiar sentence can still be easier than hearing the word in a new one.
- Hide a term in its details to omit it from counts, search and subtitle colouring. Undo immediately or enter its spelling under **非表示の語** to restore it later. Imported ignores, obvious vocalizations and symbols are hidden by default. Dictionary membership is optional so slang and colloquial spellings count. Choices leave the original labels, cards, schedules and history intact.

Migration 0012 adds a separate table for choices. It also indexes previously unlinked Japanese targets from graded mined cards, at migration time and on subsequent reviews. Ambiguous readings stay unresolved. An undone rating never contributes to the counts.

### How much of a video you'll understand

One estimate, `understand()` in `src/contracts.ts`, serves both suggestions and the videos you open. It is the share of spoken words you know, counting every repeat, with names left out. Words you are learning count as known. So does an unknown word made only of parts you know, such as 学園祭. It says nothing about listening speed or accents.

| Share known | Label |
| --- | --- |
| 97.5% and up | やさしい |
| 93.5% to 97.5% | ちょうどいい |
| 88% to 93.5% | 少し難しい |
| Below 88% | 難しい |

The bands follow [a study of second-language viewing](https://www.cambridge.org/core/product/DFCA6605076705D5762C98F286D16B27) that found 95% coverage best and 80% the minimum. In the Mac app, a YouTube video or local file with Japanese subtitles shows the estimate when it opens, and again with the player controls.

### Suggested videos

**おすすめの動画** suggests YouTube videos, anime, drama and films. Those that are ちょうどいい come first, ordered by what you chose with **好き**, then by rating and fit. **好き** also brings in similar titles. **興味なし** hides a title. Open a row for its most frequent new words. Only YouTube videos have **見る**.

- **Source:** titles, covers and word counts come from [Jiten](https://jiten.moe), under CC BY-SA 4.0. No key is needed. Word lists come 200 words at a time from the vocabulary address in [Jiten's API guide](https://jiten.moe/guides/using-the-api), because Jiten refuses its deck downloads (HTTP 418) from Cloudflare Workers. Don't work around a refusal: read [what Jiten allows](https://jiten.moe/guides/api-and-scraping) or ask on its Discord. Requests contain nothing about you: the comparison with your words happens in the app.
- **Limits:** Jiten allows 50 titles a day and 120 requests a minute without an account, and forbids bulk copying. Requests are at least 0.75 seconds apart. The hourly timer adds up to six titles a run until there are 24, then one. A full list of 100 replaces its oldest title every six hours. If Jiten fails, the list stays as it is until the next hour.
- **Storage:** the list is `suggestions/shelf.json` in R2, with covers under `suggestions/cover/`. Choices are `suggestionChoice` rows in `observations`. No migration is needed. Previews have no timer, so the section stays hidden there.
- **Code:** `worker/suggestions.ts` collects titles and `src/features/suggestions` ranks them.

### Word history

Vocabulary identity is spelling plus dictionary reading. A missing reading resolves only when the spelling is unique. Each context preserves its original JSON. Occurrence position -1 identifies a study target. Other positions index tokens. A mention alone never inherits a grade. The initial deck version represents the earliest available card text, including for older reviews. Subsequent edits create versions at review sequence boundaries. Undo removes the rating from word history while retaining the original evidence.

### Miner contract

Send a same-origin authenticated POST to `/api/events` with a JSON array of 1–50 records, at most 64 KiB total. Split long tracks by cue. Use stable IDs for retries. The first write wins per ID within contexts or observations. The response reports the number inserted. Use a fresh ID and a previous ID reference when reanalyzing a cue. Keep full media and large subtitle files private, with object keys and hashes in the payload. The endpoint stores metadata and raw cue content. It does not upload files.

```json
[
  {
    "kind": "context", "id": "episode-1:ja:42:v1", "source": "episode-1",
    "sentence": "雨が降った。", "original": "<i>雨が降った。</i>",
    "track": "ja", "cue": 42, "startMs": 52000, "endMs": 53700,
    "speaker": "A", "analysisVersion": "v1",
    "tokens": [["雨","あめ","a"], "が", ["降った","ふる","","","","降る"], "。"]
  },
  {
    "kind": "exposure", "id": "watch-1:42", "session": "watch-1",
    "at": 1780000000000, "context": "episode-1:ja:42:v1",
    "mode": "listening", "subtitles": "ja", "speed": 1, "playedMs": 1700
  }
]
```

Context records require id, source, sentence and tokens. Use up to 512 strings or arrays of strings ordered by surface, dictionary reading, pitch, gloss, clip and lemma. Only surface is required. Keep unknown readings empty. Optional fields include target, targetReading, targetAccent, audio and image. Preserve offsets, morphology, senses, confidence, adjacent cue IDs, source or generation details and analyzer outputs as additional JSON fields. Never include secrets or signed URLs.

Other records require id, session, kind and at (Unix milliseconds). Emit exposure only on playback or reading. Record pauses, replays, subtitle changes, lookups and mining decisions independently. Importing a sentence alone says nothing about comprehension. UI observations are best effort. A successful grade stores its own attempt evidence atomically with the review, including active time to reveal, hint timing (-1 if unused), front and back replay counts, lookups and wall timestamps. Only explicit ratings and undo change scheduling.

### Word explorer

In **単語帳**, tap a word for the reading or its chevron for examples, playback and review history. The list shows successes out of the latest five ratings. 苦手 flags at least two Again or two Hard ratings. 要確認 highlights three or more recent ratings without Again alongside repeated help. 安定 requires five consecutive Good or Easy ratings without that flag. These are screening rules. FSRS estimates apply to individual scheduled cards. They cannot establish conversational fluency.

Migration 0008 normalizes derived readings where the vocabulary confirms the kana variant and adds single targets with explicit readings. Multi-target annotations use positions below -1. They link examples without assigning a combined grade to each word. The attempts table projects review timing and assistance data and follows undo. Keep migrations in sequence before deployment.

### Sentence analysis

In a Python 3.12 virtual environment, run `python -m pip install -r tools/linguistics.txt` and then `python -m unittest discover -s tests -p 'test_*.py'`. Run `python tools/analyze.py < private/sentences.jsonl > private/analysis.jsonl` with one JSON object containing `id` (context ID) and `sentence` per line. Review the readings and grammar candidates before loading the resulting objects as `language_analysis.analysis` keyed by `context_id` in migration 0009. Run `tools/index-analysis.sql` after loading reviewed targets. It saves the previous occurrence links and updates the derived index. The original sentences and scheduling data stay intact.

Word lookups use the analysis for the matching context version. New subtitle imports and edited versions need a separate analysis pass. The Worker does not run Sudachi.

### Subtitle word splitting

`src/features/vocabulary/split.ts` corrects known mistakes in the JMdict reader. Names in speaker labels and in reading notes such as 水篠(みずしの) are kept whole throughout that subtitle file (`src/features/mining/names.ts`), are never coloured as unknown, and a reading note stays with the word before it. The splitter does not understand the sentence, so homographs such as いった, 通った and 開いた can resolve to the wrong verb and unfamiliar names can be cut. `tests/split.test.mjs` holds hand-checked lines. It also compares example sentences with SudachiPy using `tests/split-reference.json`, which stores example IDs, word boundaries and dictionary forms. After changing the jisho package, run `node tools/split-reference.mjs` in the Python environment above to regenerate it.

### Mining dictionary

The build groups the first readings and English senses from [@langle/ja](https://www.npmjs.com/package/@langle/ja) and [@langle/ja-en](https://www.npmjs.com/package/@langle/ja-en) by spelling. These adapted data files are distributed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each includes the source credits, including JMdict (EDRDG, Jim Breen and contributors), Wiktionary contributors and Langle's AI-assisted sense edits. The desktop app reads the files locally. Dictionary matches and inflected forms are approximate. Saving with **Q** copies the target's first reading and sense onto the card. Other lookups are never copied.
