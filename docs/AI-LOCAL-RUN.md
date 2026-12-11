# Running the AI door on your own machine (step 3 run notes)

These notes are for step 3: real questions, asked through a local copy of the door Worker, with a real key. Nothing here deploys anything. For the live door, see docs/DEPLOY-WORKER.md.

## Without a key first

`make ai-mock` runs the step 3 tests over the local door, the mock Anthropic and the question runner. It is not a run you watch: it ends with the test counts. It takes any key out of its environment and uses no network. Run it first: if it fails, a real run will not work either.

## The key

The key comes from your environment only. The door reads it from `ANTHROPIC_API_KEY` and nothing prints it: the local door logs one line per request (route, status, code), and the question runner never sees the key at all.

- Keep the key in a file outside the repo, readable only by you (chmod 600). Never in the repo, never in `web/.env`.
- Never type the key on a command line, and never `echo` it.
- Load it for one command only, for example `ANTHROPIC_API_KEY="$(cat <your key file>)" make ai-dev`. Your shell history then holds the file name, not the key.
- Use a spend-limited key. The Console's spend limit is the only guard that counts across runs.

## Start the local door

From the repo root:

```
ANTHROPIC_API_KEY="$(cat <your key file>)" make ai-dev
```

It listens on `http://127.0.0.1:8787` only. It opens from today until 7 days from today, both days included (UTC), and draws a fresh `SIG_KEY` and `IP_SALT` for the run, unless you set them. Without a key, health says `no_key`. Ctrl-C stops it once its open turns have settled.

The local door keeps its counts in memory, so they start again with each run. Inside one run it keeps the same limits as the live door: 50 questions per UTC day from one machine, and 1 USD of spend per UTC day.

## Ask questions with the runner

In a second shell, from the repo root, with the repo's Node on your PATH (the Makefile uses `$HOME/.local/node/bin`):

```
node web/worker/run.mjs web/worker/ask.ts http://127.0.0.1:8787 web/public/data/demo/graph.json <questions.txt> <out.jsonl> --max-micro 2000000
```

- `<questions.txt>`: one question per line. Blank lines are skipped.
- `<out.jsonl>`: one JSON line per question, written as each question ends. The file must not exist yet; the runner never overwrites one.
- The screen shows counts and codes only. The answers go to the JSONL only.
- The runner reads the door's health first. It asks only when the door is open and runs this build's prompt and tools. Otherwise it writes one line with the code and exits 1.
- Exit codes: 0 every question asked, 1 health said no, 2 bad arguments or files, 3 stopped at `--max-micro`.

### The `--max-micro` bound

`--max-micro` is the most this run may spend, in micro-USD (1,000,000 is 1 USD). The default is 2,000,000 (2 USD). It is a true maximum: the runner asks the next question only while the spend counted so far, plus the most one question can cost (an estimate, a worst case worked out from the price table: 19,538 micro-USD with today's allowance and prompt), still fits under it. So a run never passes it. The count is per run: a second run starts from 0 again. The last line of a full run is a `done` line with everything counted.

`--max-micro 0` asks nothing at all. It only reads health and compares the hashes, so it is a free check that the door is up and current. It still needs a questions file with one line and a new out file, and it ends with exit 3.

## Which questions to ask

The page and the runner answer from the demo world, the invented companies in `web/public/data/demo/graph.json`. Type questions about companies in it, for example:

- Who controls Eddy Park Health Ltd?
- Who controls Marlow Retail Ltd?

Do not use the suggestion chips as a test. They come from `web/src/fixtures/try_asking.json`. The first, "Who controls Brindle Property Ltd?", names a company that is in the demo world, so it can be asked live. So can "Show me a chart of companies held outside the UK, by country" (it names no company; the `breakdown` tool reads the Insights figures). The others are not answerable live yet:

- "Show only the top 100" has no tool that lists a top 100.
- "Show the companies held outside the UK" and "Find companies in a loop of ownership" each need one company, and they name none.

On the live panel, most chips would likely end in "not found" or "did not finish". A later fixtures lane gives chips that work live.

## How an owner is labelled

An owner is called a beneficial owner by the register's test only when every link above the last is a majority link and the last link into the company is more than 25 percent or carries the right to appoint directors; otherwise "connected", with one reason line (`registerTest` in `web/src/genui/psc.ts`). This follows the test for an indirect holding in the Companies Act 2006, Schedule 1A, paragraph 18 (with paragraph 9); it is not legal advice.

- A majority link is more than 50 percent by its share band, or a link filed with the right to appoint directors: paragraph 18(3)(b), "the right to appoint or remove a majority of the board of directors".
- A link filed as significant influence only is not a majority link. Paragraph 18(3)(d) is dominant influence or control, which is not the PSC "significant influence or control". The owner stays "connected", with the reason "a link is significant influence only".
- Every run in this build uses the invented demo world. The label reads "beneficial owner (by the register's test)"; it describes the fixture's stated bands and rules, not a source record.
- In the Without AI owners table, a one-link row filed "more than 25 up to 50 percent; right to appoint directors" reads "25-50% of shares, plus the right to appoint most directors". Its bar keeps the link's range (50 to 100 percent) and says "control through shares and the right to appoint most directors", as does any bar that is a majority only through such a link (AI-T2h, Orbit (c): never "majority control", which beside 25 to 50 percent of shares reads as a share majority). The bar never reaches the model.
- The same holds for every share band filed with that right (AI-T2g, Orbit (5)). A one-link row filed "more than 50 and under 75 percent; right to appoint directors" reads "50-75% of shares, plus the right to appoint most directors", and one filed "75 percent or more; right to appoint directors" reads "75% or more of shares, plus the right to appoint most directors". A majority bar whose shares make the majority, on a chain that also holds a board right, says the same "control through shares and the right to appoint most directors". A bar under half never says control, even when a link in the middle carries the right.
- AI-T2h: every dossier owner chain card is labelled the same way. A longer card whose worked-out range is a majority with a board right on the chain says "control through shares and the right to appoint most directors (<range> worked out through all N links)", and a one-link card filed with the right gets a block of its own range with those words.
- AI-T2h: an owners_of result carries `control`, one fixed sentence the engine works out per company from the links into it: "<holder> holds control of <company> through <basis>" for a majority link (more than 50 percent of shares, or the right to appoint directors on any share band), else "No single person or company holds control on the register". The model is told to start with it, word for word, when asked who controls or owns the company. The fresh-clone check fails a recorded chat answer that says no one controls a company with a majority link in (fresh-clone-check-lib falseNoControl).

## How the model reads a link

Every link in a tool result is one record: `holder_id`, `holder_name`, `held_id`, `held_name`, `band`, the link `id`, and `says`, the one fixed sentence "<holder_name> holds <band> of <held_name>". Both ends come from the graph's own src and dst, never from the order of the nodes. The prompt tells the model to copy a `says` sentence when it says who holds whom, and never to say X holds Y unless a single record says so. The records make a tool result about 2.4 times longer than the old `[id, band, holder]` form; the largest demo `group_of` result is 7,804 characters, under the 8,000 cut.

## Seeing it in the browser

With `make ai-dev` running, start the dev server in another shell, from the repo root, with the repo's Node on your PATH:

```
VITE_AGENT_URL=http://127.0.0.1:8787 VITE_AGENT_PAGE_TOOLS=1 npm --prefix web run dev
```

`VITE_AGENT_PAGE_TOOLS=1` lets the AI use the page's own query code. It works on the dev server only: every build compiles that rule off, and `vite build` refuses to start with it set (docs/DEPLOY-WORKER.md, section 3). The local door accepts pages from `localhost` and `127.0.0.1` only.
