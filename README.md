# Dependency & Tech-Debt Night Watch

A small team of Omega agents that takes the boring overnight chore:
watching dependencies and SonarQube issues, applying only safe fixes,
and leaving a morning report a human can trust.

Built for the WeMakeDevs **Night Shift** hackathon (17–23 Dec 2026):
build it with **Tirion**, run it on **Omega**.

- SonarQube Cloud: https://sonarcloud.io/project/overview?id=Radjarecehan_night-watch-agent
- Repo: https://github.com/Radjarecehan/night-watch-agent

## The crew (3 Omega agents)

| Agent | Job |
| --- | --- |
| **Watcher** | Each cycle, reads open SonarQube issues + quality gate from the SonarQube Cloud API and checks `sample-app` dependencies against the npm registry. Builds a prioritised queue. |
| **Fixer** | Takes the first safe task (patch/minor dependency bump) and hands it to **Tirion** headlessly (`tirion --prompt`). The change is kept only if the sample tests pass **and** the SonarQube quality gate on `main` is not red (`ERROR`); otherwise the file is rolled back and the rollback is logged. Major bumps are never auto-applied. |
| **Reporter** | Writes `runs/morning-report.md`: what was fixed, what was rolled back, and what needs a human. |

The workflow is an Omega `defineWorkflow` graph
(`scan → watcher → fix → fixer → verify → reporter`) run by
`AgentWorkflowRunner`. After every superstep the checkpoint is written
atomically to `state/checkpoint.json`.

## Pull the plug

Kill the process mid-cycle and start it again: the unfinished checkpoint
is resumed, finished steps are not repeated, and each tool re-reads the
real world (SonarQube / npm / disk) instead of trusting memory.

```bash
npm run pull-the-plug   # SIGKILL mid-cycle, restart, resume; evidence in runs/pull-the-plug.log
```

## Run it

Requires Node.js ≥ 22.18.

```bash
npm install
cp .env.example .env    # fill in your model provider; never commit secrets

npm run once            # one cycle now
npm start               # unattended run: a cycle every 30 min for 6.5 hours
npm test                # unit tests
```

Logs are timestamped and append-only:

- `runs/night-watch.log` — every step, checkpoint, fix and rollback
- `runs/cycles.jsonl` — one JSON record per finished cycle
- `runs/morning-report.md` — the handover report
- `state/checkpoint.json`, `state/run-state.json` — crash-safe state

Interval and duration are configurable:
`NIGHT_WATCH_INTERVAL_MINUTES`, `NIGHT_WATCH_DURATION_HOURS`.

## Model provider

Omega agents use an OpenAI-compatible chat-completions endpoint
(`OMEGA_MODEL_BASE_URL`, `OMEGA_MODEL`, `OMEGA_MODEL_API_KEY`).
This entry runs on **FreeModel** (`gpt-6-luna`). With no key configured,
the workflow falls back to a deterministic scripted responder and says
so in the log and morning report — it never pretends a model ran.

Tirion uses the same provider. In this environment Tirion is configured
with a custom OpenAI-compatible profile pointing at FreeModel, and the
Fixer calls it headlessly when `TIRION_ENABLED=1`. When Tirion is not
configured, the identical one-line version bump is applied
deterministically and the log/report label the method honestly
(`deterministic-bump-tirion-not-configured`).

## Honest notes / limits

- The SonarQube gate check reads the gate of the last analysis on
  `main` through the public API. A local change is only analysed by
  SonarQube after it is pushed; the night watch therefore keeps a
  change locally only while tests pass and the gate is not red, and
  the morning report shows the gate status it actually read
  (`OK`, `ERROR`, or `NONE` when the last analysis had no gate
  conditions — `NONE` is reported as-is, never dressed up as a pass).
- `sample-app` pins `lodash` old on purpose so the Watcher has a real,
  safe patch bump to find. The sample tests are pure functions; they
  do not need lodash installed.
- One failed cycle (model or network hiccup) is logged and the night
  continues; it does not end the run.

## Tools used to build this

- **Tirion** (Sonar's coding agent, CLI 0.5.0.983) — built
  `src/summary.mjs` and wired it into `src/workflow.mjs`
  (session `sess_d25a932854d4b7c2`), and is the Fixer's headless
  coding agent at runtime.
- **Omega** (`@future-agi/omega-core` 1.5.0) — agent workflow,
  checkpointing and resume.
- **SonarQube Cloud** — issues, measures and quality gate.
- **Muse (Muse Spark)** — assisted scaffolding of the remaining
  modules, tests and this README, and operated the build/run.
- **FreeModel** — free OpenAI-compatible model provider for both
  Tirion and Omega (`gpt-6-luna`).

## License

MIT
