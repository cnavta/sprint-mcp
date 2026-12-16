#!/usr/bin/env bash
# validate_deliverable.sh - sprint-25-96y05s (Concurrent Active Sprints, Phase 1)
#
# Validates: install, build, full test suite, and the sprint's repository-level
# acceptance criteria (index untracked, protocol text, config, AGENTS.md refs).
# Run from anywhere inside the checkout; exits non-zero on the first failure.

set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

step() { echo; echo "==> $1"; }
ok() { echo "    ✓ $1"; }
die() { echo "    ✗ $1" >&2; exit 1; }

PROTOCOL_FILES=(architecture.yaml AGENTS-uncompressed.md AGENTS.md CLAUDE.md)

step "Installing dependencies"
if [[ -f package-lock.json ]]; then
  npm ci --no-audit --no-fund
else
  # package-lock.json is gitignored in this repository, so a fresh checkout has none
  npm install --no-audit --no-fund
fi
ok "dependencies installed"

step "Building"
npm run build
ok "tsc build succeeded"

step "Running test suite"
npm test
ok "jest suite passed"

step "Sprint index is not tracked by git (S3c, BL-003)"
tracked="$(git ls-files planning | grep -E 'sprint-index.*\.(yaml|backup)$' || true)"
[[ -z "$tracked" ]] || die "sprint index files still tracked: $tracked"
for path in planning/sprint-index.yaml planning/sprint-index.yaml.backup planning/sprint-index.yaml.tmp planning/.sprint.lock; do
  git check-ignore -q "$path" || die "$path is not gitignored"
done
ok "index, backups, temp file, and lock file are untracked and ignored"

step "Concurrency configuration (BL-007)"
grep -Eq '^\s*maxActiveSprints:\s*3\s*$' planning/sprint-config.yaml || die "planning/sprint-config.yaml must set maxActiveSprints: 3"
ok "planning/sprint-config.yaml sets maxActiveSprints: 3"

step "architecture.yaml parses (BL-015)"
node -e "require('yaml').parse(require('fs').readFileSync('architecture.yaml','utf8'))" || die "architecture.yaml is not valid YAML"
ok "architecture.yaml is valid YAML"

step "No single-active-sprint rule remains (BL-015..BL-018)"
for f in "${PROTOCOL_FILES[@]}"; do
  if grep -Eqi 'only one sprint may be active|single active sprint' "$f"; then
    die "$f still describes the single-active-sprint rule"
  fi
done
ok "none of ${PROTOCOL_FILES[*]} describe the old rule"

step "Concurrent sprint rules present (BL-015..BL-018)"
for f in "${PROTOCOL_FILES[@]}"; do
  for token in S3a S3b S3c maxActiveSprints; do
    grep -q "$token" "$f" || die "$f is missing $token"
  done
done
for f in architecture.yaml AGENTS-uncompressed.md AGENTS.md; do
  grep -Eqi 'rebase' "$f" || die "$f is missing the rebase-before-handoff step"
done
ok "S3a/S3b/S3c, maxActiveSprints, and rebase step present"

step "AGENTS.md cites only existing reference files (BL-018)"
missing=""
while read -r ref; do
  [[ -z "$ref" ]] && continue
  [[ -e "$ref" ]] || missing+=" $ref"
done < <(grep -oE 'documentation/[A-Za-z0-9_./-]+' AGENTS.md | sed -E 's/[.,;:]+$//' | sort -u)
[[ -z "$missing" ]] || die "AGENTS.md cites missing files:$missing"
ok "all documentation/ references in AGENTS.md exist"

step "Local runtime and deployment"
echo "    - sprint-mcp is an npm-distributed stdio MCP server: no local runtime to start"
echo "      and no cloud deployment (architecture.yaml deployment.type = npm-package)."
echo "      Runtime behavior is covered by src/__tests__/integration/concurrent-sprints.test.ts."

echo
echo "✅ Validation complete: sprint-25-96y05s deliverables pass."
