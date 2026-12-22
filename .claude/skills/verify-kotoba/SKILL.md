---
name: verify-kotoba
description: Drive the real Kotoba Mac app or website with sample data and prove a change works. Use after changing the interface, review, vocabulary, sentence mining, the YouTube overlay or Electron code, and to reproduce a bug.
---

# Verify Kotoba

`./run control` keeps one app session open per checkout. Open it once, drive it the way a user would, save evidence, then close it. `./run control --help` lists every command. Output is JSON.

Don't write a new Playwright or Electron script. If the CLI can't do something, add it to `tools/dev/control.mjs`.

## Launch

| Command | Opens |
| --- | --- |
| `./run control open app` | The real Mac app, built from this checkout. YouTube is a stand-in page |
| `./run control open app --live` | The same with real YouTube. Playback can be refused without a sign-in |
| `./run control open mine` | The website with MKV mining. Fast, no desktop build |
| `./run control open web --phone` | The website at phone size, as deployed |

On a Mac the window is invisible, silent and can't take focus, so you don't need to ask. The user must never notice it:

- Open once, reuse the session and close it when you finish.
- Don't press `c` or click a copy button. It replaces the user's clipboard.
- Don't choose ブラウザでログイン or AI字幕. They open the user's browser or a dialog.
- If the user reports lost focus, close the session and stop.

Interface changes appear in `web` and `mine` without reopening. After changing code used by `app`, close and open again.

On Linux or in a cloud session, install the display and media packages first:

```sh
apt-get install -y --no-install-recommends xvfb xauth ffmpeg fonts-noto-cjk libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6
```

Ubuntu 24.04 and later name two of these `libgtk-3-0t64` and `libasound2t64`.

## Doctor

Run `./run control doctor` when anything looks wrong. It reports the session kind and open views. If a page is stuck, use `go /`. If that fails, close and open.

## Drive

1. Run `snapshot` to see each role and name on screen.
2. Act with `click`, `press`, `type`, `load` or `seek`.
3. Run `snapshot` or `wait` again to see the result. Pages load after `go` and `click` return, so `wait` for something on the next page first.

The app opens with an in-memory library: five cards due, three of them with speech and a picture. Nothing reaches fluffest.com. Each open starts fresh.

## Evidence

- Show the action and the result, not only the last screen.
- For a saved, undone or graded card, check the stored value with `cards` or by reopening the page.
- Check that `errors` is empty.
- Save screenshots with `shot <name>` and look at them. They go to `private/shots`, which git ignores and `close` keeps.
- List what you verified and what you didn't. These always need the user: passkey sign-in, the installed app, paid providers and signed-in YouTube.

## Cleanup

Run `./run control close`. It stops only what `open` started.

## Features

Read [the feature map](features/README.md) before driving. Update it when you change how a feature is reached or behaves.
