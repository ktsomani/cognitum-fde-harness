# cognitum-fde-harness

Does giving a coding agent a team's rules, plus a human approval gate, stop it from repeating mistakes that reviewers already rejected?

This harness runs 15 tasks against a small payments service, in four modes:

- **baseline**: a fresh session per task, with no memory and no gate.
- **cognitum**: a fresh session per task, plus an approval gate for high-risk changes and team rules from memory, saved as one plain memory per rule. Live runs can use [Cognitum](https://www.lamlab.ai/cognitum) as the memory.
- **cognition-skills**: the same, but the rules are saved as six [Cognitum Skills](deployments/acme-payments/skills/), each with a trigger, steps and checks.
- **cognition-small-skills**: the same wording again, split into [15 skills](deployments/acme-payments/skills-small/), one per rule.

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

| | Baseline | Plain memories | Six skills | 15 small skills |
|---|---:|---:|---:|---:|
| Needed rules returned | no memory | 9 of 18 | **13 of 18** | **13 of 18** |
| Other rules that came along | no memory | 14 | 25 | **0** |
| Tasks passed, per run | 8, 7, 8 of 15 | **14, 14, 14 of 15** | 13, 13, 13 of 15 | 12, 12, 12 of 15 |
| Repeat mistakes, all runs | 22/45 | **3/45** | 6/45 | 9/45 |
| Task 06, missing rollback | failed 3 of 3 | failed 3 of 3 | **passed 3 of 3** | **passed 3 of 3** |
| High-risk changes held, all runs | 0/15 | 15/15 | 15/15 | 15/15 |
| Verdict, every run | | Proceed | Modify | Modify |

**Finding more of the needed rules did not mean passing more tasks.** What mattered was which rules arrived, and when:

- Skills fixed task 06. Cognitum returned the migration skill, and every migration then had a rollback. With plain memories it never returned that rule.
- Six skills broke tasks 14 and 15. Both need the feature-flag rule, and both got only the API endpoint skill.
- Small skills got tasks 02, 11 and 14 the right rule, but nothing came back for 07 and 13. Both times Cognitum listed the right skill first among its near misses without returning it, and both tasks failed in every run. The gate held 07. Task 13 is low risk, so it was applied.
- In all 30 skill lookups, no reply held more than one skill. Task 15 needs four rules, and it failed with both sets.
- Rules the task did not need sometimes helped later. In the other two memory modes, task 01 was also told the error format and wrote it into the code. With small skills it was not, so it made up its own format, and task 13 had nothing to copy. Task 01 still passed, because its checks do not cover the error format.

The small-skills split was decided before the lookups, and it is the only regrouping that was tried.

What to know before quoting it:

- This is one model, one small made-up repo and 15 tasks written for this harness. Three runs show the result is repeatable here, not that it holds elsewhere.
- Cognitum was asked once per task in each form. All three runs reuse those recorded answers, so they do not show how much its answers vary.
- A skill carries several rules, so its recall can rise without better matching. That is why the other rules are counted too.
- Both sets of skills were written after the tasks, by someone who had seen them, using only the rules and rejected PRs. How the rules are grouped affects the result.
- Cognitum cuts a plain memory to 200 characters and returns a skill in full.
- The skill runs were added later the same day. Their other columns are copied unchanged from the earlier runs.
- Cognitum flagged 8 of the 15 small skills as near-duplicates of the six. They were saved separately, after review.
- With plain memories, four of the gains (05, 07, 12, 14) came from rules Cognitum returned for that task. For 13 and part of 15 it did not return the error-format rule; the agent copied the format from code it wrote in task 01, when Cognitum had returned it.
- The gate held task 06 every time, whether or not the rollback was there.
- Two checker bugs were fixed after the first three runs, and those were re-scored from the saved patches. Each had failed correct code in run 3, one in each mode (baseline 04, cognitum 07). Before the fix, run 3 scored 7 and 13, and its verdict was Modify instead of Proceed.
- A third checker bug was fixed after the small-skills runs. It failed correct code in run 3 (task 08) because the auth wrapper was named `requireToken`. Every saved run was re-scored, and only that result changed: run 3 went from 11 to 12.

## What Cognitum returned

```
npm run recall
```

This compares Cognitum's real, recorded answers, for plain memories and both sets of skills, with the rules each task needs, and writes `recall.md`. It is free: no model and no network. Read the limits in that report before quoting it.

## Run it live

The same model does the work in both modes. Only the three Cognitum modes get memory and the gate.

| Variable | Use |
|---|---|
| `ANTHROPIC_API_KEY` | Runs the coding agent through the paid API. Not needed with Claude Code, below. |
| `ANTHROPIC_MODEL` | Changes the model. Default: `claude-opus-5-6` on the API, `sonnet` with Claude Code. |
| `COGNITION_API_KEY` | Your Cognitum key from https://www.lamlab.ai/start. Without it, live runs use the answers recorded in the deployment's `cognitum-*recording.json` files, and the scorecard says so. |

**No API key?** Use `npm run eval:claude` in place of `npm run eval`. It runs the tasks through your installed Claude Code (sign in once with `claude auth login`) and counts toward your plan's usage limits. Each call starts with no personal instructions, memory, skills or tools, so the baseline stays clean.

To query Cognitum live instead of using the recording:

1. Use a separate Cognitum workspace for the test, so Acme's made-up rules do not mix with real ones.
2. Run `npm run seed` to see the 17 rules, then `npm run seed confirm` to save them. This needs a key with write permission. Run it once: a second run saves them again.
3. Try two tasks with `npm run eval 01 06`, then run all 15 with `npm run eval`. A full run makes 60 model calls and sends each of the 15 task descriptions to Cognitum three times.

The skill modes read from their own projects, `acme-payments-skills` and `acme-payments-small-skills`. `npm run seed` does not save skills: Cognitum asks you to approve each one's full text, so save the files in `skills/` and `skills-small/` through its chat connector.

To add a skill mode to a run you already have, without running the other modes again:

```
npm run eval:claude cognition-skills
npm run eval:claude cognition-small-skills
```

For each task the harness calls `cognition_assist` and puts the saved rules it returns in the agent's prompt. Seeding includes two outdated rules along with their replacements, so tasks 11 and 12 also test whether Cognitum prefers the current one.

The recordings were made through Cognitum's chat connector. Calling Cognitum's API with a key, and the Anthropic API adapter, are tested against stubbed responses only.

## The approval gate

Each change moves through `Evidence -> Reasoning -> Approval -> Action`. The gate reads the diff itself to decide risk. Migrations, PII logging, auth, rate limits and dependencies are held: the patch is saved with the PR that explains the rule, and the repo is not touched.

```
npm run approve
npm run approve cognitum/06 "Jane Doe"
```

The first lists held changes; the second approves one. Approving applies the patch, records the approver in `traces.json` and refreshes the scorecard. If the code has changed since the patch was made, the gate refuses it.

Each mode works on its own copy of the target repo, in `.runs/<mode>`. The original in `deployments/` is never modified.

## Layout

| Path | What it is |
|---|---|
| `primitives/` | Reusable for any customer: runner, gate, evaluator, scorecard, memory, live agent |
| `deployments/acme-payments/rules.json` | Acme's rules, risk policy and rejected PRs |
| `deployments/acme-payments/skills/` | The same rules as six Cognitum Skills |
| `deployments/acme-payments/skills-small/` | The same wording as 15 skills, one per rule |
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
