### Changed
- `package-lock.json` is committed; CI installs with `npm ci`

### Fixed
- `complete-sprint` next steps follow the merge → `regenerate-sprint-index` → `cleanup-sprint` → `archive-sprint` order instead of suggesting `git worktree remove`
- Restored completion metadata for sprints 1, 2, 18 and 21 (sprint 18 no longer counts as active)
