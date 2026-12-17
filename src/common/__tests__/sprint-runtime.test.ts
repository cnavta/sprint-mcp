/**
 * Per-sprint runtime values (sprint-27-iicxrj BL-016)
 */

import { describe, it, expect } from '@jest/globals';
import { sprintRuntimeEnv } from '../sprint-runtime.js';

describe('sprintRuntimeEnv', () => {
  it('derives number, slug and a 10-port block from the sprint ID', () => {
    expect(sprintRuntimeEnv('sprint-27-iicxrj')).toEqual({
      SPRINT_NUMBER: '27',
      SPRINT_SLUG: 'sprint_27_iicxrj',
      SPRINT_PORT_BASE: '4270',
    });
    expect(sprintRuntimeEnv('sprint-28-abc123')!.SPRINT_PORT_BASE).toBe('4280');
  });

  it('keeps ports below 64000 by cycling every 6000 sprints', () => {
    expect(sprintRuntimeEnv('sprint-5999-x')!.SPRINT_PORT_BASE).toBe('63990');
    expect(sprintRuntimeEnv('sprint-6001-x')!.SPRINT_PORT_BASE).toBe('4010');
  });

  it('returns null for non-standard IDs', () => {
    expect(sprintRuntimeEnv('sprint-test-abc123')).toBeNull();
    expect(sprintRuntimeEnv('nope')).toBeNull();
  });
});
