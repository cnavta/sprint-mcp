/**
 * Tests for the repo-level advisory lock (BL-004, Protocol rule S3c)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, writeFile, readFile, utimes } from 'fs/promises';
import { existsSync } from 'fs';
import { spawnSync } from 'child_process';
import { hostname, tmpdir } from 'os';
import { join } from 'path';
import { withRepoLock, RepoLockTimeoutError, getRepoLockPath, type RepoLockInfo } from '../repo-lock.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('repo-lock', () => {
  let testDir: string;
  let lockPath: string;
  let originalCwd: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    testDir = await mkdtemp(join(tmpdir(), 'repo-lock-test-'));
    lockPath = join(testDir, 'planning', '.sprint.lock');
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(testDir, { recursive: true, force: true });
  });

  const foreignLock = (overrides: Partial<RepoLockInfo> = {}): RepoLockInfo => ({
    pid: process.pid, // alive
    host: hostname(),
    acquiredAt: new Date().toISOString(),
    operation: 'other-session',
    token: 'foreign-token',
    ...overrides,
  });

  it('defaults to planning/.sprint.lock under the project root', () => {
    process.chdir(testDir);
    expect(getRepoLockPath().endsWith(join('planning', '.sprint.lock'))).toBe(true);
  });

  it('records the holder while held and removes the lock afterwards', async () => {
    let seen: RepoLockInfo | null = null;
    const result = await withRepoLock(
      'start-sprint',
      async () => {
        seen = JSON.parse(await readFile(lockPath, 'utf-8'));
        return 42;
      },
      { lockPath }
    );

    expect(result).toBe(42);
    expect(seen).toMatchObject({ pid: process.pid, host: hostname(), operation: 'start-sprint' });
    expect(seen!.acquiredAt).toBeTruthy();
    expect(existsSync(lockPath)).toBe(false);
  });

  it('serializes parallel callers (no overlapping critical sections)', async () => {
    let active = 0;
    let maxActive = 0;
    const order: number[] = [];

    await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        withRepoLock(
          `op-${i}`,
          async () => {
            active++;
            maxActive = Math.max(maxActive, active);
            await sleep(15);
            order.push(i);
            active--;
          },
          { lockPath, retryDelayMs: 5 }
        )
      )
    );

    expect(maxActive).toBe(1);
    expect(order).toHaveLength(5);
  });

  it('protects a read-modify-write counter from lost updates', async () => {
    const counterPath = join(testDir, 'counter.txt');
    await writeFile(counterPath, '0');

    await Promise.all(
      Array.from({ length: 10 }, () =>
        withRepoLock(
          'increment',
          async () => {
            const n = parseInt(await readFile(counterPath, 'utf-8'), 10);
            await sleep(2);
            await writeFile(counterPath, String(n + 1));
          },
          { lockPath, retryDelayMs: 2 }
        )
      )
    );

    expect(await readFile(counterPath, 'utf-8')).toBe('10');
  });

  it('releases the lock when the operation throws', async () => {
    await expect(
      withRepoLock('failing', async () => {
        throw new Error('boom');
      }, { lockPath })
    ).rejects.toThrow('boom');

    expect(existsSync(lockPath)).toBe(false);
    await expect(withRepoLock('after', async () => 'ok', { lockPath })).resolves.toBe('ok');
  });

  it('is re-entrant within the same call chain', async () => {
    const result = await withRepoLock(
      'outer',
      async () => withRepoLock('inner', async () => 'nested', { lockPath, timeoutMs: 100 }),
      { lockPath }
    );
    expect(result).toBe('nested');
    expect(existsSync(lockPath)).toBe(false);
  });

  it('times out with an error naming the live holder', async () => {
    await withRepoLock('mkdir', async () => undefined, { lockPath }); // ensure dir
    await writeFile(lockPath, JSON.stringify(foreignLock()));

    const err = await withRepoLock('start-sprint', async () => 'never', {
      lockPath,
      timeoutMs: 120,
      retryDelayMs: 10,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(RepoLockTimeoutError);
    expect(err.message).toContain(`pid ${process.pid}`);
    expect(err.message).toContain('other-session');
    // Foreign lock untouched
    expect(JSON.parse(await readFile(lockPath, 'utf-8')).token).toBe('foreign-token');
  });

  it('reclaims a lock whose holder process is dead', async () => {
    const deadPid = spawnSync(process.execPath, ['-e', '']).pid!;
    await withRepoLock('mkdir', async () => undefined, { lockPath });
    await writeFile(lockPath, JSON.stringify(foreignLock({ pid: deadPid })));

    await expect(
      withRepoLock('start-sprint', async () => 'reclaimed', { lockPath, timeoutMs: 500 })
    ).resolves.toBe('reclaimed');
    expect(existsSync(lockPath)).toBe(false);
  });

  it('reclaims a lock older than staleMs even if the pid is alive', async () => {
    await withRepoLock('mkdir', async () => undefined, { lockPath });
    await writeFile(
      lockPath,
      JSON.stringify(foreignLock({ acquiredAt: new Date(Date.now() - 60_000).toISOString() }))
    );

    await expect(
      withRepoLock('start-sprint', async () => 'reclaimed', { lockPath, staleMs: 1_000, timeoutMs: 500 })
    ).resolves.toBe('reclaimed');
  });

  it('waits on a freshly created unreadable lock but reclaims an old one', async () => {
    await withRepoLock('mkdir', async () => undefined, { lockPath });

    // Fresh, empty file: a holder may be mid-write → must not be reclaimed
    await writeFile(lockPath, '');
    const err = await withRepoLock('x', async () => 'never', { lockPath, timeoutMs: 80, retryDelayMs: 10 }).catch(
      (e) => e
    );
    expect(err).toBeInstanceOf(RepoLockTimeoutError);

    // Same file aged past the grace period → reclaimed
    const old = new Date(Date.now() - 10_000);
    await utimes(lockPath, old, old);
    await expect(withRepoLock('y', async () => 'ok', { lockPath, timeoutMs: 500 })).resolves.toBe('ok');
  });
});
