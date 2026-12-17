#!/usr/bin/env bash
# validate_deliverable.sh - sprint-28-cv773z (Backlog Management Tooling)
#
# Validates: install from the committed lockfile, build, full test suite, the
# key-free AGENTS.md check, this sprint's backlog, unchanged backlog:check
# results for earlier sprints, an end-to-end CLI run in a temp directory
# (including comment preservation and refusal without writing), MCP tool
# registration, and the documentation/hot-file acceptance criteria.
# Needs no API key; writes only to a temp directory and build output.
# Run from anywhere inside the checkout; exits non-zero on the first failure.

set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
SPRINT=sprint-28-cv773z
PLAN="planning/$SPRINT"
BASE="$(node -e "console.log(require('yaml').parse(require('fs').readFileSync('$PLAN/sprint-manifest.yaml','utf8')).baseCommit)")"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

step() { echo; echo "==> $1"; }
ok() { echo "    ✓ $1"; }
die() { echo "    ✗ $1" >&2; exit 1; }
cli() { node dist/scripts/backlog-cli.js "$@"; }

step "Installing dependencies from the committed lockfile"
npm ci --no-audit --no-fund
ok "npm ci succeeded"

step "Building"
npm run build
ok "tsc build succeeded"

step "Running test suite"
npm test
ok "jest suite passed"

step "AGENTS.md is up to date with the §2.3.1 change, checked without an API key (BL-013)"
node dist/compression/check-cli.js || die "compress:check failed"
grep -q "### Backlog tooling" AGENTS-uncompressed.md || die "§2.3.1 tooling paragraph missing"
grep -q "backlog-write" AGENTS.md || die "AGENTS.md does not mention backlog-write"
ok "compress:check passed; paragraph present in source and compressed protocol"

step "This sprint's backlog follows the contract and is closed except the handoff item (BL-008)"
node dist/scripts/backlog-check-cli.js "$PLAN/backlog.yaml" || die "backlog:check failed"
cli list --file "$PLAN/backlog.yaml" --open --json > "$TMP/open.json"
node -e "const o=require('$TMP/open.json').map(r=>r.id); if (o.some(id=>id!=='BL-015')) { console.error(o); process.exit(1) }" || die "open items besides BL-015"
ok "backlog:check passed; only BL-015 open"

step "backlog:check still passes the merged backlogs of sprints 26 and 27 (BL-007)"
for s in sprint-26-ea3pin sprint-27-iicxrj; do
  out="$(node dist/scripts/backlog-check-cli.js "planning/$s/backlog.yaml")" || die "$s failed"
  [[ "$out" == "✅ "*"/planning/$s/backlog.yaml follows the backlog contract (§2.3.1)" ]] || die "unexpected output for $s: $out"
done
ok "sprints 26 and 27 unchanged"

step "CLI end to end in a temp directory (BL-005, BL-006, BL-008)"
B="$TMP/backlog.yaml"
cli init --file "$B" --sprint sprint-99-smoke --goal "Smoke" --status in-progress --wip 1 >/dev/null
cli add --file "$B" --title "First" --priority P0 --acceptance "works" --turn REQ-1 >/dev/null
cli add --file "$B" --title "Second" --priority P1 --acceptance "ok" --dep BL-001 --turn REQ-1 >/dev/null
sed -i.bak 's/^items:$/# a comment the tool must keep\nitems:/' "$B" && rm -f "$B.bak"
grep -q "^# a comment the tool must keep" "$B" || die "could not add test comment"
before="$(shasum "$B")"
if cli move BL-001 in-progress --file "$B" --turn REQ-2 --reason go 2>/dev/null; then die "unapproved start was not refused"; fi
[[ "$(shasum "$B")" == "$before" ]] || die "refused move changed the file"
cli approve --all --file "$B" --turn REQ-2 --reason approved >/dev/null
cli move BL-001 in-progress --file "$B" --turn REQ-3 --reason go >/dev/null
cli move BL-001 done --file "$B" --evidence "smoke" --turn REQ-3 --reason verified >/dev/null
cli next --file "$B" | grep -q "BL-002" || die "next does not offer BL-002"
cli summary --file "$B" | grep -q "| done | 1 |" || die "summary counts wrong"
cli check --file "$B" >/dev/null || die "smoke backlog fails the contract"
grep -q "^# a comment the tool must keep" "$B" || die "comment lost"
ok "init/add/approve/move/next/summary/check work; refusal writes nothing; comments kept"

step "Invalid YAML is reported with its location and not changed"
printf 'items:\n  - id: A\n    note: `x`\n' > "$TMP/bad.yaml"
before="$(shasum "$TMP/bad.yaml")"
err="$(cli move A done --file "$TMP/bad.yaml" --reason x 2>&1 || true)"
[[ "$err" == *"bad.yaml:3:11"*"backtick"* ]] || die "unexpected message: $err"
[[ "$(shasum "$TMP/bad.yaml")" == "$before" ]] || die "invalid file was changed"
ok "parse error reported with line:column and cause"

step "MCP tools registered (BL-009)"
node --input-type=module -e "
  import { readFileSync } from 'fs';
  const src = readFileSync('dist/index.js', 'utf8');
  for (const n of ['BACKLOG_READ_TOOL', 'BACKLOG_WRITE_TOOL', \"case 'backlog-read'\", \"case 'backlog-write'\"]) if (!src.includes(n)) { console.error('missing', n); process.exit(1); }
" || die "backlog tools not registered"
ok "backlog-read and backlog-write in the server"

step "Documentation and architecture.yaml (BL-012)"
[[ -f documentation/reference/backlog-tooling.md ]] || die "reference doc missing"
grep -q "backlog-tooling.md" CLAUDE.md || die "CLAUDE.md does not link the reference"
grep -q "backlog-tooling.md" README.md || die "README.md does not link the reference"
node -e "
  const a = require('yaml').parse(require('fs').readFileSync('architecture.yaml','utf8'));
  if (!a.mcp_tools['backlog-read'] || !a.mcp_tools['backlog-write']) process.exit(1);
" || die "architecture.yaml lacks the backlog tools"
node -e "process.exit(require('./package.json').scripts.backlog ? 0 : 1)" || die "npm script backlog missing"
ok "reference doc, links, architecture entries, npm script"

step "Hot files: changelog fragment only, no version change (BL-014)"
[[ -f "changelog.d/$SPRINT.md" ]] || die "changelog fragment missing"
git diff --quiet "$BASE" -- CHANGELOG.md || die "CHANGELOG.md changed (use the fragment)"
for f in package.json architecture.yaml; do
  [[ "$(git show "$BASE:$f" | grep -m1 '"\?version"\?:')" == "$(grep -m1 '"\?version"\?:' "$f")" ]] || die "version changed in $f"
done
! git ls-files --error-unmatch planning/sprint-index.yaml >/dev/null 2>&1 || die "sprint index is committed"
ok "fragment present; CHANGELOG.md and versions unchanged; index not committed"

echo
echo "✅ $SPRINT deliverable validated"
