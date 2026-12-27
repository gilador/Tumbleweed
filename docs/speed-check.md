# Speed check: how to measure a device

The speed check is a page that runs the real app, built as for production, on a made-up week and times it. It works in any browser, with nothing to install. The results so far are in [measurements.md](measurements.md).

## Put the page online

It is part of the dev site only, never of the live app. A phone needs it there, because browsers give a page the model's storage and WebGPU only over https. From `packages/core`, on the branch to measure:

    pnpm deploy:dev

This replaces what the dev site shows now. The page is then at

https://gilador.github.io/tumbleweed-dev/site/speed-check.html

## On every device

1. Plug it in, close other tabs and apps, use Wi-Fi. The first run downloads about 1.1 GB
2. Open the address above, type what the device is, press **Start**
3. Leave the page in front and do not touch it until it says **Done**. It loads itself again once after the download
4. Press **Copy the result** and send the text. It is kept in [speed-check-results](speed-check-results/)

Then once more with **Run again**: the second run has the model on the device already.

### Windows laptop

Run it in Chrome or Edge, then in Firefox. Write in the device box whether it is plugged in.

### iPhone

Run it in Safari, held upright, with Low Power Mode off (it halves the screen's frame rate). Free at least 3 GB of storage first. If Safari closes or reloads the page, open the address again in the same tab: the page then shows how far it came. That is a result too, so send it. Then run **Scheduler only, no download**.

### Android phone

Run it in Chrome, held upright, with Battery Saver and Lite or Data Saver off. If the page is closed on the way, do the same as on the iPhone.

## What it measures

| Figure | What it is |
|---|---|
| Model load | From the assistant's first sign of life to ready. "download" is a first visit, "storage" a later one |
| Full week, click to filled | From pressing "Find a schedule" to the filled roster on screen, three times. The first also starts the scheduler |
| Reply | From pressing Send to the reply on screen, five sentences. The report also has the model's own time and token counts |
| Both together | The week is filled while the assistant reads a sentence, three times, with how long the two overlapped and the pauses during that time |
| Pauses | The time between two frames, during each of the above. A pause over 50 ms can be felt, and "stalled" is the share of the time spent in such pauses |

The week is the one with 30 people, 8 posts and 168 shifts in [measurements.md](measurements.md), with everyone available. The app uses temporary storage, so a roster saved on the same site is neither read nor changed.

What was not measured says "not measured". Where the app does not offer the assistant, the report says so and has the scheduler's figures only. Figures from a page that was in the background are marked as not valid.

It runs at the settings the app really has: on phones the model runs on the processor, not the graphics chip. Add `?gpu=1` to the address to try the graphics chip on a phone.

## Run it from a checkout

    pnpm build:dev-site
    pnpm exec vite preview --base /tumbleweed-dev/ --outDir dist-dev --port 4199

Then open http://localhost:4199/tumbleweed-dev/site/speed-check.html on the same computer.

In Git Bash on Windows, first run the two lines below. Without them it rewrites `/tumbleweed-dev/` into a folder of the computer, and the build does not work:

    export MSYS2_ENV_CONV_EXCL='VITE_BASE_PATH;DEV_BASE'
    export MSYS2_ARG_CONV_EXCL='/tumbleweed-dev/'

## Where the code is

- `speed-check.html` and `src/speedCheck/`: the page
- `tests/e2e/suite/speedCheck.ts`: its browser tests, on desktop and phone, with a stand-in for the model
