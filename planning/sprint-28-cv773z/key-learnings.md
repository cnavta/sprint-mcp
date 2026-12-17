# Key Learnings – sprint-28-cv773z

## Learning Records

### LEARN-001 – Test file-editing tools against the real corpus, not only fixtures
- Statement: Before choosing how a tool writes user-maintained files, run its edits read-only over the real files it will meet; fixtures miss formatting variety and invalid files.
- Kind: technical
- Derived from: OBS-001; BL-002, BL-003
- Applies when: building tools that modify hand-written YAML, Markdown or config
- Does not apply when: the tool owns the file format completely
- Recommended action: Keep an opt-in corpus test (env-var gated, read-only) and report the failure rate per strategy.
- Confidence: high
- Tags: [yaml, tooling, testing]
- Supersedes: none

### LEARN-002 – Splice edits preserve what serializers don't
- Statement: Replacing only the changed spans of the original text, then re-parsing and comparing data, keeps comments, quoting and layout that a parse-and-serialize round trip loses.
- Kind: technical
- Derived from: OBS-001, OBS-002; BL-002
- Applies when: editing YAML humans also edit
- Does not apply when: the whole document is generated
- Recommended action: Use `src/backlog/yaml-splice.ts` patterns; always verify the result by re-parsing.
- Confidence: high
- Tags: [yaml, editing]
- Supersedes: none

### LEARN-003 – Capture output before refactoring a checker
- Statement: Saving a checker's output on real inputs before a refactor and comparing byte-for-byte afterwards is cheap proof of no behaviour change.
- Kind: process
- Derived from: OBS-003; BL-007
- Applies when: moving existing commands onto new internals
- Does not apply when: the output is meant to change
- Recommended action: Include a broken input so error paths are compared too.
- Confidence: high
- Tags: [refactoring, verification]
- Supersedes: none

### LEARN-004 – Grep the code for every message a document quotes
- Statement: Docs that quote tool messages drift as wording is polished; check each quote against the source before committing.
- Kind: process
- Derived from: OBS-004; BL-012, BL-014
- Applies when: writing troubleshooting tables or quickstarts
- Does not apply when: messages are paraphrased, not quoted
- Recommended action: grep each quoted fragment in src/ as part of the doc item.
- Confidence: medium
- Tags: [documentation]
- Supersedes: none

### LEARN-005 – Avoid deep-equality helpers across Jest realms
- Statement: Under Jest, `structuredClone` output can come from another realm, so `util.isDeepStrictEqual` reports differences in equal data.
- Kind: technical
- Derived from: BL-002
- Applies when: comparing cloned plain data in Jest tests or code run by them
- Does not apply when: comparing primitives
- Recommended action: Use a structural comparison (`sameData`) and a JSON-safe clone for plain YAML data.
- Confidence: high
- Tags: [jest, testing]
- Supersedes: none
