# Changelog fragments

Concurrent sprints don't edit `CHANGELOG.md` directly, because every sprint editing the same Unreleased section conflicts on merge. Each sprint instead writes one fragment, `changelog.d/<sprint-id>.md`, using Keep a Changelog subsections:

```markdown
### Added
- What the sprint added

### Fixed
- What the sprint fixed
```

On main, the human (or an agent the human asks) runs:

```bash
npm run changelog:compose -- --dry-run   # preview the Unreleased section
npm run changelog:compose                # merge into CHANGELOG.md and delete the fragments
```

The compose step orders fragments by sprint number, keeps the standard subsection order (Added, Changed, Deprecated, Removed, Fixed, Security), and skips duplicate entries. Running it with no fragments changes nothing. Version headings are added only in the human release step.
