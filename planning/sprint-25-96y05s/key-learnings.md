# Key Learnings – sprint-25-96y05s

## Learning Records
### LEARN-001 – Keep derived caches out of git when branches run in parallel
- Statement: A file computed from other versioned files should be gitignored and regenerated on demand when several branches can change its inputs, because every branch otherwise conflicts on it.
- Kind: architecture
- Derived from: OBS-001; commit 174d01c
- Applies when: Several branches or worktrees are active and the file can be rebuilt from versioned sources.
- Does not apply when: The file is costly or impossible to rebuild, or consumers need it without running tooling.
- Recommended action: Untrack the cache, regenerate it when it is missing, and serialize writes with a lock.
- Confidence: high
- Tags: [concurrency, git, sprint-index]
- Supersedes: none

### LEARN-002 – MCP tools must not infer caller context from process.cwd()
- Statement: A stdio MCP server's working directory is where it was launched, so tools that act on "the current sprint" need a caller-supplied `cwd` or explicit ID, and must refuse when the target is ambiguous.
- Kind: technical
- Derived from: OBS-002; commit 6f6fc50
- Applies when: One server instance serves sessions working in different directories or worktrees.
- Does not apply when: The server is launched per working directory.
- Recommended action: Accept optional `cwd`/ID arguments. Resolve in a fixed order and list the candidates when inference fails.
- Confidence: high
- Tags: [mcp, worktrees, tool-design]
- Supersedes: none

### LEARN-003 – LLM-generated references must be limited to files that exist
- Statement: When an LLM rewrites a document to point at other files, give it the list of existing files and validate every cited path, because otherwise it invents plausible file names.
- Kind: tooling
- Derived from: OBS-003; commit a78a613
- Applies when: Generated text cites repository paths, templates, or URLs.
- Does not apply when: The output contains no references.
- Recommended action: Pass an allowlist into the prompt and fail validation on any missing path.
- Confidence: high
- Tags: [compression, llm-output-validation, agents-md]
- Supersedes: none

### LEARN-004 – Validate that protocol files parse
- Statement: The highest-precedence configuration file can be silently invalid unless validation parses it.
- Kind: process
- Derived from: OBS-004
- Applies when: A sprint depends on a structured protocol or config file.
- Does not apply when: The file is already parsed by the build or tests.
- Recommended action: Include a parse check for architecture.yaml in every sprint's validate_deliverable.sh.
- Confidence: medium
- Tags: [validation, architecture-yaml]
- Supersedes: none
