# <img width="67" height="62" alt="tumbleweed" src="https://github.com/user-attachments/assets/4e220a8a-a6b5-4b98-8296-3924089a7130" />  Tumbleweed

A free, source-available shift scheduling app. Its optimizer and its assistant both run in your browser, with no server behind them.

**Looking for the app? Open [tumbleweed.gor84.com](https://tumbleweed.gor84.com)**

![A week's roster for a bistro, filled by the optimizer, with the assistant panel on the right](landing/shots/desktop-roster-dark.png)

## The experiment

Tumbleweed is a working app and also an experiment: how much heavy work can a browser do with no server? It tries two things that usually run on one.

| Experiment | Result |
|---|---|
| [A real optimizer](#experiment-1-a-real-optimizer-in-the-browser) | A week for 104 people on 20 posts, 420 shifts to fill, solved in 1.43 s |
| [A small language model](#experiment-2-a-small-language-model-in-the-browser) | 1,149 of 1,314 test commands understood exactly (87.4%), median 1.2 s per command with WebGPU |

Everything was measured on one laptop. The full tables, the method and the limits are in [docs/measurements.md](docs/measurements.md).

## Experiment 1: a real optimizer in the browser

Press "Find a schedule" and the app fills the roster. Every post in every shift gets one person, nobody holds two posts at once or works two shifts in a row, and the shifts are shared as evenly as possible.

How it works:

- The roster is written as a mixed-integer linear program
- There is one yes-or-no variable per person, post and shift, created only where that person is available and qualified
- The objective is the smallest total distance from an equal share of shifts
- [HiGHS](https://highs.dev), compiled to WebAssembly and served from the app's own files, solves it in a Web Worker, so the screen stays responsive
- A week is solved day by day, carrying each person's count forward

### Benchmark

Week rosters, three shifts a day, everyone available. "Solver" is the scheduling work alone. "Click to filled" is the time from the click until the filled roster is on screen.

| People | Posts | Shifts to fill | Solver | Click to filled |
|---|---|---|---|---|
| 9 | 3 | 63 | 98 ms | 0.28 s |
| 15 | 5 | 105 | 95 ms | 0.54 s |
| 30 | 8 | 168 | 202 ms | 0.59 s |
| 60 | 12 | 252 | 504 ms | 1.05 s |
| 104 | 20 | 420 | 1.43 s | 2.16 s |

Limits:

- One laptop: a MacBook Pro with an M3 Pro chip, in Chromium 145
- A development build of the app, and synthetic rosters without qualifications or preferred posts
- Phones, Safari, Firefox and Windows were not measured, and most will be slower

Reproduce it from this repository:

```bash
SOLVER_TIMING=1 npx playwright test solver-timing --project=chromium --workers=1
```

## Experiment 2: a small language model in the browser

A manager types a command in English or Hebrew, such as "put Emma on the bar Sunday morning". The assistant shows the change as a card, and nothing is written to the roster until the manager presses Yes.

How it works:

- The model is [DictaLM 3.0 1.7B Instruct](https://huggingface.co/dicta-il/DictaLM-3.0-1.7B-Instruct), fine-tuned with LoRA on 9,227 synthetic commands
- It ships as one 4-bit GGUF file of 1.1 GB, downloaded once from Hugging Face and kept by the browser
- It runs with [wllama](https://github.com/ngxson/wllama), which is llama.cpp compiled to WebAssembly, on WebGPU when the browser has it
- The model has one job: turn the sentence into structured forms, as JSON held to a schema, at temperature 0
- A rule-based planner, running as Python in [Pyodide](https://pyodide.org), turns the forms into a card, a question, a refusal or an answer

The model proposes, the planner decides, the manager confirms.

### Benchmark

Model 1.6 on labeled test commands. A command counts as understood exactly only when the assistant's response is the expected one.

| Measure | Result |
|---|---|
| Commands understood exactly | 1,149 of 1,314 (87.4%) |
| Hebrew | 467 of 510 (91.6%) |
| English | 682 of 804 (84.8%) |
| Commands that ask for one change | 853 of 936 (91.1%) |
| Commands that ask for two or more changes | 296 of 378 (78.3%) |
| Cards that can be confirmed: precision | 882 of 1,005 (87.8%) |
| Cards that can be confirmed: recall | 882 of 1,016 (86.8%) |
| Same output in the browser as natively | 200 of 200 |
| Time per command with WebGPU | Median 1.2 s, 90th percentile 3.3 s |

Precision is the share of offered cards that were exactly right. Recall is the share of commands that should get a card and got exactly the right one.

The error that matters most: 123 of 1,338 commands (9.2%) ended in a wrong card that could be confirmed.

Limits:

- The test commands are synthetic, not collected from real users
- One laptop, the same as above
- Without WebGPU the model is far slower: a median of about 15 s per command
- The first download is 1.1 GB, and it starts only after you agree to it
- Commands that ask for several changes are the weak spot

Reproduce it from the public data:

- The model: [gor84/tumbleweed-commands](https://huggingface.co/gor84/tumbleweed-commands)
- The data: [gor84/tumbleweed-commands-data](https://huggingface.co/datasets/gor84/tumbleweed-commands-data), with the training and test sets, the scoring code and the model's saved outputs. Its page gives the commands that re-score the 87.4% with Python alone

## Private by design

- The app is a set of static files. It has no server of its own and no account
- The roster is kept in the browser, in IndexedDB
- The model runs on the device. In the browser test, the page sent no request to any other site while it answered
- Google Drive sync is optional and uses the manager's own Drive, where the app sees only the files it created
- Analytics start only after consent
- It installs as an app and opens offline once it has loaded

## How it is built

```mermaid
flowchart LR
  subgraph browser["Your browser"]
    ui["Screens: React"]
    state["Roster state"]
    store[("IndexedDB")]
    solver["Optimizer: HiGHS in WebAssembly, in a Web Worker"]
    model["Language model: wllama, in a Web Worker"]
    planner["Planner: Python in Pyodide, in a Web Worker"]
    ui <--> state
    state <--> store
    state <--> solver
    ui --> model
    model --> planner
    planner --> ui
  end
  hf["Hugging Face: the model file, once"] -.-> model
  drive["Google Drive: optional sync"] <-.-> state
  ui -.-> analytics["Analytics: after consent"]
```

| Layer | Stack |
|---|---|
| UI | React 18, TypeScript 5, Vite 5 |
| State | Recoil |
| Styling | Tailwind CSS 3, shadcn/ui |
| Optimizer | HiGHS in WebAssembly (`highs` 1.16) |
| Assistant | wllama 4.0.0, Pyodide 314.0.8 |
| Testing | Jest 29, Playwright |

## Run it and reproduce the numbers

```bash
npm install
```

```bash
npm run dev
```

The app is served at `http://localhost:5273`.

```bash
npm test
```

```bash
npm run test:e2e
```

To reproduce the benchmarks, see the end of [Experiment 1](#experiment-1-a-real-optimizer-in-the-browser) and of [Experiment 2](#experiment-2-a-small-language-model-in-the-browser).

## Credits and license

- [HiGHS](https://highs.dev), the solver, and [highs-js](https://github.com/lovasoa/highs-js), its WebAssembly build
- [DictaLM 3.0](https://huggingface.co/dicta-il/DictaLM-3.0-1.7B-Instruct) by Dicta, the base model, itself built on [Qwen3](https://huggingface.co/Qwen/Qwen3-1.7B)
- [llama.cpp](https://github.com/ggml-org/llama.cpp) and [wllama](https://github.com/ngxson/wllama), the model runtime
- [Pyodide](https://pyodide.org), Python in the browser

Source-available under the [Tumbleweed Noncommercial License 1.0.0](LICENSE), which is based on the PolyForm Noncommercial License 1.0.0. You may read, run and modify the code for personal and other noncommercial purposes. Commercial use is not allowed without written permission from the author.
