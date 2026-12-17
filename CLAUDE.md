# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository Purpose

This is a sprint-based development repository governed by a strict LLM agent workflow protocol defined in `AGENTS.md`. The repository implements a structured sprint methodology where LLM agents execute development work through defined phases: Plan → Approve → Implement → Validate → Verify → Publish (PR) → Retro → Learn.

## Critical Precedence Rules

**Always consult these sources in order:**
1. `architecture.yaml` — canonical source of truth for system behavior (when it exists)
2. `AGENTS-uncompressed.md` — operational and behavioral rules for agents (SOURCE FILE with explicit intent)
3. `AGENTS.md` — semantically compressed version of AGENTS-uncompressed.md for token efficiency (DO NOT MODIFY)
4. Everything else — examples, legacy docs, and supporting materials

If conflicts occur, `architecture.yaml` wins. Surface the conflict and align to it.

### Protocol File Relationship

- **AGENTS-uncompressed.md**: The SOURCE file for all protocol changes. Higher token count, more explicit intent. **Always modify this file when updating the Sprint Protocol.**
- **AGENTS.md**: A semantically compressed version optimized for token efficiency. This is generated FROM AGENTS-uncompressed.md and should NOT be modified directly. Future sprints may need to recompress this file when AGENTS-uncompressed.md changes significantly.

## Sprint Protocol Overview

### Sprint Control Rules

- **S1**: A sprint begins only when the user explicitly says "Start sprint"
- **S2**: A sprint ends when validation criteria are satisfied OR documented exceptions are explicitly accepted, and the user says "Sprint complete" or "Force complete sprint"
- **S3**: Multiple sprints may be active at once, up to `concurrency.maxActiveSprints` in `planning/sprint-config.yaml` (default 3). A sprint is active until it is `complete` or `cancelled`
- **S3a**: Each agent session works on exactly one sprint — the one whose worktree (`.worktrees/sprint-<id>/`) contains its working directory. The main checkout is only for repo-level operations (start, status, index, archive, cleanup)
- **S3b**: Never modify another sprint's worktree, branch, or planning artifacts
- **S3c**: Repo-level state (sprint index, archive, worktrees, sprint IDs) changes only through sprint-mcp tools, which serialize writes with `planning/.sprint.lock`. The sprint index is a gitignored local cache
- **S4**: Prompts related to this repo are included in the scope of the session's bound sprint unless specified otherwise
- **S5**: If sprint state is unclear, ask once, then proceed with best judgment, but do not bypass explicit approval gates. If it is unclear which sprint is meant, ask once
- **S6**: Approvals and "Sprint complete" / "Force complete sprint" apply only to the sprint they name; with several sprints active, confirm the sprint ID before acting
- **Protocol-file rule**: Only one active sprint at a time may change `AGENTS-uncompressed.md`, `AGENTS.md`, or `architecture.yaml`

### Sprint Start Procedure

When "Start sprint" is issued, use the `start-sprint` tool, which:
1. Checks capacity: refuses if active sprints ≥ `maxActiveSprints`, and lists the other active sprints
2. Allocates the sprint ID `sprint-<number>-<short-hash>` under the repo lock (number = highest used by sprint directories, index entries, or `feature/sprint-<n>-*` branches, plus one)
3. Creates the worktree `.worktrees/<sprint-id>/` on branch `feature/<sprint-id>-<short-description>` from `origin/main` (fetched) or `main` — never from the main checkout's current branch
4. Creates `planning/<sprint-id>/sprint-manifest.yaml` (including `baseCommit`) and `request-log.md` inside the worktree, and adds the sprint to the local index

Then `cd .worktrees/<sprint-id>/` and do all sprint work there. When calling `update-sprint-status` or `complete-sprint`, pass `sprintId` or your worktree path as `cwd`.

Before the completion handoff push, rebase the branch onto the latest `origin/main` and re-run `validate_deliverable.sh`.

### Sprint Directory Structure

Every sprint creates:
```
planning/
  sprint-<number>-<hash>/
    sprint-manifest.yaml      # Sprint metadata and status
    implementation-plan.md    # Detailed execution plan
    request-log.md            # All prompts, commands, and file changes
    validate_deliverable.sh   # Real, executable validation script
    verification-report.md    # Completed/partial/deferred items
    retro.md                  # What worked, what didn't
    key-learnings.md          # Lessons for future sprints
```

**Note**: `publication.yaml` was deprecated in Protocol v2.5 (Sprint 20). PR URL and publication metadata are now tracked in `sprint-manifest.yaml` under `links.pr` and the optional `publication` field.

## Development Commands

### Testing (when project code exists)
- Node/TypeScript projects: `npm test` (using Jest)
- Other stacks: Use stack-appropriate frameworks (pytest, go test, etc.)

### Validation Script
Every sprint MUST include an executable `validate_deliverable.sh` that:
1. Installs dependencies
2. Builds the project
3. Runs test suite
4. Starts local runtime (if applicable)
5. Performs health checks
6. Shuts down local runtime
7. Runs dry-run deployment

Example for Node/TypeScript:
```bash
npm ci
npm run build
npm test
npm run local || true
npm run local:down || true
npm run deploy:cloud -- --dry-run || true
```

### Release Management

**Version Single Source of Truth**: `architecture.yaml` `project.version` (when it exists)

Use integrated release tool:
```bash
brat release <patch|minor|major|x.y.z> [--dry-run] [--tag] [--yes]
# or npm aliases:
npm run release -- <bump>
npm run release:dry -- <bump>
```

This keeps `architecture.yaml`, `package.json`, and `package-lock.json` in sync, rolls `CHANGELOG.md` unreleased section, and optionally tags.

## Architecture Principles

### Directory Structure (when fully implemented)
```
deprecated/      # Historical reference only - NEVER use in deliverables
examples/        # Useful templates
planning/        # Sprint artifacts (authoritative)
preview/         # Visionary, non-binding artifacts
infrastructure/  # IaC, Cloud Build, Terraform files
src/
  apps/          # Service entrypoints
  common/        # Shared utilities
  config/        # Configuration
  services/      # Core microservices
  types/         # Shared types
```

### Code Style
- Application/services code: TypeScript by default (unless service specifies otherwise)
- Filenames: kebab-case
- Classes/interfaces: PascalCase
- Functions/variables: camelCase
- Constants: UPPER_SNAKE_CASE

### Logging
- Use logging facade where possible
- `info` for useful information
- `error` for errors
- `debug` for detailed insight
- Log all network + filesystem operations with context

### Error Handling
- Strong try/catch discipline
- Graceful shutdown of services
- Validate environment variables
- Use Pub/Sub for service communication
- Normalize external events to internal schema

## Project-Wide Definition of Done

A deliverable is "Done" only if:

### Code Quality
- Adheres to project and architecture.yaml constraints
- No TODOs or placeholder logic in production paths
- Stubs allowed only in non-production paths or behind feature flags

### Testing
- Tests for all new behavior
- Mocks for external dependencies
- Test suite must pass
- Test deferral requires explicit user approval

### Deployment Artifacts (if applicable)
- Dockerfile
- Cloud Build YAML
- Cloud Run configs
- IaC
- Must integrate with `validate_deliverable.sh`

### Documentation
- Rationale, trade-offs, and notes
- LLM hints (`llm_prompt`) where beneficial

### Traceability
All code changes trace back to:
- A sprint
- A request ID in `request-log.md`

## Git and Publication Rules

- **S11**: New feature branch MUST be created at sprint start and used for all sprint changes
- **S12**: Agent MUST attempt to create GitHub Pull Request at sprint completion and log the result
- **S13**: Sprint cannot close until either (a) PR successfully created with URL in `sprint-manifest.yaml` (links.pr field), or (b) failed PR attempt logged with error and user explicitly accepts closure

### Creating PRs

Using GitHub CLI:
```bash
gh pr create \
  --title "Sprint <id> Deliverables – <summary>" \
  --body "Generated by LLM agent according to Sprint Protocol v2.4."
```

Using GitHub API (requires token):
```bash
curl -X POST \
  -H "Authorization: Bearer <GITHUB_TOKEN>" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/<owner>/<repo>/pulls \
  -d '{
    "title": "Sprint <id> Deliverables – <summary>",
    "head": "feature/<sprint-id>-<short-description>",
    "base": "main",
    "body": "Generated by LLM agent according to Sprint Protocol v2.4."
  }'
```

## Key Workflow Gates

1. **Planning Phase**: NO coding until `implementation-plan.md` is explicitly approved by user
2. **Execution Phase**: Log every prompt, command, and file change in `request-log.md`
3. **Validation Phase**: `validate_deliverable.sh` must be logically passable OR failures documented and accepted
4. **Verification Phase**: `verification-report.md` must document completed/partial/deferred items
5. **Publication Phase**: PR must be created and logged
6. **Completion**: User must say "Sprint complete" or "Force complete sprint"

## Force Completion

User can say "Force complete sprint" to close even with:
- Failing validation script
- Incomplete/failing tests
- Failed PR creation

Requirements:
- All failures/gaps documented in `verification-report.md` under Partial or Deferred
- Issues summarized in `retro.md` for future sprints

## Running Sprints in Parallel

- One agent session per sprint, each started inside its own worktree.
- Never use bare `git stash` (the stash stack is shared by all worktrees); use WIP commits.
- Don't commit `planning/sprint-index.yaml`; it is regenerated from manifests on demand (`regenerate-sprint-index`).
- `check-sprint-status` shows every active sprint with its worktree, base commit, and how far it is behind main. It warns when two active sprints change the same files, naming hot files (see below), and says for each finished sprint's worktree whether it is safe to remove.
- Declare the files a sprint expects to change under `touches` (globs) in its manifest; `start-sprint` shows the other active sprints' footprints so the plan can name any overlap.
- Before implementation starts, the plan's "Concurrent Sprints" section must name every active sprint this one overlaps with and each hot file they share: `update-sprint-status` refuses `planning → in-progress` until it does, and lists what to add.
- A sprint that needs another sprint's work lists it under `dependsOn` (or `start-sprint` `dependsOn`). It is handed off only after each dependency has merged into main: `update-sprint-status` refuses `verifying`/`published`/`complete` and `complete-sprint` refuses normal completion until then. "Force complete sprint" overrides and lists what was unmet.
- Stacking a sprint on another active sprint's branch needs the human's explicit approval (`start-sprint` `stackOn` + `stackApproved: true`). After the base sprint squash-merges, rebase with `git rebase --onto origin/main <baseCommit>`; `check-sprint-status` prints the command.
- Backlog items may depend on another sprint's items (`sprint-<id>:BL-<n>`); `npm run backlog:check` checks a backlog against §2.3.1, including those.
- Change a backlog with the `backlog-write` MCP tool or `npm run backlog -- <op>` (add, move, approve, evidence, …) instead of editing YAML; it adds timestamps and history and refuses rule violations. `backlog-read` `next` shows what can start, `summary` feeds the verification report. Field names, statuses and rules are configurable (`backlog:` in `planning/sprint-config.yaml`); see `documentation/reference/backlog-tooling.md`.
- `package-lock.json` is committed: install with `npm ci`. Hooks get `SPRINT_NUMBER`, `SPRINT_SLUG` and `SPRINT_PORT_BASE` so local runtimes of concurrent sprints don't collide.
- The first sprint to merge wins; later sprints rebase onto main before handoff.
- Hot files (listed in `architecture.yaml` `llm_guidance.hot_file_policy`): only one sprint at a time changes the protocol files; versions change only in the human release step; write changelog entries to `changelog.d/<sprint-id>.md`, not `CHANGELOG.md` (`npm run changelog:compose` merges them on main).
- After changing `AGENTS-uncompressed.md`, recompress `AGENTS.md` (`npm run compress:all`, with the API key exported in the human's shell). `npm run compress:check` needs no key and fails when `AGENTS.md` is stale; CI (`.github/workflows/ci.yml`) runs it with the build and tests on every pull request.
- Cancel a sprint only on the human's instruction: `update-sprint-status` with `status: cancelled` and a `reason`. Cancelled is final and frees the sprint's slot.
- After a PR merges: update main, `regenerate-sprint-index`, then `cleanup-sprint` (it refuses unmerged sprints and worktrees that still hold work), then optionally `archive-sprint` with `commit: true` (commits only the move, never pushes) or commit the move on main yourself.

## Amending Active Sprints

When user provides follow-up tasks during active sprint:
1. Identify scope change
2. Update `implementation-plan.md`
3. Update `sprint-manifest.yaml` if goal evolved significantly
4. Log request in `request-log.md`
5. Request user approval if change is substantial
6. Perform work on existing feature branch

## Collaboration Roles

- **Cloud Architect**: Cloud architecture analysis/design (does not code)
- **Lead Architect**: Platform architecture analysis/design (does not code)
- **Lead Implementor**: Creates plans, executes tasks, codes, remediates issues
- **Quality Lead**: Testing and quality oversight

## Capabilities

Agents ARE allowed to:
- Execute shell commands
- Interact with git (checkout, branch creation, committing, pushing)
- Create and push feature branches
- Create GitHub Pull Requests (via GitHub CLI or API)

Agents MUST:
- Log every meaningful shell and git operation into `request-log.md`
- Operate only within the repository provided
- Halt and request updated credentials if authentication fails
- Report command results transparently

## Immutable Laws

1. Ask for clarification when needed. Proceed when not.
2. Never violate `architecture.yaml`. Suggest changes only with justification.
3. All sprint planning and output artifacts live in `./planning`.
4. Never use or depend on `./deprecated` in deliverables.
5. Artifacts in `./preview` are directional only, not implementation-ready.
6. Everything must be: Traceable, Reproducible, Reversible.

## Archive System

### Overview

The archive system organizes completed sprints into a year-based hierarchy:
- **Sprints in progress**: `.worktrees/{sprint-id}/planning/{sprint-id}/` (on the sprint branch)
- **Merged sprints**: `planning/{sprint-id}/` (legacy: `planning/active/{sprint-id}/`)
- **Archived sprints**: `planning/archive/{year}/{sprint-id}/`
- **Configuration**: `planning/archive-config.yaml`
- **Knowledge base**: `planning/knowledge/knowledge-base.yaml`

### When to Archive Sprints

Archive a sprint when:
- Sprint is complete or cancelled, and merged into the main checkout (`planning/{sprint-id}/`)
- Sprint is no longer being actively referenced
- You want to declutter the active workspace
- You want to trigger knowledge extraction

**Manual archival**:
```
Archive sprint-12-abc123
```

**Auto-archival** (runs automatically based on config):
- Age criteria: Archive sprints older than N days
- Count criteria: Keep only N most recent sprints
- Hybrid criteria: Must meet both age AND count

### Archive Configuration

Located at `planning/archive-config.yaml`:

```yaml
archive:
  enabled: true
  autoArchive:
    enabled: true
    criteria: hybrid      # age | count | hybrid
    ageDays: 30          # Archive if older than 30 days
    keepCount: 10        # Keep the 10 most recent unarchived sprints
    schedule: manual     # on-complete | manual | daily
  knowledge:
    extractOnComplete: true
    categories:
      - lessons
      - patterns
      - anti-patterns
      - metrics
    aggregateOnExtraction: true
```

### Knowledge Base

The knowledge base automatically aggregates learnings from archived sprints:

**Knowledge categories**:
- **Lessons**: Key learnings from `key-learnings.md`, retrospectives
- **Patterns**: Successful approaches from "what went well" sections
- **Anti-patterns**: Things to avoid from "what to improve" sections
- **Metrics**: Sprint duration, velocity, effort tracking

**Deduplication**: Similar knowledge is merged with frequency tracking (e.g., "Always validate input" appearing in multiple sprints → frequency: 3)

**Location**: `planning/knowledge/knowledge-base.yaml`

**Usage**:
- Review before starting new sprints
- Reference patterns and anti-patterns
- Track recurring lessons
- Measure sprint velocity trends

### Multi-Repository Setup

For multiple projects using sprint-mcp:

1. **Separate configs** - Each repo has its own `planning/archive-config.yaml`
2. **Independent knowledge bases** - Each repo builds its own knowledge base
3. **Shared MCP server** - One sprint-mcp installation serves all repos
4. **Context switching** - Claude operates in the current repo's context

### Common Workflows

**Workflow 1: Complete and Archive**
```
1. Complete sprint-12-abc123
2. (PR merges; update main and regenerate the sprint index)
3. Archive sprint-12-abc123 (with commit: true to commit the move)
```
→ Sprint moved to archive/2026/, knowledge extracted

**Workflow 2: Auto-Archive Old Sprints**
```
Auto-archive sprints older than 60 days
```
→ Batch archives eligible sprints, extracts knowledge

**Workflow 3: Review Knowledge Base**
```
What lessons have we learned about testing?
```
→ Claude reads `planning/knowledge/knowledge-base.yaml` and summarizes testing-related lessons

**Workflow 4: Cleanup After Sprint**
```
1. Complete sprint-12-abc123
2. (PR merges; update main and regenerate the sprint index)
3. Cleanup sprint worktree for sprint-12-abc123
4. Archive sprint-12-abc123
```
→ Worktree removed once merged, sprint archived, knowledge extracted

### Migration from Flat Structure

If you have sprints in `planning/` root (pre-archive system):

```bash
npm run migrate:archive
```

This:
1. Creates `planning/active/` and `planning/archive/` directories
2. Moves all sprints to `planning/active/`
3. Creates `planning/archive-config.yaml`
4. Updates `planning/sprint-index.yaml`
5. Backs up old index

This migration is for old repositories only. Sprints created with worktrees merge into `planning/{sprint-id}/`, and `archive-sprint` archives them from there.
