# Retrospective – sprint-28-cv773z

## Outcome Summary

Backlog tooling shipped as planned. It consists of a configurable library, a CLI, two MCP tools, start-sprint and status integration, docs, and a protocol paragraph. All 15 items are done; tests went from 667 to 778. From BL-008 on, the sprint's own backlog was maintained with the tool.

## Observations

### OBS-001 – Measuring real files changed the design
The corpus analysis (242 backlogs, two repositories) showed that a whole-document rewrite reformats 40% of files and that 24% don't parse. Both findings changed the implementation: splice edits instead of re-serialization, and diagnostics instead of repair. Without the corpus, the first design would have passed every fixture test and damaged real files.

### OBS-002 – Dogfooding found nothing broken, and showed the minimal diffs
Using the CLI on this backlog for BL-008 onward produced diffs of only the edited values, history entry and timestamps. A trial on a copy of a BitBrat backlog did the same. It also found real inconsistencies: completed items whose dependency was still pending.

### OBS-003 – Exact behaviour comparisons made the refactor safe
Capturing `backlog:check` output for sprints 26, 27 and a deliberately broken copy *before* changing it, then comparing with `cmp`, proved BL-007 changed nothing for default backlogs.

### OBS-004 – Quoted messages drifted from the code
The quickstart and reference initially quoted two messages that did not match the code exactly ("Refused (nothing written)", "changed since it was read"). A grep caught it before commit.

### OBS-005 – Test environment leaked into a test
One MCP tool test expected "Which backlog?" but got the real repository's single active sprint, because sprint resolution reads more than the temp root. The behaviour is correct; the assertion was loosened and commented.

## Partnership Review

### PART-001 – Design decisions approved in one turn
D1–D7 were presented with recommendations and approved together, which let implementation run without interruptions.

### PART-002 – Human-only steps stayed with the human
The API key was exported in the human's shell; the agent checked only its length.

## Follow-up Candidates

### FOLLOW-001 – Several item lists per backlog (D7)
Phase-structured BitBrat backlogs can't be edited yet.

### FOLLOW-002 – backlog:check in CI
Check every backlog a PR changes.

### FOLLOW-003 – Guided YAML fixes
Most parse errors are unquoted values starting with a backtick or `@`; a dry-run fixer could propose quoting.

### FOLLOW-004 – Adopt the tooling in BitBratPlatform
Human decision; profile is documented.
