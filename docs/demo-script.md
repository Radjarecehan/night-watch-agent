# Demo video script (≤ 3 minutes)

Record terminal + browser, 1080p, no secrets on screen.

1. **0:00–0:25 — The chore.** Show README crew table.
   "Dependency and tech-debt night watch. Three Omega agents:
   Watcher reads SonarQube and npm, Fixer hands safe fixes to Tirion,
   Reporter leaves the morning report."
2. **0:25–0:55 — Tirion builds.** Show Tirion session / `src/summary.mjs`
   and the Fixer calling `tirion --prompt` in `runs/night-watch.log`
   (`fixer: lodash 4.17.20 -> 4.18.1 via tirion`, `KEPT`).
3. **0:55–1:35 — Agents at work.** `npm run once` (or log tail):
   checkpoint lines, watcher scan with real SonarQube gate/issues,
   sample tests passed, gate read, morning report written.
   Open `runs/morning-report.md`.
4. **1:35–2:25 — Pull the plug.** `npm run pull-the-plug`:
   checkpoint on disk, SIGKILL, second process resumes from the
   checkpoint superstep, finished steps are not repeated.
   Show `runs/pull-the-plug.log`.
5. **2:25–3:00 — Proof it holds up.** SonarQube Cloud project page
   (quality gate on main), `runs/cycles.jsonl` showing the ≥6-hour
   unattended run with honest timestamps, and the morning report's
   "Needs a human" section. End on the repo URL.
