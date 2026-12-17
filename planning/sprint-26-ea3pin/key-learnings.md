# Key Learnings – sprint-26-ea3pin

## Learning Records

### LEARN-001 – Judge squash merges by content, not ancestry
- Statement: When a repository squash-merges and deletes merged branches, a branch is "merged" only if every file it changed since its merge-base has the same content in the merge commit; ancestry and "pushed to a remote" both give false answers.
- Kind: technical
- Derived from: OBS-001; BL-005 (56001e3), BL-019 (7214ef8)
- Applies when: deciding whether a branch or worktree can be removed or deleted in a squash-merge repository
- Does not apply when: the repository uses merge commits or rebase-merges that keep branch commits on main
- Recommended action: Use `checkMergedContent` from `src/common/sprint-merge-status.ts`; locate the merge commit as the first main commit that added the sprint's manifest.
- Confidence: high
- Tags: [git, squash-merge, cleanup]
- Supersedes: none

### LEARN-002 – Exercise git-facing tools read-only against the real repository
- Statement: After temp-repo tests pass, run git-facing tools from the sprint's `dist/` against the real main checkout in read-only mode before committing; real history exposes cases fixtures miss.
- Kind: process
- Derived from: OBS-002
- Applies when: code reads git history, branches, worktrees or the sprint index
- Does not apply when: the tool writes state (use a temp copy instead), or the code does not touch git
- Recommended action: `SPRINT_ROOT=<main checkout> node <worktree>/dist/...` for status and report tools; confirm `git status` in the main checkout is unchanged afterwards.
- Confidence: high
- Tags: [testing, git, real-data]
- Supersedes: none

### LEARN-003 – Grep the whole repository for old behavior text, and guard it in validation
- Statement: When behavior changes, the old description survives in tool descriptions, scripts' help, docs and configuration; find it with a repository-wide grep and add a validation check that fails if it returns.
- Kind: process
- Derived from: OBS-003
- Applies when: changing user-visible behavior or protocol rules
- Does not apply when: unknown
- Recommended action: grep for the old phrases (and tool argument descriptions in `src/index.ts`) before closing an item; add a `validate_deliverable.sh` check for the stale wording.
- Confidence: medium
- Tags: [documentation, protocol, validation]
- Supersedes: none

### LEARN-004 – Mark human-gated items blocked and keep going
- Statement: When an item needs a human action (a secret in their shell, a permission approval), mark it `blocked` with the exact action needed, continue with independent items, and raise it once at a natural stopping point.
- Kind: collaboration
- Derived from: OBS-005, PART-002
- Applies when: an item depends on credentials, approvals or decisions only the human can provide
- Does not apply when: every remaining item depends on the blocked one
- Recommended action: List key- or permission-dependent steps in the plan so the human can prepare them before execution.
- Confidence: medium
- Tags: [backlog, credentials, permissions]
- Supersedes: none
