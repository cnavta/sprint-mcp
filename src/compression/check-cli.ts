#!/usr/bin/env node
/**
 * npm run compress:check — key-free AGENTS.md freshness check (BL-012)
 *
 * Exits 0 when AGENTS.md matches AGENTS-uncompressed.md structurally and was
 * compressed from its current content; 1 otherwise. Needs no API key.
 */

import { checkAgentsFreshness } from './freshness-check.js';

const result = checkAgentsFreshness(process.cwd());
const { sections, rules, references } = result.checked;
console.log(`Checked ${sections} numbered sections, ${rules} rule IDs, ${references} documentation references.`);
if (result.ok) {
  console.log('✅ AGENTS.md is up to date with AGENTS-uncompressed.md');
  process.exit(0);
}
console.error('❌ AGENTS.md is out of date:');
for (const problem of result.problems) {
  console.error(`   - ${problem}`);
}
process.exit(1);
