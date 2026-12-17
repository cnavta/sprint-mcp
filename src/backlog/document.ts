/**
 * Backlog documents: load, locate items, save safely (sprint-28-cv773z BL-002)
 *
 * - Loading refuses files that are not valid YAML and explains the likely
 *   cause (hand-editing mistakes account for every parse failure seen in
 *   real backlogs).
 * - Items are found through the config's itemsPath candidates.
 * - Saving checks that nobody changed the file since it was loaded, then
 *   writes a temp file and renames it into place, so a failed write never
 *   leaves a half-written backlog.
 */

import { createHash } from 'crypto';
import { existsSync } from 'fs';
import { readFile, rename, writeFile, unlink } from 'fs/promises';
import { basename, dirname, join } from 'path';
import { isMap, isSeq, parseDocument, type Document } from 'yaml';
import { resolveBacklogConfig, splitPath, type BacklogConfig } from './config.js';
import { YamlSpliceEditor, type PathSeg } from './yaml-splice.js';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The file is not valid YAML */
export class BacklogParseError extends Error {
  constructor(
    public readonly path: string,
    public readonly line: number | null,
    public readonly column: number | null,
    public readonly likelyCause: string | null,
    public readonly yamlMessage: string
  ) {
    super(
      `${path}${line !== null ? `:${line}${column !== null ? `:${column}` : ''}` : ''} is not valid YAML` +
        `${likelyCause ? `: ${likelyCause}` : ''}. Fix it by hand; nothing was written. (YAML: ${yamlMessage})`
    );
    this.name = 'BacklogParseError';
  }
}

/** The file changed on disk after it was loaded */
export class ConcurrentEditError extends Error {
  constructor(path: string) {
    super(`${path} changed on disk since it was read; nothing was written. Re-run the command.`);
    this.name = 'ConcurrentEditError';
  }
}

/** The backlog's structure doesn't match the config */
export class BacklogShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BacklogShapeError';
  }
}

export interface LoadedBacklog {
  path: string;
  text: string;
  /** sha256 of text, for the concurrent-edit check */
  hash: string;
  doc: Document;
  /** Plain data view */
  data: Rec;
  config: BacklogConfig;
  /** Path segments of the item list found, or null when none of itemsPath exists */
  itemsPath: string[] | null;
}

export interface BacklogItem {
  id: string;
  index: number;
  /** Path of the item mapping in the document */
  path: PathSeg[];
  data: Rec;
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * Explain a YAML parse error in terms of the usual hand-editing mistakes
 */
export function diagnoseYamlError(text: string, message: string, line: number | null): string | null {
  if (/multiple documents/i.test(message)) {
    return "the file holds more than one YAML document (a '---' line); a backlog must be a single document";
  }
  if (/must be unique/i.test(message)) {
    return 'a key appears twice in the same mapping (often from appending a block instead of editing it)';
  }
  const src = line !== null ? (text.split('\n')[line - 1] ?? '') : '';
  const value = src.replace(/^\s*(?:-\s+)?(?:[^:'"\s][^:]*:\s+)?/, '');
  if (/^`/.test(value) || /reserved character `/.test(message)) return 'a value starts with a backtick (`); put the value in quotes';
  if (/^@/.test(value) || /reserved character @/.test(message)) return "a value starts with '@'; put the value in quotes";
  if (/^[>|][^\s-+0-9]/.test(value) || /Block scalar header/i.test(message)) {
    return "a value starts with '>' or '|', which YAML reads as a block text marker; put the value in quotes";
  }
  if (/flow-map|flow-seq|flow collection/i.test(message) || /[{}[\]]/.test(value)) {
    return "a value contains '{', '}', '[' or ']'; put the value in quotes";
  }
  if (/Nested mappings|Unexpected scalar|implicit map key|compact mapping/i.test(message) || /: /.test(value)) {
    return "a value contains ': ' (or starts a nested mapping on the same line); put the value in quotes";
  }
  if (/same column|indent/i.test(message)) return 'the indentation is inconsistent';
  return null;
}

/** Parse backlog text; throws BacklogParseError with a likely cause */
export function parseBacklogText(text: string, path: string): Document {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) {
    const err = doc.errors[0];
    const line = err.linePos?.[0]?.line ?? null;
    const col = err.linePos?.[0]?.col ?? null;
    const message = err.message.split('\n')[0];
    throw new BacklogParseError(path, line, col, diagnoseYamlError(text, message, line), message);
  }
  return doc;
}

/** Find the item list: the first itemsPath candidate that exists */
function locateItems(doc: Document, config: BacklogConfig): string[] | null {
  for (const candidate of config.itemsPath) {
    const segs = splitPath(candidate);
    const node = doc.getIn(segs, true);
    if (node !== undefined) {
      if (!isSeq(node)) throw new BacklogShapeError(`${candidate} is not a list`);
      return segs;
    }
  }
  return null;
}

/** Profile named in the backlog itself (`meta.profile` under the base config's metaPath, or top-level `profile`) */
function profileFromData(data: Rec, base: BacklogConfig): string | null {
  const meta = base.metaPath ? getPath(data, splitPath(base.metaPath)) : undefined;
  const p = isRec(meta) ? meta.profile : data.profile;
  return typeof p === 'string' && p.trim() !== '' ? p : null;
}

export function getPath(data: unknown, path: PathSeg[]): unknown {
  let cur = data;
  for (const seg of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<PathSeg, unknown>)[seg];
  }
  return cur;
}

/** Build a LoadedBacklog from text (used by load and by tests) */
export function backlogFromText(
  text: string,
  path: string,
  options: { section?: unknown; profile?: string | null } = {}
): LoadedBacklog {
  const doc = parseBacklogText(text, path);
  if (doc.contents !== null && !isMap(doc.contents)) throw new BacklogShapeError(`${path} is not a YAML mapping`);
  const data = (doc.toJS() ?? {}) as Rec;
  const base = resolveBacklogConfig(options.section);
  const profile = options.profile ?? profileFromData(data, base);
  const config = profile ? resolveBacklogConfig(options.section, profile) : base;
  return { path, text, hash: sha256(text), doc, data, config, itemsPath: locateItems(doc, config) };
}

/** Load a backlog file */
export async function loadBacklog(path: string, options: { section?: unknown; profile?: string | null } = {}): Promise<LoadedBacklog> {
  const text = await readFile(path, 'utf-8');
  return backlogFromText(text, path, options);
}

/** The items of a backlog, with their IDs (empty when there is no item list) */
export function listItems(lb: LoadedBacklog): BacklogItem[] {
  if (!lb.itemsPath) return [];
  const raw = getPath(lb.data, lb.itemsPath);
  if (!Array.isArray(raw)) return [];
  const idField = lb.config.fields.id;
  return raw.map((entry, index) => ({
    id: isRec(entry) && entry[idField] !== undefined && entry[idField] !== null ? String(entry[idField]) : '',
    index,
    path: [...lb.itemsPath!, index],
    data: isRec(entry) ? entry : {},
  }));
}

/** Start an edit of a loaded backlog */
export function editBacklog(lb: LoadedBacklog): YamlSpliceEditor {
  return new YamlSpliceEditor(lb.text, lb.doc);
}

/**
 * Write new text for a loaded backlog
 *
 * Refuses when the file changed since it was loaded. Writes a temp file next
 * to the target and renames it, so readers never see a partial file.
 */
export async function saveBacklog(lb: LoadedBacklog, newText: string): Promise<void> {
  if (existsSync(lb.path)) {
    const current = await readFile(lb.path, 'utf-8');
    if (sha256(current) !== lb.hash) throw new ConcurrentEditError(lb.path);
  } else if (lb.text !== '') {
    throw new ConcurrentEditError(lb.path);
  }
  // The new text must parse; YamlSpliceEditor already checked its content
  parseBacklogText(newText, lb.path);
  const tmp = join(dirname(lb.path), `.${basename(lb.path)}.${process.pid}.${Date.now()}.tmp`);
  try {
    await writeFile(tmp, newText, 'utf-8');
    await rename(tmp, lb.path);
  } catch (error) {
    await unlink(tmp).catch(() => undefined);
    throw error;
  }
}

/** Create a new backlog file; refuses to overwrite (exclusive create) */
export async function createBacklogFile(path: string, text: string): Promise<void> {
  parseBacklogText(text, path);
  try {
    await writeFile(path, text, { encoding: 'utf-8', flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new BacklogShapeError(`${path} already exists; nothing was written`);
    throw error;
  }
}
