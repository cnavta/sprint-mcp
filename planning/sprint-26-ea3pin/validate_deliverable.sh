#!/usr/bin/env bash
# validate_deliverable.sh - sprint-26-ea3pin (Concurrent Sprints Phase 2)
#
# Validates: install, build, full test suite, the key-free AGENTS.md check,
# and the sprint's repository-level acceptance criteria. Mirrors CI
# (.github/workflows/ci.yml) and adds repo checks. Needs no API key and never
# touches the real main checkout or sprint index (the tests use temp repos).
# Run from anywhere inside the checkout; exits non-zero on the first failure.

set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

step() { echo; echo "==> $1"; }
ok() { echo "    ✓ $1"; }
die() { echo "    ✗ $1" >&2; exit 1; }
yaml_ok() { node -e "require('yaml').parse(require('fs').readFileSync('$1','utf8'))" || die "$1 is not valid YAML"; }

step "Installing dependencies"
# package-lock.json is gitignored in this repository, so a fresh checkout has none
npm install --no-audit --no-fund
ok "dependencies installed"

step "Building"
npm run build
ok "tsc build succeeded"

step "Running test suite"
npm test
ok "jest suite passed"

step "AGENTS.md is up to date, checked without an API key (BL-012, BL-016)"
node dist/compression/check-cli.js || die "compress:check failed"
[[ -f config/agents-source.sha256 ]] || die "config/agents-source.sha256 missing"
ok "compress:check passed"

step "YAML files parse (BL-013, BL-015)"
for f in architecture.yaml .github/workflows/ci.yml planning/sprint-26-ea3pin/backlog.yaml planning/sprint-26-ea3pin/sprint-manifest.yaml documentation/reference/sprint-manifest-example.yaml; do
  yaml_ok "$f"
done
ok "architecture.yaml, CI workflow, backlog, manifest, manifest example parse"

step "CI workflow runs build, test, and compress:check without secrets (BL-013)"
for cmd in "npm run build" "npm test" "npm run compress:check"; do
  grep -q "run: $cmd" .github/workflows/ci.yml || die "ci.yml does not run '$cmd'"
done
! grep -qE '\$\{\{[[:space:]]*secrets\.' .github/workflows/ci.yml || die "ci.yml uses secrets"
ok "CI runs the same commands, no secrets"

step "Hot-file list is the same in architecture.yaml and the overlap module (BL-010)"
node --input-type=module -e "
  import { HOT_FILES } from './dist/common/sprint-overlap.js';
  import { readFileSync } from 'fs';
  import { parse } from 'yaml';
  const listed = parse(readFileSync('architecture.yaml', 'utf8')).llm_guidance.hot_file_policy.hot_files;
  if (JSON.stringify(listed) !== JSON.stringify([...HOT_FILES])) { console.error(listed, HOT_FILES); process.exit(1); }
" || die "hot-file lists differ"
ok "hot-file lists match"

step "npm scripts exist (BL-011, BL-012, BL-019)"
for script in compress:check changelog:compose sprint:branches; do
  node -e "process.exit(require('./package.json').scripts['$script'] ? 0 : 1)" || die "package.json is missing script $script"
done
grep -q '"minimatch"' package.json || die "minimatch is not a direct dependency (BL-008)"
ok "compress:check, changelog:compose, sprint:branches present; minimatch is a direct dependency"

step "Changelog fragment, not CHANGELOG.md (BL-011)"
[[ -f changelog.d/sprint-26-ea3pin.md ]] || die "changelog.d/sprint-26-ea3pin.md missing"
base="$(node -e "console.log(require('yaml').parse(require('fs').readFileSync('planning/sprint-26-ea3pin/sprint-manifest.yaml','utf8')).baseCommit)")"
if git cat-file -e "$base" 2>/dev/null; then
  git diff --quiet "$base" HEAD -- CHANGELOG.md || die "the sprint branch edits CHANGELOG.md; use changelog.d/"
  ok "fragment present; CHANGELOG.md unchanged since baseCommit ${base:0:7}"
else
  ok "fragment present (baseCommit not available; CHANGELOG.md check skipped)"
fi
node dist/scripts/changelog-compose-cli.js --dry-run >/dev/null || die "changelog:compose dry run failed"
git diff --quiet -- CHANGELOG.md changelog.d || die "changelog:compose --dry-run changed files"
ok "changelog:compose dry run works and changes nothing"

step "Protocol text covers Phase 2 (BL-002, BL-014, BL-015)"
grep -q '^## Cancelling a Sprint' AGENTS-uncompressed.md || die "AGENTS-uncompressed.md lacks 'Cancelling a Sprint'"
for f in AGENTS-uncompressed.md AGENTS.md; do
  for token in cancellationReason touches cleanup-sprint compress:check changelog.d; do
    grep -q "$token" "$f" || die "$f does not mention $token"
  done
done
for f in AGENTS-uncompressed.md AGENTS.md CLAUDE.md architecture.yaml; do
  if grep -Eqi 'only one sprint may be active|single active sprint|Orphaned worktrees detection' "$f"; then
    die "$f has stale single-sprint or orphaned-worktree text"
  fi
done
stale="$(grep -nE 'planning/active/' AGENTS-uncompressed.md CLAUDE.md architecture.yaml | grep -viE 'legacy|migrat|Moves all sprints|Creates `planning/active|before the unified worktree model' || true)"
[[ -z "$stale" ]] || die "non-legacy planning/active references remain: $stale"
ok "cancellation, touches, cleanup, compress:check, changelog fragments documented; no stale text"

step "User guide linked (BL-017)"
[[ -f documentation/getting-started/developers/running-sprints-in-parallel.md ]] || die "guide missing"
grep -q 'running-sprints-in-parallel.md' documentation/README.md || die "guide not linked from documentation/README.md"
ok "guide present and linked"

step "No secrets in the sprint's changes"
if git diff "${base:-HEAD~0}" HEAD 2>/dev/null | grep -E '^\+' | grep -qE 'sk-ant-[A-Za-z0-9_-]{10,}'; then
  die "an Anthropic API key appears in the sprint diff"
fi
ok "no API key in the diff"

step "Local runtime and deployment"
echo "    - sprint-mcp is a stdio MCP server; no long-running local runtime to start or stop"
echo "    - no deployment target; npm publication is a human release step"
ok "nothing to run"

echo
echo "✅ validate_deliverable.sh passed for sprint-26-ea3pin"
