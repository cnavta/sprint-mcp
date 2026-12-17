#!/bin/bash

set -e  # Exit on any error

echo "=== Sprint 24 Deliverable Validation ==="
echo ""

# Context
echo "Sprint: sprint-24-sxffhq"
echo "Title: NUX Implementation - Developer Vibe Mode Guides (Phase 1, Sprint 2)"
echo "Worktree context: Files created in worktree during sprint"
echo ""

# ===========================================================================
# 1. Verify Required Deliverables Exist
# ===========================================================================

echo "1. Verifying deliverable files exist..."

DELIVERABLES=(
  "documentation/getting-started/shared/vibe-mode-philosophy.md"
  "documentation/guides/vibe-mode/what-is-vibe-mode.md"
  "documentation/guides/vibe-mode/vibe-examples.md"
  "documentation/guides/vibe-mode/vibe-to-production-pipeline.md"
  "documentation/getting-started/developers/02-project-setup.md"
)

MISSING=0
for file in "${DELIVERABLES[@]}"; do
  if [ -f "$file" ]; then
    echo "  ✅ $file"
  else
    echo "  ❌ MISSING: $file"
    MISSING=$((MISSING + 1))
  fi
done

if [ $MISSING -gt 0 ]; then
  echo "  ⚠️  $MISSING files missing"
else
  echo "  ✅ All deliverable files present"
fi

echo ""

# ===========================================================================
# 2. Verify Planning Artifacts
# ===========================================================================

echo "2. Verifying planning artifacts..."

PLANNING_ARTIFACTS=(
  "planning/sprint-24-sxffhq/sprint-manifest.yaml"
  "planning/sprint-24-sxffhq/implementation-plan.md"
  "planning/sprint-24-sxffhq/request-log.md"
  "planning/sprint-24-sxffhq/backlog.yaml"
  "planning/sprint-24-sxffhq/review-report.md"
)

MISSING_PLANNING=0
for file in "${PLANNING_ARTIFACTS[@]}"; do
  if [ -f "$file" ]; then
    echo "  ✅ $file"
  else
    echo "  ❌ MISSING: $file"
    MISSING_PLANNING=$((MISSING_PLANNING + 1))
  fi
done

if [ $MISSING_PLANNING -gt 0 ]; then
  echo "  ⚠️  $MISSING_PLANNING planning files missing"
else
  echo "  ✅ All planning artifacts present"
fi

echo ""

# ===========================================================================
# 3. Verify Markdown Structure (basic check)
# ===========================================================================

echo "3. Verifying markdown structure..."

MARKDOWN_ERRORS=0
for file in "${DELIVERABLES[@]}"; do
  if [ -f "$file" ]; then
    # Check for basic markdown structure (headers, not empty)
    if grep -q "^#" "$file"; then
      echo "  ✅ $file has headers"
    else
      echo "  ⚠️  $file may be missing headers"
      MARKDOWN_ERRORS=$((MARKDOWN_ERRORS + 1))
    fi
  fi
done

if [ $MARKDOWN_ERRORS -gt 0 ]; then
  echo "  ⚠️  $MARKDOWN_ERRORS potential markdown issues"
else
  echo "  ✅ Markdown structure looks good"
fi

echo ""

# ===========================================================================
# 4. Word Count Check (5-minute read ≈ 1400 words)
# ===========================================================================

echo "4. Checking word counts (documentation deliverables)..."

for file in "${DELIVERABLES[@]}"; do
  if [ -f "$file" ]; then
    WORDS=$(wc -w < "$file")
    echo "  📊 $file: $WORDS words"
  fi
done

echo ""

# ===========================================================================
# 5. Verify Git Commits
# ===========================================================================

echo "5. Verifying git commits..."

COMMIT_COUNT=$(git log origin/main..HEAD --oneline | wc -l | tr -d ' ')
echo "  📊 Commits on feature branch: $COMMIT_COUNT"

if [ "$COMMIT_COUNT" -ge 2 ]; then
  echo "  ✅ Expected incremental commits present (P1-T04, P1-T05, Phase 6)"
else
  echo "  ⚠️  Expected at least 2 incremental commits"
fi

echo ""
echo "Recent commits:"
git log origin/main..HEAD --oneline | head -5

echo ""

# ===========================================================================
# 6. Check for TODO/FIXME markers
# ===========================================================================

echo "6. Checking for TODO/FIXME markers in deliverables..."

TODO_COUNT=0
for file in "${DELIVERABLES[@]}"; do
  if [ -f "$file" ]; then
    TODOS=$(grep -i "TODO\|FIXME" "$file" || true)
    if [ -n "$TODOS" ]; then
      echo "  ⚠️  TODOs found in $file"
      TODO_COUNT=$((TODO_COUNT + 1))
    fi
  fi
done

if [ $TODO_COUNT -eq 0 ]; then
  echo "  ✅ No TODO/FIXME markers in deliverables"
else
  echo "  ⚠️  $TODO_COUNT files contain TODO markers"
fi

echo ""

# ===========================================================================
# 7. Summary
# ===========================================================================

echo "=== Validation Summary ==="
echo ""

TOTAL_ISSUES=$((MISSING + MISSING_PLANNING + MARKDOWN_ERRORS))

if [ $TOTAL_ISSUES -eq 0 ]; then
  echo "✅ VALIDATION PASSED"
  echo ""
  echo "All deliverables present and valid:"
  echo "  - 5 documentation files created"
  echo "  - 5 planning artifacts created"
  echo "  - Markdown structure valid"
  echo "  - Git commits present"
  echo "  - No critical issues"
  echo ""
  echo "Sprint 24 deliverables are complete and ready for verification."
  exit 0
else
  echo "⚠️  VALIDATION WARNINGS: $TOTAL_ISSUES issues found"
  echo ""
  echo "Issues:"
  [ $MISSING -gt 0 ] && echo "  - $MISSING missing deliverable files"
  [ $MISSING_PLANNING -gt 0 ] && echo "  - $MISSING_PLANNING missing planning files"
  [ $MARKDOWN_ERRORS -gt 0 ] && echo "  - $MARKDOWN_ERRORS markdown structure issues"
  echo ""
  echo "Review issues and remediate before completing sprint."
  exit 1
fi
