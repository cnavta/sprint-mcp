#!/usr/bin/env bash
# validate_deliverable.sh - sprint-27-iicxrj (Sprint Dependencies and Post-Merge Hygiene)
#
# Validates: install from the committed lockfile, build, full test suite, the
# key-free AGENTS.md check, the backlog contract, and the sprint's
# repository-level acceptance criteria. Mirrors CI (.github/workflows/ci.yml)
# and adds repo checks. Needs no API key and never touches the real main
# checkout (tests use temp repos; the index check writes only this checkout's
# gitignored planning/sprint-index.yaml).
# Run from anywhere inside the checkout; exits non-zero on the first failure.

set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
SPRINT=sprint-27-iicxrj
PLAN="planning/$SPRINT"

step() { echo; echo "==> $1"; }
ok() { echo "    ✓ $1"; }
die() { echo "    ✗ $1" >&2; exit 1; }
yaml_ok() { node -e "require('yaml').parse(require('fs').readFileSync('$1','utf8'))" || die "$1 is not valid YAML"; }

step "Installing dependencies from the committed lockfile (BL-003)"
git ls-files --error-unmatch package-lock.json >/dev/null 2>&1 || die "package-lock.json is not committed"
npm ci --no-audit --no-fund
ok "npm ci succeeded"

step "Building"
npm run build
ok "tsc build succeeded"

step "Running test suite"
npm test
ok "jest suite passed"

step "AGENTS.md is up to date, checked without an API key (BL-014)"
node dist/compression/check-cli.js || die "compress:check failed"
ok "compress:check passed"

step "Backlog follows the contract (BL-011)"
node dist/scripts/backlog-check-cli.js "$PLAN/backlog.yaml" || die "backlog:check failed"
ok "backlog:check passed"

step "YAML files parse"
for f in architecture.yaml .github/workflows/ci.yml "$PLAN/backlog.yaml" "$PLAN/sprint-manifest.yaml" documentation/reference/sprint-manifest-example.yaml; do
  yaml_ok "$f"
done
ok "architecture.yaml, CI workflow, backlog, manifest, manifest example parse"

step "CI installs with npm ci and runs build, test, compress:check without secrets (BL-003)"
for cmd in "npm ci" "npm run build" "npm test" "npm run compress:check"; do
  grep -q "run: $cmd" .github/workflows/ci.yml || die "ci.yml does not run '$cmd'"
done
! grep -q 'run: npm install' .github/workflows/ci.yml || die "ci.yml still uses npm install"
! grep -qE '\$\{\{[[:space:]]*secrets\.' .github/workflows/ci.yml || die "ci.yml uses secrets"
ok "CI uses npm ci, same commands, no secrets"

step "Hot-file list is the same in architecture.yaml and the overlap module"
node --input-type=module -e "
  import { HOT_FILES } from './dist/common/sprint-overlap.js';
  import { readFileSync } from 'fs';
  import { parse } from 'yaml';
  const listed = parse(readFileSync('architecture.yaml', 'utf8')).llm_guidance.hot_file_policy.hot_files;
  if (JSON.stringify(listed) !== JSON.stringify([...HOT_FILES])) { console.error(listed, HOT_FILES); process.exit(1); }
" || die "hot-file lists differ"
ok "hot-file lists match"

step "npm scripts exist"
for script in compress:check changelog:compose sprint:branches backlog:check; do
  node -e "process.exit(require('./package.json').scripts['$script'] ? 0 : 1)" || die "package.json is missing script $script"
done
ok "compress:check, changelog:compose, sprint:branches, backlog:check present"

step "Lost manifest fixes restored; index validation clean (BL-001)"
node -e "
  const y = require('yaml'), fs = require('fs');
  const m = (p) => y.parse(fs.readFileSync(p, 'utf8'));
  const s18 = m('planning/sprint-18-y4v2xi/sprint-manifest.yaml');
  if (s18.status !== 'complete' || !s18.completedAt || s18.completionMode !== 'normal') process.exit(1);
  if (!m('planning/archive/2026/sprint-1-a9f3c2/sprint-manifest.yaml').completedAt) process.exit(2);
  if (!m('planning/archive/2026/sprint-2-b7e4d1/sprint-manifest.yaml').completedAt) process.exit(3);
  const s21 = m('planning/sprint-21-0oh8mw/sprint-manifest.yaml');
  if (s21.completionMode !== 'forced' || 'completion_mode' in s21) process.exit(4);
" || die "manifest fixes for sprints 1, 2, 18, 21 are not in place"
SPRINT_ROOT="$ROOT" LOG_LEVEL=error node --input-type=module -e "
  import { regenerateSprintIndex } from './dist/common/sprint-index-manager.js';
  import { validateSprintIndex } from './dist/common/sprint-index-validator.js';
  await regenerateSprintIndex();
  const r = await validateSprintIndex();
  const issues = [...r.errors, ...r.warnings].map((i) => i.code + ': ' + i.message);
  if (issues.length) { console.error(issues.join('\n')); process.exit(1); }
" >/dev/null || die "index validation over this checkout reports issues"
ok "sprint 18 complete; sprints 1, 2, 21 fixed; index validation 0 errors, 0 warnings"

step "Changelog: sprint 26 composed, sprint 27 fragment pending (BL-004)"
[[ ! -f changelog.d/sprint-26-ea3pin.md ]] || die "sprint 26 fragment still present"
grep -q 'compress:check`: an `AGENTS.md` freshness check' CHANGELOG.md || die "sprint 26 entries missing from CHANGELOG.md"
[[ -f "changelog.d/$SPRINT.md" ]] || die "changelog.d/$SPRINT.md missing"
node dist/scripts/changelog-compose-cli.js --dry-run >/dev/null || die "changelog:compose dry run failed"
git diff --quiet -- CHANGELOG.md changelog.d || die "changelog:compose --dry-run changed files"
node -e "if (require('./package.json').version !== '0.1.0') process.exit(1)" || die "package.json version changed"
ok "composed; fragment present; dry run changes nothing; version unchanged"

step "complete-sprint no longer suggests git worktree remove (BL-002)"
! grep -q 'Optionally clean up worktree: `git worktree remove' src/tools/complete-sprint.ts || die "old next step still present"
ok "next steps use cleanup-sprint"

step "Protocol text covers dependencies, stacking, acknowledgement, archive commit (BL-013, BL-014)"
for f in AGENTS-uncompressed.md AGENTS.md; do
  for token in dependsOn stackApproved 'rebase --onto' SPRINT_PORT_BASE backlog:check 'commit: true' 'npm ci'; do
    grep -q -- "$token" "$f" || die "$f does not mention $token"
  done
done
grep -q '^### Sprint Dependencies and Stacked Sprints' AGENTS-uncompressed.md || die "missing 'Sprint Dependencies and Stacked Sprints' subsection"
for token in dependsOn stackApproved backlog:check 'commit: true'; do
  grep -q -- "$token" CLAUDE.md || die "CLAUDE.md does not mention $token"
  grep -q -- "$token" architecture.yaml || [[ "$token" == "stackApproved" || "$token" == "commit: true" ]] || die "architecture.yaml does not mention $token"
done
for f in architecture.yaml CLAUDE.md .github/workflows/ci.yml; do
  ! grep -q 'package-lock.json is not committed' "$f" || die "$f still says the lockfile is not committed"
done
ok "protocol, AGENTS.md, CLAUDE.md, architecture.yaml updated; no stale lockfile text"

step "Docs (BL-015)"
guide=documentation/getting-started/developers/running-sprints-in-parallel.md
for token in dependsOn stackApproved 'rebase --onto' 'commit: true' backlog:check; do
  grep -q -- "$token" "$guide" || die "guide does not mention $token"
done
[[ -f "$PLAN/next-sprints-quickstart.md" ]] || die "quickstart missing"
! grep -q 'git worktree remove' documentation/getting-started/developers/02-project-setup.md || die "setup guide still removes worktrees by hand"
ok "guide and quickstart present"

step "No secrets in the sprint's changes"
base="$(node -e "console.log(require('yaml').parse(require('fs').readFileSync('$PLAN/sprint-manifest.yaml','utf8')).baseCommit)")"
if git cat-file -e "$base" 2>/dev/null && git diff "$base" HEAD | grep -E '^\+' | grep -qE 'sk-ant-[A-Za-z0-9_-]{10,}'; then
  die "an Anthropic API key appears in the sprint diff"
fi
ok "no API key in the diff"

step "Local runtime and deployment"
echo "    - sprint-mcp is a stdio MCP server; no long-running local runtime to start or stop"
echo "    - no deployment target; npm publication is a human release step"
ok "nothing to run"

echo
echo "✅ validate_deliverable.sh passed for $SPRINT"
