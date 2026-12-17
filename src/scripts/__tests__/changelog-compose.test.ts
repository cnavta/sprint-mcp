/**
 * Tests for changelog fragment composition (BL-011)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { composeChangelog, parseSections, runCompose, sortFragments } from '../changelog-compose.js';

const CHANGELOG = `# Changelog

Intro text.

## [Unreleased]

### Added
- Existing entry

## [0.1.0] - 2026-08-01

### Added
- Old release entry
`;

describe('parseSections', () => {
  it('groups items by subsection, keeps continuation lines, and defaults to Changed', () => {
    const sections = parseSections('- loose item\n### Fixed\n* a fix\n  more detail\n### Added\n- new\n');
    expect(sections.get('Changed')).toEqual(['- loose item']);
    expect(sections.get('Fixed')).toEqual(['- a fix\n  more detail']);
    expect(sections.get('Added')).toEqual(['- new']);
  });
});

describe('composeChangelog', () => {
  it('merges fragments in sprint order and standard section order, leaving releases alone', () => {
    const { changelog, unreleased } = composeChangelog(CHANGELOG, [
      { name: 'sprint-27-bbbbbb', text: '### Fixed\n- Fix from 27\n### Added\n- Added in 27\n' },
      { name: 'sprint-9-aaaaaa', text: '### Added\n- Added in 9\n### Security\n- Patch\n' },
    ]);
    expect(unreleased).toBe(
      '### Added\n- Existing entry\n- Added in 9\n- Added in 27\n\n### Fixed\n- Fix from 27\n\n### Security\n- Patch\n'
    );
    expect(changelog).toContain('Intro text.');
    expect(changelog).toContain('## [0.1.0] - 2026-08-01\n\n### Added\n- Old release entry\n');
    expect(changelog.indexOf('- Patch')).toBeLessThan(changelog.indexOf('## [0.1.0]'));
  });

  it('is idempotent: composing the same fragment twice adds nothing', () => {
    const fragment = [{ name: 'sprint-1-aaaaaa', text: '### Added\n- Once\n' }];
    const first = composeChangelog(CHANGELOG, fragment).changelog;
    const second = composeChangelog(first, fragment).changelog;
    expect(second).toBe(first);
    expect(composeChangelog(first, []).changelog).toBe(first);
  });

  it('refuses a changelog without an Unreleased heading', () => {
    expect(() => composeChangelog('# Changelog\n', [])).toThrow('no "## [Unreleased]" heading');
  });

  it('sorts sprint fragments numerically and other names last', () => {
    expect(
      sortFragments([
        { name: 'misc', text: '' },
        { name: 'sprint-10-x', text: '' },
        { name: 'sprint-2-y', text: '' },
      ]).map((f) => f.name)
    ).toEqual(['sprint-2-y', 'sprint-10-x', 'misc']);
  });
});

describe('runCompose', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'changelog-'));
    writeFileSync(join(root, 'CHANGELOG.md'), CHANGELOG);
    mkdirSync(join(root, 'changelog.d'));
    writeFileSync(join(root, 'changelog.d', 'README.md'), '# not a fragment\n- ignored\n');
    writeFileSync(join(root, 'changelog.d', 'sprint-26-ea3pin.md'), '### Added\n- Overlap warnings\n');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('dry run reports without writing or deleting', () => {
    const result = runCompose(root, true);
    expect(result).toMatchObject({ fragments: ['sprint-26-ea3pin'], written: false });
    expect(result.unreleased).toContain('- Overlap warnings');
    expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf-8')).toBe(CHANGELOG);
    expect(existsSync(join(root, 'changelog.d', 'sprint-26-ea3pin.md'))).toBe(true);
  });

  it('writes CHANGELOG.md, deletes fragments but not the README, and a rerun is a no-op', () => {
    expect(runCompose(root, false).written).toBe(true);
    const composed = readFileSync(join(root, 'CHANGELOG.md'), 'utf-8');
    expect(composed).toContain('- Existing entry\n- Overlap warnings');
    expect(composed).not.toContain('ignored');
    expect(existsSync(join(root, 'changelog.d', 'sprint-26-ea3pin.md'))).toBe(false);
    expect(existsSync(join(root, 'changelog.d', 'README.md'))).toBe(true);

    expect(runCompose(root, false)).toMatchObject({ fragments: [], written: false });
    expect(readFileSync(join(root, 'CHANGELOG.md'), 'utf-8')).toBe(composed);
  });
});
