/**
 * Validation of dependsOn, baseSprint and baseBranch (sprint-27-iicxrj BL-006)
 */

import { describe, it, expect } from '@jest/globals';
import {
  dependsOnOf,
  findDependencyCycles,
  isValidDependsOn,
  validateDependencies,
} from '../sprint-dependencies.js';
import type { SprintIndex, SprintIndexEntry, ValidationIssue } from '../../types/sprint-index.js';

const entry = (id: string, extra: Partial<SprintIndexEntry> = {}): SprintIndexEntry =>
  ({
    id,
    title: id,
    status: 'in-progress',
    owner: 'o',
    createdAt: '2026-01-01T00:00:00Z',
    manifestPath: `planning/${id}/sprint-manifest.yaml`,
    branch: `feature/${id}-x`,
    ...extra,
  }) as SprintIndexEntry;

const indexOf = (...sprints: SprintIndexEntry[]): SprintIndex => ({ sprints }) as unknown as SprintIndex;

const codes = (index: SprintIndex) => {
  const warnings: ValidationIssue[] = [];
  validateDependencies(index, warnings);
  return warnings.map((w) => `${w.code}:${w.sprintId}`).sort();
};

describe('dependsOn parsing', () => {
  it('accepts absent values and lists of sprint IDs', () => {
    expect(isValidDependsOn(undefined)).toBe(true);
    expect(isValidDependsOn([])).toBe(true);
    expect(isValidDependsOn(['sprint-3-abc123'])).toBe(true);
  });

  it('rejects other shapes', () => {
    expect(isValidDependsOn('sprint-3-abc123')).toBe(false);
    expect(isValidDependsOn(['sprint-3'])).toBe(false);
    expect(isValidDependsOn([3])).toBe(false);
  });

  it('keeps valid, unique IDs only', () => {
    expect(dependsOnOf(['sprint-3-abc123', ' sprint-3-abc123 ', 'nope', 7])).toEqual(['sprint-3-abc123']);
    expect(dependsOnOf('sprint-3-abc123')).toEqual([]);
  });
});

describe('findDependencyCycles', () => {
  it('finds each cycle once, starting from its smallest ID', () => {
    const graph = new Map([
      ['sprint-3-c', ['sprint-1-a']],
      ['sprint-1-a', ['sprint-2-b']],
      ['sprint-2-b', ['sprint-3-c']],
      ['sprint-4-d', ['sprint-1-a']],
    ]);
    expect(findDependencyCycles(graph)).toEqual([['sprint-1-a', 'sprint-2-b', 'sprint-3-c']]);
  });

  it('returns nothing for a chain', () => {
    const graph = new Map([
      ['sprint-3-c', ['sprint-2-b']],
      ['sprint-2-b', ['sprint-1-a']],
      ['sprint-1-a', []],
    ]);
    expect(findDependencyCycles(graph)).toEqual([]);
  });
});

describe('validateDependencies', () => {
  it('has no warnings for a valid chain and a valid stacked sprint', () => {
    expect(
      codes(
        indexOf(
          entry('sprint-1-aaa111', { status: 'complete' }),
          entry('sprint-2-bbb222', { dependsOn: ['sprint-1-aaa111'] }),
          entry('sprint-3-ccc333', {
            dependsOn: ['sprint-2-bbb222'],
            baseSprint: 'sprint-2-bbb222',
            baseBranch: 'feature/sprint-2-bbb222-x',
          })
        )
      )
    ).toEqual([]);
  });

  it('warns about invalid, unknown and self dependencies', () => {
    expect(
      codes(
        indexOf(
          entry('sprint-1-aaa111', { dependsOn: 'sprint-2-bbb222' as unknown as string[] }),
          entry('sprint-2-bbb222', { dependsOn: ['sprint-9-zzz999', 'sprint-2-bbb222'] })
        )
      )
    ).toEqual(['INVALID_DEPENDS_ON:sprint-1-aaa111', 'SELF_DEPENDENCY:sprint-2-bbb222', 'UNKNOWN_DEPENDENCY:sprint-2-bbb222']);
  });

  it('warns about a cycle once', () => {
    expect(
      codes(
        indexOf(
          entry('sprint-1-aaa111', { dependsOn: ['sprint-2-bbb222'] }),
          entry('sprint-2-bbb222', { dependsOn: ['sprint-1-aaa111'] })
        )
      )
    ).toEqual(['DEPENDENCY_CYCLE:sprint-1-aaa111']);
  });

  it('warns when a stacked sprint does not list its base or misses the branch', () => {
    expect(
      codes(
        indexOf(
          entry('sprint-1-aaa111'),
          entry('sprint-2-bbb222', { baseSprint: 'sprint-1-aaa111', baseBranch: 'feature/sprint-1-aaa111-x' }),
          entry('sprint-3-ccc333', { dependsOn: ['sprint-1-aaa111'], baseSprint: 'sprint-1-aaa111' })
        )
      )
    ).toEqual(['BASE_SPRINT_NOT_IN_DEPENDS_ON:sprint-2-bbb222', 'INCOMPLETE_STACK_BASE:sprint-3-ccc333']);
  });
});
