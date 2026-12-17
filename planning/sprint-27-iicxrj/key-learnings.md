# Key Learnings – sprint-27-iicxrj

## Learning Records

### LEARN-001 – Count errors and warnings together when verifying
- Statement: A verification step that prints only one severity can report "clean" while the other has problems; check every severity and fail on any.
- Kind: process
- Derived from: OBS-002; BL-001, BL-018 (e645ad3)
- Applies when: using index validation or any validator with several severities as evidence
- Does not apply when: a severity is deliberately accepted and documented
- Recommended action: In validation scripts, combine `errors` and `warnings` and print each code.
- Confidence: high
- Tags: [validation, evidence]
- Supersedes: none

### LEARN-002 – Classify paths relative to the project root, not by substring
- Statement: A path containing `.worktrees` is not necessarily inside the project's worktrees; the project root can itself be a worktree.
- Kind: technical
- Derived from: OBS-002
- Applies when: code decides where a file lives from its path
- Does not apply when: paths are already relative to the project root
- Recommended action: Resolve both paths and compare with `startsWith(root + sep)`.
- Confidence: high
- Tags: [paths, worktrees, index]
- Supersedes: none

### LEARN-003 – Change protocol files last
- Statement: Implement and test everything the protocol will describe before editing `AGENTS-uncompressed.md`, so it is written and recompressed once.
- Kind: process
- Derived from: OBS-003, OBS-004
- Applies when: a sprint adds features and protocol text
- Does not apply when: the sprint only changes protocol text
- Recommended action: Put the protocol and recompression items after all feature items in the backlog's dependencies.
- Confidence: medium
- Tags: [protocol, ordering, compression]
- Supersedes: none

### LEARN-004 – Repository-data fixes must ride a sprint branch that merges
- Statement: Manifest or data fixes made on a side branch are lost if the branch is deleted unmerged.
- Kind: process
- Derived from: OBS-001
- Applies when: fixing planning data outside the current sprint
- Does not apply when: the fix is committed on main directly by the human
- Recommended action: Record such fixes as backlog items in the active sprint.
- Confidence: high
- Tags: [git, data, traceability]
- Supersedes: none
