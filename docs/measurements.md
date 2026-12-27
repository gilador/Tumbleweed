# How Tumbleweed's numbers were measured

The landing page shows a few figures about the assistant and the scheduler. This page is the data behind them: what was measured, on what, and what was not covered.

Everything here, except the [memory](#the-assistant-memory), [processor use](#processor-and-memory-use) and [speed check](#the-speed-check-other-devices) sections, was measured on 24 December 2026, on one laptop: a MacBook Pro with an Apple M3 Pro chip and 36 GB of memory, in Chromium 145 with WebGPU. Phones and other browsers were not measured, and most will be slower.

## The assistant: commands understood exactly

The assistant's model (version 1.6) was run on 1,314 test commands, in Hebrew and English. Each command comes with a roster and with the response a careful person would expect: a roster change to confirm, a refusal, an answer, or a question back. A command counts as understood exactly only when the assistant's response is the expected one. When the expected response is a question, the reply after the agreed answer has to be right too.

**1,149 of 1,314 commands were understood exactly (87.4%)**

| Split | Understood exactly | Of | Share |
|---|---|---|---|
| Hebrew | 467 | 510 | 91.6% |
| English | 682 | 804 | 84.8% |
| Commands that ask for one change | 853 | 936 | 91.1% |
| Commands that ask for two or more changes | 296 | 378 | 78.3% |

The two halves of the table split the same 1,314 commands in two ways: by language, and by how many changes the command asks for.

By the kind of response that was expected:

| Expected response | Understood exactly | Of | Share |
|---|---|---|---|
| A roster change to confirm | 887 | 1,021 | 86.9% |
| A refusal | 90 | 111 | 81.1% |
| An answer | 125 | 132 | 94.7% |
| A question back | 47 | 50 | 94.0% |

## The assistant: precision and recall

The share above counts every command once. Precision and recall look at one kind of response at a time:

- **Precision:** of the times the assistant gave this kind of response, how many were exactly right
- **Recall:** of the commands that should get this kind of response, how many got exactly the right one

Both are measured on the assistant's first response to the 1,338 test commands that have no card waiting. 1,167 of those first responses were exactly right (87.2%). The 1,314 above is smaller because it leaves out 24 commands whose expected response is a question with no agreed answer to follow it with.

| Kind of response | Precision | Recall | F1 |
|---|---|---|---|
| A roster change to confirm | 887 of 1,011 (87.7%) | 887 of 1,021 (86.9%) | 87.3% |
| An answer | 125 of 129 (96.9%) | 125 of 132 (94.7%) | 95.8% |
| A question back | 65 of 82 (79.3%) | 65 of 74 (87.8%) | 83.3% |
| A refusal | 90 of 116 (77.6%) | 90 of 111 (81.1%) | 79.3% |

F1 is one figure that is high only when precision and recall both are.

A roster change counts most when the manager can confirm it, so the same two figures for the cards that have an active Yes button:

| Cards that can be confirmed | Precision | Recall |
|---|---|---|
| Both languages | 882 of 1,005 (87.8%) | 882 of 1,016 (86.8%) |
| Hebrew | 355 of 389 (91.3%) | 355 of 390 (91.0%) |
| English | 527 of 616 (85.6%) | 527 of 626 (84.2%) |

**123 of the 1,338 commands (9.2%) ended in a wrong card that could be confirmed.** This is the figure that matters most: pressing Yes on such a card writes a wrong change. The other 48 misses cannot write anything: a question, a refusal, an answer, or a card with no active Yes button.

### With the name checks (added 26 December 2026)

The figures above are the model's output as it came. The app now checks the names in that output before it plans a card (`src/chat/model/checkNames.ts`): a new name is stored as typed, and a person is not renamed to a role ("Emma is a bartender"). The same saved outputs of model 1.6, scored again with the checks:

| | Before | With the checks |
|---|---|---|
| Understood exactly, of 1,314 | 1,149 (87.4%) | 1,150 (87.5%) |
| Wrong cards that could be confirmed, of 1,338 | 123 | 122 |

The gain here is one command, because the test commands hold only one misread name. The checks change none of the expected responses, and none of the 10,423 training and validation commands' labels.

### Does the score hold inside the browser?

The 87.4% was measured with the model running natively on the laptop. Two further checks tie it to the app:

- **Same code:** for all 1,314 commands, the app's own code builds the same input for the model and gives the same response to the model's output as the scoring pipeline did (1,314 of 1,314)
- **Same model output in the browser:** on 200 sampled commands (121 English, 79 Hebrew), the model running in the browser gave the same output, character for character, as the native run (200 of 200). While it ran, the page sent no request to any other site

### Typed into the running app

100 of the commands were also typed into the assistant in the running app, with a scripted user who presses Yes on every suggested change. The saved roster was then compared with the expected one.

- **84 of 100 commands ended with the roster as intended**
- Of the 71 changes the assistant wrote to the roster, 64 were right (90%)

The gap between 84 and 87 comes from the app around the model, not from the model. Seven of the sixteen misses use shift names that exist only in the test rosters (the app names shifts by their start time), two were app bugs, two were cases where the app asks a question and the test expects it to act, and five were the model's own misreadings.

## The assistant: how fast it answers

Measured on 199 of the 200 sampled commands (the first sentence after loading is left out; it took 3.4 s), with the model running in the browser with WebGPU. Time is the model's call for one sentence.

| Seconds | 0–0.5 | 0.5–1 | 1–1.5 | 1.5–2 | 2–2.5 | 2.5–3 | 3–3.5 | 3.5–4 | 4–4.5 | 4.5–5 | 5–5.5 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Sentences | 6 | 74 | 36 | 30 | 20 | 9 | 7 | 8 | 6 | 0 | 3 |

- Median 1.2 s, 90th percentile 3.3 s, longest 5.4 s
- 146 of 199 sentences (73%) took under 2 s
- When the sentence is about the same roster as the one before, as in normal use, the median is 1.0 s
- In the running app, from pressing Send to the reply on a freshly opened page: median 2.3 s, 90th percentile 4.0 s
- Without WebGPU the model runs on one processor thread and is far slower: a median of about 15 s a sentence on the same laptop

Not measured: the first download of the model (about 1.1 GB), which depends on the connection.

## The assistant: memory

The model is loaded when someone starts to use the assistant, and unloaded when it is not used (after 2 minutes, or sooner when the app is hidden). Measured on 26 December 2026 in the app itself, with the real model, in Chromium on a cloud Linux machine with 4 processor cores and no graphics chip. The figures are the memory of the whole browser with only the app open.

| Moment | Memory |
|---|---|
| App open, model not loaded | 0.41 GB |
| Model loaded | 2.5 GB |
| 1 second after it was unloaded, 2 minutes after the last use | 0.35 GB |
| Loaded again | 2.5 GB |
| 3 seconds after it was unloaded, in a hidden tab | 0.40 GB |

Loading the model from the device took 4.5 s there, and opening the app or loading the model again made no request for the model file. In a production build, with the server stopped, the app opened again and the model was ready in 4.5 s. These are single runs.

The same on Safari in the iPhone 17 simulator (iOS 27.3, on the MacBook), memory of the page's own process:

| Moment | Memory |
|---|---|
| Model not loaded | 0.14 GB |
| Model loaded | 2.2 to 2.3 GB |
| App in the background, model ready before | 0.09 to 0.15 GB, within 2 seconds |
| After 2 minutes unused | 0.10 to 0.16 GB |
| App in the background during the first command after a load | 2.1 GB until the return |

The last row is a limit of Safari: it does not stop a calculation in the middle, and the first step of that command is a long one. The command itself was answered after the return, in 6 of 6 tries. A simulator uses the Mac's speed and memory, so it does not show whether a real iPhone can hold the model. Graphics memory was not measured.

On a real Redmi Note 7 (4 GB of memory, Chrome 159) the page closed or loaded again both times while the assistant was loading, so the assistant did not work there. Running out of memory is the likely cause, but it was not confirmed (#131). Since then the app does not offer the assistant on such phones (ADR 0007).

## Processor and memory use

Measured on 27 December 2026 with the speed check's page (app 3.11.0, build 51f9756, a production build), on the cloud Linux machine described [below](#the-cloud-machine-26-december-2026): 4 virtual cores, 16 GB, no graphics chip, headless Chromium 159. The week is the one with 30 people, 8 posts and 168 shifts. Two full runs, and two of the scheduler alone.

"Cores" is the processor time of all the browser's processes, divided by the time that passed, so 1.0 is one core fully busy. Memory is what the same processes hold (PSS, which counts shared memory once).

| Moment | Lasted | Processor time | Cores | Memory |
|---|---|---|---|---|
| App open, model not loaded | 5 s watched | 1.2 to 1.3 s | 0.3 | 0.35 to 0.41 GB |
| Filling the week, model not loaded | 0.63 to 1.31 s | 1.2 to 3.4 s | 1.9 to 2.6 | 0.40 to 0.58 GB |
| Model loaded, nobody typing | 5 s watched | 0.8 to 1.2 s | 0.2 | 2.4 to 2.5 GB |
| Filling the week, model loaded | 0.64 to 1.49 s | 1.1 to 3.2 s | 1.7 to 2.2 | 2.4 to 2.6 GB |
| First reply after loading | 44.8 to 48.6 s | 52 to 57 s | 1.2 | 2.5 to 2.6 GB |
| The next four replies | 6.2 to 15.0 s | 7.2 to 17.4 s | 1.1 to 1.2 | 2.5 GB |
| Filling the week during a reply | 0.66 to 0.90 s | 1.7 to 2.3 s | 2.5 to 2.6 | 2.5 to 2.6 GB |

- The model uses one core, because it runs on one processor thread. The rest is the page itself
- Without a graphics chip the browser also draws the page on the processor, so the idle figures are higher than on an ordinary computer
- With the scheduler and a reply running together, the page's longest pause was 100 ms, against 60 ms on 26 December. Reading the figures every 50 ms added some load of its own
- The first load in the first run took 28 s, and 3.5 s in the second. The file was probably not yet in the system's own cache; that was not checked
- With the model on a graphics chip (WebGPU), processor use and graphics memory were not measured

## The scheduler: time to fill a roster

Each roster was loaded into the app with no assignments, and "Find a schedule" was pressed. "Click to filled" is the time from the click until the filled roster is on screen. "Solver" is the scheduling work alone, as the median of four runs after a first run.

Week rosters, three shifts a day, everyone available (the figures the landing page's chart uses):

| People | Posts | Shifts to fill | Solver | Click to filled |
|---|---|---|---|---|
| 9 | 3 | 63 | 98 ms | 0.28 s |
| 15 | 5 | 105 | 95 ms | 0.54 s |
| 30 | 8 | 168 | 202 ms | 0.59 s |
| 60 | 12 | 252 | 504 ms | 1.05 s |
| 104 | 20 | 420 | 1.43 s | 2.16 s |

The same week rosters with 20% of the availability removed:

| People | Posts | Shifts to fill | Solver | Click to filled |
|---|---|---|---|---|
| 9 | 3 | 63 | 115 ms | 0.30 s |
| 15 | 5 | 105 | 99 ms | 0.41 s |
| 30 | 8 | 168 | 194 ms | 0.57 s |
| 60 | 12 | 252 | 450 ms | 1.02 s |
| 104 | 20 | 420 | 1.42 s | 2.23 s |

Single-day rosters, everyone available:

| People | Posts | Shifts to fill | Solver | Click to filled |
|---|---|---|---|---|
| 9 | 3 | 9 | 6 ms | 0.14 s |
| 15 | 5 | 15 | 6 ms | 0.15 s |
| 30 | 8 | 24 | 24 ms | 0.26 s |
| 60 | 12 | 36 | 69 ms | 0.34 s |
| 104 | 20 | 60 | 194 ms | 0.57 s |

Conditions: synthetic rosters without qualifications or preferred posts, a development build of the app, and a laptop that was not idle during the run. The very first run in a page is slower, because it also starts the solver: for the largest week it took 1.69 s for the solver alone.

### The "about 2 seconds for 40 people" figure

The landing page's headline figure, a week for 40 people on 15 posts, is a separate and simpler timing. It was taken by hand on the demo roster the page's pictures show: about 2 s from the click to the filled roster the first time, and about half a second on later runs. The 477 ms on the page is the time the app itself reported for one such later run. It is a single timing, not a repeated measurement like the tables above.

## The speed check: other devices

The [speed check](speed-check.md) is a page that runs the app, built as for production, and times the model, a full week and both together on whatever device opens it. It uses the week with 30 people, 8 posts and 168 shifts.

| Device | Browser | Model load, first download | Model load, stored | Full week alone | First reply | Next replies | Full week during a reply | Longest pause, both running |
|---|---|---|---|---|---|---|---|---|
| Cloud machine, no graphics chip | Chromium, Linux | 11.8 s | 2.3 to 2.4 s | 0.51 to 0.95 s | 39 to 42 s | 6.2 to 11.6 s | 0.52 to 0.60 s | 60 ms |
| Windows desktop, NVIDIA RTX 2060 | Chrome, app served from the same computer | 224 s | 2.4 s | 0.47 to 0.76 s | 2.5 to 2.7 s | 0.53 to 0.90 s | 0.46 to 0.53 s | 55 ms |
| Windows desktop, NVIDIA RTX 2060 | Chrome, published page | 277 s | 9.9 to 10.4 s | 0.39 to 1.86 s | 10.5 to 11.1 s | 0.55 to 9.25 s | 0.38 to 0.42 s | 54 ms |
| Windows desktop, NVIDIA RTX 2060 | Edge, published page | 221 s | 2.7 to 9.2 s | 0.39 to 1.51 s | 10.2 to 10.6 s | 0.53 to 9.36 s | 0.39 to 0.41 s | 46 ms |
| Windows desktop, NVIDIA RTX 2060 | Firefox, published page | 225 s | 3.4 to 3.5 s | 0.50 to 1.92 s | 9.1 s | 1.53 to 2.16 s | 0.46 to 0.53 s | 48 ms |
| iPhone simulator on the Mac | Safari | it works, no times (see below) | | | | | | |
| Android phone, Redmi Note 7, 4 GB | Chrome | page crashed while loading | not possible | 1.79 to 5.31 s | not possible | not possible | not possible | not possible |
| Mac (M3 Pro) | Chrome | 34 s | 1.1 to 1.2 s | 0.25 to 3.18 s | 1.6 to 1.8 s | 0.48 to 0.87 s | 0.26 to 0.28 s | 27 ms |
| Mac (M3 Pro) | Safari | 25 s | 1.5 to 1.6 s | 0.36 to 1.78 s | 7.1 s | 1.80 to 2.64 s | 0.37 to 0.40 s | 33 ms |
| Mac (M3 Pro) | Firefox | 23 s | 1.5 s | 0.34 to 3.47 s | 8.9 to 9.2 s | 2.43 to 3.54 s | 0.44 to 0.65 s | 251 ms |

Times are the range over all runs on that device. No real iPhone and no Windows laptop were available, so their speed is not measured. The simulator runs on the Mac's own chip: it can only show whether the page works, so its times are left out.

### The cloud machine, 26 December 2026

4 virtual cores of an Intel Xeon at 2.1 GHz and 16 GB of memory, in headless Chromium 159. It has no graphics chip, so the model ran on one processor thread. This is the app's slow path, on a server and not on an ordinary computer. It says nothing about a phone or a laptop. Two runs in a row:

| | Run 1 | Run 2 |
|---|---|---|
| Model load, first download (a data center's connection) | 11.75 s | already stored |
| Model load, from the device's storage | 2.32 s | 2.44 s |
| Full week, click to filled: first, second, third | 0.95, 0.51, 0.51 s | 0.59, 0.55, 0.51 s |
| First reply after loading | 42.0 s | 39.3 s |
| The next four replies | 11.6, 10.1, 8.9, 6.2 s | 11.3, 10.1, 8.5, 6.2 s |
| Full week while a reply is being worked out | 0.59, 0.52, 0.60 s | 0.55, 0.54, 0.55 s |
| Reply while the week is being filled | 12.5, 10.0, 11.2 s | 12.2, 9.7, 11.9 s |
| Longest pause of the page, idle | 17 ms | 18 ms |
| Longest pause while the week is filled | 54 ms | 62 ms |
| Longest pause during a reply | 63 ms | 33 ms |
| Longest pause while both run | 56 ms | 60 ms |

- On this machine the model and the scheduler can run together: the week takes about as long as alone, and the page never stopped for more than 62 ms outside loading (104 ms while the model loaded)
- The two overlapped for only half a second each time, because the week is filled that fast
- The replies alone and the replies during a solve are to different sentences, so their times are not a comparison
- The first reply is slow because the model reads its whole instruction then, and keeps it for the next ones

### The Windows desktop, 26 December 2026

AMD Ryzen 7 5700G, NVIDIA GeForce RTX 2060 with 6 GB, 16 GB of memory, Windows 11. In every browser the model ran on the graphics chip with WebGPU, in a visible window and a new profile.

**First sitting: Chrome 159, the app served from the same computer.** Two runs, with other programs open but the computer nearly idle when checked before and after.

- With the model and the scheduler both running, the page never stopped for more than 55 ms
- The page does stop while the model loads: 462 and 466 ms with the file already stored, 1.5 s on the first download
- During the first reply it stopped once, for 352 and 242 ms. In the next four replies the longest pause was 18 ms
- The first download is mostly the internet connection: 5.3 s of the 224 s were the start itself

**Second sitting: Chrome 159, Edge 159 and Firefox 162, from the published dev site.** Two runs each, one browser after the other.

- With the model and the scheduler both running, the page never stopped for more than 54 ms in any of the three
- Chrome was much slower to get going than in the first sitting: about 10 s to load the stored model instead of 2.4 s, and 8 to 11 s for each of the first two replies instead of 0.9 to 2.7 s. The second run in the same profile was as slow. The app's code was the same, and the cause is not known
- After those two replies Chrome answered in 0.55 to 1.22 s, close to the first sitting
- Edge behaved like Chrome. The figures in the table are from a clean run later that night, on the dev site's next build (47e5fd7, app 3.10.0). It loaded the stored model in 9.2 s the first time and 2.7 s the second, and in 4 of its 6 replies during a solve it needed 4.6 to 7.2 s. The run before it was not clean, because Edge signed the new profile in by itself and brought in the owner's extensions. Its figures were similar and are kept in the reports
- Firefox loaded the stored model in about 3.4 s and had one slow reply, the first, at 9.1 s. Its later replies took 1.5 to 2.2 s, about twice as long as Chrome's. Firefox itself warns that WebGPU is slower there because of a bug of its own
- The first full week after the download took 1.5 to 1.9 s. In the second run it took 0.45 to 0.62 s

### The iPhone simulator, 26 December 2026

iPhone 17 with iOS 27.3, Safari, on the Mac, from the dev site (build 47e5fd7, app 3.10.0, which also has the change that loads the model on first use). It ran on the Mac's own chip while other work was running, so its times are left out.

- Both full runs and the run of the scheduler alone reached Done, with no problems listed and no crash
- The model ran on the processor, as the app does on every phone
- Safari's page used up to 3.2 GB of memory. A simulator has the Mac's memory, so this does not show whether a real iPhone can hold the model
- Copying the result worked, and nothing on the page was out of reach

### The Android phone, 27 December 2026

Redmi Note 7, Chrome 159, which reports 4 GB of memory. Run by hand on the dev site (build 47e5fd7, app 3.10.0).

- The page crashed while the model was loading, before anything of the assistant was timed. The likely cause is that memory ran out, but that is not proven
- Since then the app no longer offers the assistant on a phone that reports 4 GB of memory or less
- The scheduler alone works: a full week took 5.31 s the first time, then 1.93 and 1.79 s
- The page paused for up to 107, 82 and 164 ms during the three weeks, which can be felt

### The Mac, 27 December 2026

MacBook Pro with an M3 Pro and 36 GB of memory, macOS 27.0.1, on mains. Chrome 159, Firefox 162 and Safari 27, from the dev site (build 582378b, app 3.10.0, which loads the model on first use). In every browser the model ran on the graphics chip with WebGPU. Two runs each, and the page was never hidden. A storage scan of macOS kept part of one processor core busy during some of the runs.

- Chrome's assistant is the fastest. After the first reply it answered in 0.48 to 0.87 s, Safari in 1.80 to 2.64 s and Firefox in 2.43 to 3.54 s
- The first reply took 1.6 to 1.8 s in Chrome, 7.1 s in Safari and 8.9 to 9.2 s in Firefox
- A full week takes about as long in all three: 0.25 to 0.57 s, except the first one after the download, which took 1.8 to 3.5 s
- With both running, Chrome and Safari never paused for more than 33 ms. **Firefox did:** 162 to 251 ms in each of the six tries, for most of the half second that both ran
- Firefox also stopped once for 1.0 s during its first reply
- Safari was first run in a small window (800x600). Those times were close to the ones in the table and are kept in the reports. One full week there took 1.17 s

The reports are in [speed-check-results](speed-check-results/).

## What this does not cover

- A phone that can hold the model, a real iPhone and an ordinary Windows laptop. Windows was measured on one desktop with a graphics card. The [speed check](speed-check.md) is there to measure them
- A production build, for the assistant's and the scheduler's times above the speed check (a development build was used there)
- Processor use on anything but the cloud machine
- For the scheduler: rosters with qualifications or preferences, and rosters that cannot be filled
- The 100 commands typed into the running app are a small sample: the true share is likely between 76% and 90%

## Where the tests are

The tests that produced these figures are in this repository:

- `src/chat/model/__tests__/runParity.test.ts`: the app's code against the scoring pipeline
- `tests/e2e/free-text-engine.spec.ts`: the model in the browser, and its response times
- `tests/e2e/free-text-e2e.spec.ts`: commands typed into the running app
- `tests/e2e/solver-timing.spec.ts`: the scheduler's times
- `src/speedCheck/`: the speed check

The test commands and their rosters are not in this repository. They are public, with the 9,227 training commands, the scoring code and the model's saved outputs, at https://huggingface.co/datasets/gor84/tumbleweed-commands-data, and that page gives the commands that re-score the 87.4% with Python alone. The scheduler timing needs no outside data and can be run with `SOLVER_TIMING=1 npx playwright test solver-timing --project=chromium --workers=1`.
