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
| `./run control open web` | The website, as deployed. Add `--phone` for phone size |

Add `--size 780x560` to either to check another window size. That is the Mac app's smallest.

In a cloud session, use `open web` for review, vocabulary, the menu and layout. `open app` and mining run only on the user's Mac, so report mining as unverified. Install the display packages first:

```sh
sudo apt-get update && sudo apt-get install -y --no-install-recommends xvfb xauth fonts-noto-cjk libgtk-3-0t64 libnss3 libasound2t64 libgbm1 libxss1 libxtst6
```

Before Ubuntu 24.04, two of these are named `libgtk-3-0` and `libasound2`.

On a Mac the window is invisible, silent and can't take focus, so you don't need to ask. The user must never notice it:

- Open once, reuse the session and close it when you finish.
- Don't press `c` or click a copy button. It replaces the user's clipboard.
- Don't choose ブラウザでログイン or AI字幕. The first opens the user's browser and the second spends money at once.
- If the user reports lost focus, close the session and stop.

Interface changes appear in `web` without reopening. After changing code used by `app`, close and open again.

## iPhone

`control` can't open the iPhone app. Push the branch and read the `phone` workflow, which reviews the sample library in the simulator and attaches screenshots: `gh run download <run id> -n screenshots`. Look at them. Passkey sign-in, sound and a real phone always need the user.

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

Read [the feature map](features/README.md) before driving. When you add or change a feature, run its steps and correct them in the same commit.
