### Added
- Cancel a sprint with `update-sprint-status` (`status: cancelled` plus a required reason); a cancelled sprint frees its concurrency slot
- Optional `touches` field in the sprint manifest, declaring the files a sprint expects to change
- File-overlap warnings between active sprints in `check-sprint-status`, and the other sprints' footprints in the `start-sprint` response
- `npm run compress:check`: an `AGENTS.md` freshness check that needs no API key
- Changelog fragments in `changelog.d/` and `npm run changelog:compose`
- GitHub Actions CI workflow (build, test, compress:check)

### Changed
- `archive-sprint` and `auto-archive-sprints` archive merged sprints from `planning/<id>/` as well as the legacy `planning/active/<id>/`, including cancelled sprints
- `check-sprint-status` classifies each finished sprint's worktree (merged, cancelled, waiting for its PR, holding work, unknown) instead of calling it orphaned

### Fixed
- `cleanup-sprint` no longer removes a worktree whose sprint is not merged, has uncommitted changes, or has changes that are not in the merge; squash merges are recognized
- Post-merge location of sprint artifacts stated correctly (`planning/<id>/`) in `start-sprint`, the protocol, and `CLAUDE.md`
