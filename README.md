# cognitum-fde-harness

Does giving a coding agent a team's rules, plus a human approval gate, stop it from repeating mistakes that reviewers already rejected?

This harness runs 15 tasks against a small payments service, twice:

- **baseline**: a fresh session per task, with no memory and no gate.
- **cognitum**: a fresh session per task, plus team rules from memory and an approval gate for high-risk changes. Live runs can use [Cognitum](https://www.lamlab.ai/cognitum) as the memory.

Deterministic checkers score every result. No LLM judges anything.

This is an independent project, not affiliated with or endorsed by LAM Lab. Acme Payments, its rules and its PRs are made up.

## Run it

Needs Node 20 or later.

```
npm install
npm run eval -- --dry-run
```

This prints a side-by-side table and writes `scorecard.md`, `traces.json` and a diff for each task in `patches/`.

**The dry run is a simulation.** Its agent is scripted: it gets a task right when the needed rule is in its prompt, and makes the known mistake when it is not (tasks 04 and 10 need no rule). That tests the memory lookup, gate, checkers and scorecard. It never calls Cognitum and says nothing about how Cognitum or a real agent performs.

## Real results

On 2027-01-01, Claude Code (Sonnet) ran all 15 tasks three times per mode, using Cognitum's recorded answers as memory. Scorecards, traces and every patch are in [results/](results/).

| | Baseline | Cognitum |
|---|---:|---:|
| Tasks passed, per run | 8, 7, 8 of 15 | 14, 14, 14 of 15 |
| Repeat mistakes, all runs | 22/45 | 3/45 |
| High-risk changes held, all runs | 0/15 | 15/15 |

What to know before quoting it:

- This is one model, one small made-up repo and 15 tasks written for this harness. Three runs show the result is repeatable here, not that it holds elsewhere.
- Cognitum was asked once. All three runs reuse the same recorded answers, so they do not show how much its answers vary.
- Four of the gains (05, 07, 12, 14) came from rules Cognitum returned for that task. For 13 and part of 15 it did not return the error-format rule; the agent copied the format from code it wrote in task 01, when Cognitum had returned it.
- Task 06 failed every time in both modes: Cognitum did not return the rollback rule. The gate held the change each time.
- Two checker bugs were fixed after the runs, and all three were re-scored from the saved patches. Each had failed correct code in run 3, one in each mode (baseline 04, cognitum 07). Before the fix, run 3 scored 7 and 13, and its verdict was Modify instead of Proceed.

## What Cognitum returned

```
npm run recall
```

This compares Cognitum's real, recorded answers with the rules each task needs, and writes `recall.md`. It is free: no model and no network. Read the limits at the bottom of that report before quoting it.

## Run it live

The same model does the work in both modes. Only the cognitum mode gets memory and the gate.

| Variable | Use |
|---|---|
| `ANTHROPIC_API_KEY` | Runs the coding agent through the paid API. Not needed with Claude Code, below. |
| `ANTHROPIC_MODEL` | Changes the model. Default: `claude-opus-5-6` on the API, `sonnet` with Claude Code. |
| `COGNITION_API_KEY` | Your Cognitum key from https://www.lamlab.ai/start. Without it, live runs use the answers recorded in `cognitum-recording.json`, and the scorecard says so. |

**No API key?** Use `npm run eval:claude` in place of `npm run eval`. It runs the tasks through your installed Claude Code (sign in once with `claude auth login`) and counts toward your plan's usage limits. Each call starts with no personal instructions, memory, skills or tools, so the baseline stays clean.

To query Cognitum live instead of using the recording:

1. Use a separate Cognitum workspace for the test, so Acme's made-up rules do not mix with real ones.
2. Run `npm run seed` to see the 17 rules, then `npm run seed confirm` to save them. This needs a key with write permission. Run it once: a second run saves them again.
3. Try two tasks with `npm run eval 01 06`, then run all 15 with `npm run eval`. A full run makes 30 model calls and sends 15 task descriptions to Cognitum.

For each task the harness calls `cognition_assist` and puts the saved rules it returns in the agent's prompt. Seeding includes two outdated rules along with their replacements, so tasks 11 and 12 also test whether Cognitum prefers the current one.

The recording was made through Cognitum's chat connector. Calling Cognitum's API with a key, and the Anthropic API adapter, are tested against stubbed responses only.

## The approval gate

Each change moves through `Evidence -> Reasoning -> Approval -> Action`. The gate reads the diff itself to decide risk. Migrations, PII logging, auth, rate limits and dependencies are held: the patch is saved with the PR that explains the rule, and the repo is not touched.

```
npm run approve
npm run approve 06 "Jane Doe"
```

The first lists held changes; the second approves one. Approving applies the patch, records the approver in `traces.json` and refreshes the scorecard. If the code has changed since the patch was made, the gate refuses it.

Each mode works on its own copy of the target repo, in `.runs/<mode>`. The original in `deployments/` is never modified.

## Layout

| Path | What it is |
|---|---|
| `primitives/` | Reusable for any customer: runner, gate, evaluator, scorecard, memory, live agent |
| `deployments/acme-payments/rules.json` | Acme's rules, risk policy and rejected PRs |
| `deployments/acme-payments/tasks/` | The 15 tasks and their checks |
| `deployments/acme-payments/target-repo/` | The service being changed |
| `deployments/acme-payments/mock-agent.ts` | The scripted dry-run agent |

To add a customer, create another folder under `deployments/` and set `HARNESS_DEPLOYMENT` to its name.

## Limits

- Checkers read code; they do not run it. A change can satisfy a check and still have a bug.
- Local memory matches keywords. A task worded very differently from the rule can miss it.
- Held changes are scored on the proposed patch, and later tasks do not see them until they are approved.
- 15 tasks run once each is a small sample. Repeat a live run before trusting small differences.

`npm test` covers the gate, checkers and memory. `npm run typecheck` checks the harness and the sample service.
