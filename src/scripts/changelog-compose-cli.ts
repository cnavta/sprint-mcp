#!/usr/bin/env node
/**
 * npm run changelog:compose [-- --dry-run] (BL-011)
 */

import { runCompose, FRAGMENT_DIR } from './changelog-compose.js';

const dryRun = process.argv.includes('--dry-run');
try {
  const result = runCompose(process.cwd(), dryRun);
  if (result.fragments.length === 0) {
    console.log(`No fragments in ${FRAGMENT_DIR}/; CHANGELOG.md unchanged.`);
    process.exit(0);
  }
  console.log(`${dryRun ? '[dry-run] Would merge' : 'Merged'} ${result.fragments.length} fragment(s): ${result.fragments.join(', ')}`);
  console.log('\n## [Unreleased]\n');
  console.log(result.unreleased);
  if (result.written) {
    console.log(`CHANGELOG.md updated; fragments removed from ${FRAGMENT_DIR}/. Commit both on main.`);
  }
} catch (error) {
  console.error(`❌ changelog:compose failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
