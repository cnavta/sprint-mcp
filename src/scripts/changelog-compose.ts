/**
 * Compose changelog fragments into CHANGELOG.md (BL-011)
 *
 * Concurrent sprints all editing CHANGELOG.md's Unreleased section conflict
 * on merge. Instead, each sprint writes changelog.d/<sprint-id>.md with Keep a
 * Changelog subsections:
 *
 *   ### Added
 *   - Something new
 *   ### Fixed
 *   - Something broken
 *
 * `npm run changelog:compose` merges every fragment into the Unreleased
 * section (in sprint-number order, standard subsection order, duplicates
 * skipped) and deletes the fragments. `--dry-run` prints the new Unreleased
 * section and changes nothing. Running it again with no fragments is a no-op.
 */

import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs';
import { join } from 'path';

export const FRAGMENT_DIR = 'changelog.d';
const SECTION_ORDER = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];
const DEFAULT_SECTION = 'Changed';
const UNRELEASED = /^## \[Unreleased\][ \t]*$/m;

export interface Fragment {
  /** File name without .md, normally the sprint ID */
  name: string;
  text: string;
}

type Sections = Map<string, string[]>;

/** Subsections of a fragment or of the Unreleased section; items keep continuation lines */
export function parseSections(text: string): Sections {
  const sections: Sections = new Map();
  let current = DEFAULT_SECTION;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const heading = line.match(/^###\s+(.+?)\s*$/);
    if (heading) {
      current = heading[1];
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items = sections.get(current) ?? [];
      items.push(line.replace(/^\s*[*]\s+/, '- ').replace(/^\s*-\s+/, '- '));
      sections.set(current, items);
    } else if (/^\s+\S/.test(line)) {
      // Continuation of the previous item
      const items = sections.get(current);
      if (items && items.length > 0) {
        items[items.length - 1] += `\n${line}`;
      }
    }
  }
  return sections;
}

function orderedNames(sections: Sections): string[] {
  const known = SECTION_ORDER.filter((s) => sections.has(s));
  const others = [...sections.keys()].filter((s) => !SECTION_ORDER.includes(s)).sort();
  return [...known, ...others];
}

function renderSections(sections: Sections): string {
  return orderedNames(sections)
    .filter((name) => (sections.get(name) ?? []).length > 0)
    .map((name) => `### ${name}\n${(sections.get(name) ?? []).join('\n')}\n`)
    .join('\n');
}

/** Sprint fragments sort by sprint number, then by name */
export function sortFragments(fragments: Fragment[]): Fragment[] {
  const number = (name: string) => Number(name.match(/^sprint-(\d+)-/)?.[1] ?? Number.MAX_SAFE_INTEGER);
  return [...fragments].sort((a, b) => number(a.name) - number(b.name) || a.name.localeCompare(b.name));
}

/**
 * Merge fragments into a changelog's Unreleased section
 *
 * @returns the new changelog and the rendered Unreleased body
 */
export function composeChangelog(changelog: string, fragments: Fragment[]): { changelog: string; unreleased: string } {
  const match = UNRELEASED.exec(changelog);
  if (!match) {
    throw new Error('CHANGELOG.md has no "## [Unreleased]" heading');
  }
  const bodyStart = match.index + match[0].length;
  const nextRelease = changelog.slice(bodyStart).search(/^## /m);
  const bodyEnd = nextRelease === -1 ? changelog.length : bodyStart + nextRelease;

  const sections = parseSections(changelog.slice(bodyStart, bodyEnd));
  for (const fragment of sortFragments(fragments)) {
    for (const [name, items] of parseSections(fragment.text)) {
      const existing = sections.get(name) ?? [];
      for (const item of items) {
        if (!existing.includes(item)) {
          existing.push(item);
        }
      }
      sections.set(name, existing);
    }
  }

  const unreleased = renderSections(sections);
  const before = changelog.slice(0, bodyStart);
  const after = changelog.slice(bodyEnd);
  const composed = `${before}\n\n${unreleased}${after ? `\n${after}` : ''}`;
  return { changelog: composed, unreleased };
}

/** Fragment files in changelog.d (README.md excluded) */
export function readFragments(rootDir: string): Array<Fragment & { path: string }> {
  const dir = join(rootDir, FRAGMENT_DIR);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
    .map((f) => ({ name: f.replace(/\.md$/, ''), path: join(dir, f), text: readFileSync(join(dir, f), 'utf-8') }));
}

export interface ComposeResult {
  fragments: string[];
  unreleased: string;
  written: boolean;
}

/** Compose fragments in rootDir; writes CHANGELOG.md and deletes fragments unless dryRun */
export function runCompose(rootDir: string, dryRun: boolean): ComposeResult {
  const fragments = readFragments(rootDir);
  const changelogPath = join(rootDir, 'CHANGELOG.md');
  const current = readFileSync(changelogPath, 'utf-8');
  const { changelog, unreleased } = composeChangelog(current, fragments);
  const names = sortFragments(fragments).map((f) => f.name);

  if (dryRun || fragments.length === 0) {
    return { fragments: names, unreleased, written: false };
  }
  writeFileSync(changelogPath, changelog);
  for (const fragment of fragments) {
    unlinkSync(fragment.path);
  }
  return { fragments: names, unreleased, written: true };
}
