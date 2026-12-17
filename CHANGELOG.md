# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Initial npm package preparation
- Comprehensive documentation for npm distribution
- LICENSE file (MIT)
- Package metadata (author, repository, files whitelist)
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

## [0.1.0] - 2026-08-01

### Added
- Sprint lifecycle management tools (start-sprint, check-sprint-status, update-sprint-status)
- Sprint completion tool with artifact validation
- Sprint cleanup tool for removing completed worktrees
- Sprint index management and regeneration
- Git worktree integration for isolated sprint environments
- Comprehensive test suite (71.57% coverage)
- LLM-powered AGENTS.md compression system
- Sprint Protocol implementation (AGENTS.md, AGENTS-uncompressed.md)
- Documentation and quality improvements
- Config module with 93.33% test coverage
- Integration tests for compression modules

### Changed
- Enhanced sprint index with validation and statistics
- Improved error handling and logging
- Expanded test coverage across modules

### Fixed
- Sprint index corruption recovery via regeneration
- Config module mutation issues in tests
- Atomic sprint status updates

[Unreleased]: https://github.com/cnavta/sprint-mcp/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/cnavta/sprint-mcp/releases/tag/v0.1.0
