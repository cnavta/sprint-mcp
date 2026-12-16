/**
 * Tests for sprint-config loader (BL-007)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { loadSprintConfig, DEFAULT_MAX_ACTIVE_SPRINTS, getSprintConfigPath } from '../sprint-config.js';

describe('sprint-config', () => {
  let testDir: string;
  let originalCwd: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    testDir = await mkdtemp(join(tmpdir(), 'sprint-config-test-'));
    await mkdir(join(testDir, 'planning'));
    process.chdir(testDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(testDir, { recursive: true, force: true });
  });

  const writeConfig = (content: string) => writeFile(getSprintConfigPath(), content);

  it('defaults maxActiveSprints to 3 when the file is missing', async () => {
    expect(DEFAULT_MAX_ACTIVE_SPRINTS).toBe(3);
    expect((await loadSprintConfig()).concurrency.maxActiveSprints).toBe(3);
  });

  it('defaults when the key is missing', async () => {
    await writeConfig('other: true\n');
    expect((await loadSprintConfig()).concurrency.maxActiveSprints).toBe(3);
  });

  it('reads a valid value', async () => {
    await writeConfig('concurrency:\n  maxActiveSprints: 5\n');
    expect((await loadSprintConfig()).concurrency.maxActiveSprints).toBe(5);
  });

  it('allows 1 (single-sprint mode)', async () => {
    await writeConfig('concurrency:\n  maxActiveSprints: 1\n');
    expect((await loadSprintConfig()).concurrency.maxActiveSprints).toBe(1);
  });

  it.each([['0'], ['-2'], ['2.5'], ['"three"']])('falls back to default for invalid value %s', async (v) => {
    await writeConfig(`concurrency:\n  maxActiveSprints: ${v}\n`);
    expect((await loadSprintConfig()).concurrency.maxActiveSprints).toBe(3);
  });

  it('falls back to default for unparseable YAML', async () => {
    await writeConfig('concurrency: [unclosed\n');
    expect((await loadSprintConfig()).concurrency.maxActiveSprints).toBe(3);
  });
});
