# How Tumbleweed's numbers were measured

The landing page shows a few figures about the assistant and the scheduler. This page is the data behind them: what was measured, on what, and what was not covered.

Everything here was measured on 24 December 2026, on one laptop: a MacBook Pro with an Apple M3 Pro chip and 36 GB of memory, in Chromium 145 with WebGPU. Other machines, phones and other browsers were not measured, and most will be slower.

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

## What this does not cover

- Phones, Safari, Firefox, Windows, and any machine other than the one laptop
- A production build of the app (a development build was used) and a real first download of the model
- For the scheduler: rosters with qualifications or preferences, and rosters that cannot be filled
- The 100 commands typed into the running app are a small sample: the true share is likely between 76% and 90%

## Where the tests are

The tests that produced these figures are in this repository:

- `src/chat/model/__tests__/runParity.test.ts`: the app's code against the scoring pipeline
- `tests/e2e/free-text-engine.spec.ts`: the model in the browser, and its response times
- `tests/e2e/free-text-e2e.spec.ts`: commands typed into the running app
- `tests/e2e/solver-timing.spec.ts`: the scheduler's times

The test commands and their rosters are not in this repository. They are public, with the 9,227 training commands, the scoring code and the model's saved outputs, at https://huggingface.co/datasets/gor84/tumbleweed-commands-data, and that page gives the commands that re-score the 87.4% with Python alone. The scheduler timing needs no outside data and can be run with `SOLVER_TIMING=1 npx playwright test solver-timing --project=chromium --workers=1`.
