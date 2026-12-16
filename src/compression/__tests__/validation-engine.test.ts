/**
 * Tests for structural section matching in the compression validator (BL-018)
 */

import { describe, it, expect } from '@jest/globals';
import { stripMarkdownEmphasis } from '../validation-engine.js';

describe('stripMarkdownEmphasis', () => {
  it('removes italic and bold markers from headings', () => {
    expect(stripMarkdownEmphasis('# 📝 2.4 Planning Phase — *Coding Forbidden Until Approved*')).toBe(
      '# 📝 2.4 Planning Phase — Coding Forbidden Until Approved'
    );
    expect(stripMarkdownEmphasis('**Bold** and `code`')).toBe('Bold and code');
  });

  it('keeps underscores in identifiers', () => {
    expect(stripMarkdownEmphasis('run validate_deliverable.sh')).toBe('run validate_deliverable.sh');
  });

  it('matches extracted section names against emphasised headings', () => {
    const doc = '# 🔀 2.8 Completion Handoff — *Push Required, PR Optional*';
    expect(stripMarkdownEmphasis(doc).includes('2.8 Completion Handoff — Push Required, PR Optional')).toBe(true);
  });
});
