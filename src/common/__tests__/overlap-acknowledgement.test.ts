/**
 * Reading the plan's Concurrent Sprints section (sprint-27-iicxrj BL-012)
 */

import { describe, it, expect } from '@jest/globals';
import { concurrentSprintsSection, findMissingAcknowledgements } from '../overlap-acknowledgement.js';
import type { SprintOverlap } from '../sprint-overlap.js';

const plan = `# Plan

## Scope
Mentions sprint-8-other00 here, which does not count.

## Concurrent Sprints
- Overlaps sprint-7-abc123 on AGENTS-uncompressed.md; we merge second.

### Details
- still inside the section

## Testing
- sprint-9-zzz999 is mentioned outside the section
`;

const overlap = (other: string, hotFiles: string[] = []): SprintOverlap => ({
  sprints: ['sprint-5-self00', other],
  files: hotFiles.length > 0 ? hotFiles : ['src/a.ts'],
  possible: [],
  hotFiles,
});

describe('concurrentSprintsSection', () => {
  it('returns the section up to the next heading of the same level, including subsections', () => {
    const section = concurrentSprintsSection(plan)!;
    expect(section).toContain('sprint-7-abc123');
    expect(section).toContain('still inside the section');
    expect(section).not.toContain('sprint-8-other00');
    expect(section).not.toContain('sprint-9-zzz999');
  });

  it('returns null when there is no such section', () => {
    expect(concurrentSprintsSection('# Plan\n\n## Scope\n')).toBeNull();
  });
});

describe('findMissingAcknowledgements', () => {
  const section = concurrentSprintsSection(plan);

  it('accepts an overlap whose sprint and hot files are named in the section', () => {
    expect(findMissingAcknowledgements('sprint-5-self00', [overlap('sprint-7-abc123', ['AGENTS-uncompressed.md'])], section)).toEqual([]);
  });

  it('reports a sprint named only outside the section, and unnamed hot files', () => {
    const missing = findMissingAcknowledgements(
      'sprint-5-self00',
      [overlap('sprint-8-other00'), overlap('sprint-7-abc123', ['AGENTS-uncompressed.md', 'CHANGELOG.md'])],
      section
    );
    expect(missing.map((m) => [m.sprintId, m.sprintNamed, m.hotFiles])).toEqual([
      ['sprint-8-other00', false, []],
      ['sprint-7-abc123', true, ['CHANGELOG.md']],
    ]);
  });

  it('reports everything when the section is missing', () => {
    expect(findMissingAcknowledgements('sprint-5-self00', [overlap('sprint-7-abc123')], null)).toHaveLength(1);
  });
});
