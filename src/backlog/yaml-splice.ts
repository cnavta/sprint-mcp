/**
 * Comment-preserving YAML edits by splicing (sprint-28-cv773z BL-002)
 *
 * Re-serializing a whole document with the `yaml` library changes the
 * formatting of 40% of real backlogs (inline comment spacing, flow padding,
 * multi-line plain scalars). This editor changes only the text of the fields
 * it edits:
 *
 * - setting a field replaces that `key: value` pair's text, or inserts a new
 *   pair after the mapping's last pair;
 * - appending to a block list inserts the new entries after its last entry;
 * - inserting into the item list adds the item after a given item.
 *
 * Everything else, including comments, blank lines and quoting, stays byte
 * for byte. render() re-parses the result and checks that it equals the
 * intended data; any difference is an error, so a write never changes more
 * than it should.
 */

import {
  Document,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  type Node,
  type Pair,
  type Scalar,
  type ToStringOptions,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';

export type PathSeg = string | number;

/** The edit could not be expressed or would change more than intended */
export class BacklogEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BacklogEditError';
  }
}

type FieldOp = { mapPath: PathSeg[]; key: string; mode: 'set' | 'append'; values: unknown[] };
type ItemInsert = { seqPath: PathSeg[]; afterIndex: number; values: unknown[] };
type Patch = { start: number; end: number; text: string; rank: number };

/** Deep copy of plain YAML data (structuredClone crosses realms under test runners) */
export function cloneData<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => cloneData(v)) as T;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = cloneData(v);
    return out as T;
  }
  return value;
}

/** Structural equality of plain YAML data (ignores prototypes) */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameData(v, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return Number.isNaN(a) && Number.isNaN(b);
}

/** Formatting options inferred from the file, so new text looks like the old */
export function inferFormat(text: string): ToStringOptions {
  let indent = 2;
  const nestedKeys = [...text.matchAll(/^( +)(?:- )?[A-Za-z_"'][^:\n]*:(?: |$)/gm)].map((m) => m[1].length).filter((n) => n > 0);
  if (nestedKeys.length > 0) indent = Math.max(1, Math.min(8, Math.min(...nestedKeys)));
  const seqUnderKey = text.match(/^([ ]*)[^\s#-][^\n]*:[ \t]*\n(?:[ \t]*#[^\n]*\n)*([ ]*)- /m);
  const indentSeq = seqUnderKey ? seqUnderKey[2].length > seqUnderKey[1].length : true;
  const padded = /[[{] [^\]}\s]/.test(text);
  const unpadded = /[[{][^\]}\s]/.test(text.replace(/^\s*#.*$/gm, ''));
  return {
    indent,
    indentSeq,
    lineWidth: 0,
    minContentWidth: 0,
    flowCollectionPadding: padded && !unpadded,
    nullStr: /:[ \t]+~[ \t]*$/m.test(text) ? '~' : 'null',
  };
}

const lineStart = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1;
const lineEnd = (text: string, pos: number) => {
  const i = text.indexOf('\n', pos);
  return i === -1 ? text.length : i;
};

/** End of a node's content, before trailing whitespace and newlines */
function contentEnd(text: string, node: Node, floor: number): number {
  let end = node.range ? node.range[1] : floor;
  while (end > floor && /\s/.test(text[end - 1])) end--;
  return end;
}

function keyOf(pair: Pair): string | null {
  return isScalar(pair.key) ? String((pair.key as Scalar).value) : null;
}

function getAt(data: unknown, path: PathSeg[]): unknown {
  let cur = data;
  for (const seg of path) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<PathSeg, unknown>)[seg];
  }
  return cur;
}

export class YamlSpliceEditor {
  private readonly fieldOps = new Map<string, FieldOp>();
  private readonly inserts: ItemInsert[] = [];
  private readonly expectedData: unknown;
  private readonly format: ToStringOptions;

  constructor(private readonly text: string, private readonly doc: Document) {
    this.expectedData = cloneData(doc.toJS());
    this.format = inferFormat(text);
  }

  /** The data the document should hold after render() */
  expected(): unknown {
    return this.expectedData;
  }

  /** Whether any edit has been recorded */
  hasChanges(): boolean {
    return this.fieldOps.size > 0 || this.inserts.length > 0;
  }

  /** Set `key` of the mapping at mapPath (adds the key when missing) */
  set(mapPath: PathSeg[], key: string, value: unknown): void {
    const target = this.mapAt(mapPath);
    target[key] = cloneData(value);
    this.fieldOps.set(JSON.stringify([mapPath, key]), { mapPath, key, mode: 'set', values: [cloneData(value)] });
  }

  /** Append values to the list at `key` of the mapping at mapPath (created when missing or null) */
  append(mapPath: PathSeg[], key: string, ...values: unknown[]): void {
    const target = this.mapAt(mapPath);
    const current = target[key];
    if (current !== undefined && current !== null && !Array.isArray(current)) {
      throw new BacklogEditError(`${[...mapPath, key].join('.')} is not a list`);
    }
    target[key] = [...((current as unknown[] | null | undefined) ?? []), ...cloneData(values)];
    const id = JSON.stringify([mapPath, key]);
    const existing = this.fieldOps.get(id);
    if (existing && existing.mode === 'set') {
      existing.values = [target[key]];
    } else if (existing) {
      existing.values.push(...cloneData(values));
    } else {
      this.fieldOps.set(id, { mapPath, key, mode: 'append', values: cloneData(values) });
    }
  }

  /** Insert values into the list at seqPath after the entry at afterIndex (-1 = at the end) */
  insert(seqPath: PathSeg[], afterIndex: number, ...values: unknown[]): void {
    const list = getAt(this.expectedData, seqPath);
    if (!Array.isArray(list)) throw new BacklogEditError(`${seqPath.join('.')} is not a list`);
    const originalLength = (getAt(this.doc.toJS(), seqPath) as unknown[]).length;
    const at = afterIndex < 0 || afterIndex >= originalLength - 1 ? -1 : afterIndex;
    // Position in the expected list: after the original entry plus anything inserted there earlier
    const earlier = this.inserts.filter((i) => JSON.stringify(i.seqPath) === JSON.stringify(seqPath) && i.afterIndex !== -1 && i.afterIndex <= at);
    const offset = earlier.reduce((n, i) => n + i.values.length, 0);
    const pos = at === -1 ? list.length : at + 1 + offset;
    list.splice(pos, 0, ...cloneData(values));
    const same = this.inserts.find((i) => JSON.stringify(i.seqPath) === JSON.stringify(seqPath) && i.afterIndex === at);
    if (same) same.values.push(...cloneData(values));
    else this.inserts.push({ seqPath, afterIndex: at, values: cloneData(values) });
  }

  /**
   * Produce the edited text and check it
   *
   * @throws BacklogEditError when the result does not parse or does not equal the intended data
   */
  render(): string {
    if (!this.hasChanges()) return this.text;
    const patches: Patch[] = [];
    for (const op of this.fieldOps.values()) patches.push(...this.fieldPatches(op));
    for (const ins of this.inserts) patches.push(...this.insertPatches(ins));

    patches.sort((a, b) => b.start - a.start || b.rank - a.rank);
    for (let i = 1; i < patches.length; i++) {
      if (patches[i].end > patches[i - 1].start && patches[i].start !== patches[i - 1].start) {
        throw new BacklogEditError('Two edits overlap in the same part of the file; apply them separately');
      }
    }
    let out = this.text;
    for (const p of patches) out = out.slice(0, p.start) + p.text + out.slice(p.end);

    const check = parseDocument(out);
    if (check.errors.length > 0) {
      throw new BacklogEditError(`The edit would produce invalid YAML (${check.errors[0].message.split('\n')[0]}); nothing was written`);
    }
    if (!sameData(check.toJS(), this.expectedData)) {
      throw new BacklogEditError('The edited file would not hold exactly the intended data; nothing was written');
    }
    return out;
  }

  // ---------------------------------------------------------------------

  private mapAt(path: PathSeg[]): Record<string, unknown> {
    const v = getAt(this.expectedData, path);
    if (v === null || typeof v !== 'object' || Array.isArray(v)) {
      throw new BacklogEditError(`${path.join('.') || '(document)'} is not a mapping`);
    }
    return v as Record<string, unknown>;
  }

  private nodeAt(path: PathSeg[]): Node | null {
    if (path.length === 0) return (this.doc.contents as Node | null) ?? null;
    return (this.doc.getIn(path, true) as Node | undefined) ?? null;
  }

  /** Column of the mapping's keys */
  private mapColumn(map: YAMLMap): number {
    const first = map.items[0];
    const start = (first.key as Node).range![0];
    return start - lineStart(this.text, start);
  }

  /** Render `key: value` at column 0; continuation lines get `col` spaces */
  private renderPair(key: string, value: unknown, col: number, styleFrom?: Node | null): string {
    const doc = new Document({});
    const node = doc.createNode(value) as Node;
    if (styleFrom && isSeq(styleFrom) && styleFrom.flow && isSeq(node) && (node as YAMLSeq).items.every((n) => isScalar(n))) {
      (node as YAMLSeq).flow = true;
    }
    if (styleFrom && isScalar(styleFrom) && isScalar(node) && typeof value === 'string' && !value.includes('\n')) {
      const t = (styleFrom as Scalar).type;
      if (t === 'QUOTE_DOUBLE' || t === 'QUOTE_SINGLE') (node as Scalar).type = t;
    }
    doc.contents = doc.createNode({}) as YAMLMap;
    (doc.contents as YAMLMap).set(doc.createNode(key), node);
    const rendered = doc.toString(this.format).replace(/\n$/, '');
    return rendered.split('\n').map((line, i) => (i === 0 || line === '' ? line : ' '.repeat(col) + line)).join('\n');
  }

  /** Render list entries at column 0 ("- …"); every line gets `col` spaces */
  private renderEntries(values: unknown[], col: number): string {
    const doc = new Document(values);
    const rendered = doc.toString(this.format).replace(/\n$/, '');
    return rendered.split('\n').map((line) => (line === '' ? line : ' '.repeat(col) + line)).join('\n');
  }

  private fieldPatches(op: FieldOp): Patch[] {
    const map = this.nodeAt(op.mapPath);
    if (!isMap(map)) throw new BacklogEditError(`${op.mapPath.join('.')} is not a mapping in the file`);
    if (map.flow) throw new BacklogEditError(`${op.mapPath.join('.')} is a flow mapping ({…}); edit it by hand`);
    const pair = map.items.find((p) => keyOf(p) === op.key) as Pair<Node, Node | null> | undefined;
    const col = map.items.length > 0 ? this.mapColumn(map) : 0;

    if (op.mode === 'append' && pair && isSeq(pair.value) && !pair.value.flow && pair.value.items.length > 0) {
      const seq = pair.value as YAMLSeq<Node>;
      const firstStart = seq.items[0].range![0];
      const prefix = this.text.slice(lineStart(this.text, firstStart), firstStart);
      const dashCol = prefix.lastIndexOf('-');
      if (dashCol < 0) throw new BacklogEditError(`Cannot find the list markers of ${op.key}`);
      const last = seq.items[seq.items.length - 1];
      const at = lineEnd(this.text, contentEnd(this.text, last, last.range![0]));
      return [{ start: at, end: at, text: '\n' + this.renderEntries(op.values, dashCol), rank: 1 }];
    }

    const newValue = getAt(this.expectedData, [...op.mapPath, op.key]);
    if (pair) {
      const keyNode = pair.key as Node;
      const start = keyNode.range![0];
      const keyEnd = keyNode.range![1];
      // Replace through the end of the value (or the colon when there is no value node)
      let end = pair.value?.range ? Math.max(contentEnd(this.text, pair.value, keyEnd), keyEnd) : keyEnd;
      if (end === keyEnd && this.text[end] === ':') end += 1;
      return [{ start, end, text: this.renderPair(op.key, newValue, col, pair.value), rank: 0 }];
    }
    if (map.items.length === 0) throw new BacklogEditError(`${op.mapPath.join('.')} is an empty mapping; edit it by hand`);
    const lastPair = map.items[map.items.length - 1] as Pair<Node, Node | null>;
    const lastNode = (lastPair.value ?? lastPair.key) as Node;
    const at = lineEnd(this.text, contentEnd(this.text, lastNode, (lastPair.key as Node).range![1]));
    return [{ start: at, end: at, text: '\n' + ' '.repeat(col) + this.renderPair(op.key, newValue, col), rank: 1 }];
  }

  private insertPatches(ins: ItemInsert): Patch[] {
    const seq = this.nodeAt(ins.seqPath);
    if (!isSeq(seq)) throw new BacklogEditError(`${ins.seqPath.join('.')} is not a list in the file`);
    if (seq.flow || seq.items.length === 0) {
      // `items: []` or a flow list: rewrite the whole field as a block list
      const parentPath = ins.seqPath.slice(0, -1);
      const key = String(ins.seqPath[ins.seqPath.length - 1]);
      return this.fieldPatches({ mapPath: parentPath, key, mode: 'set', values: [] });
    }
    const items = seq.items as Node[];
    const firstStart = items[0].range![0];
    const prefix = this.text.slice(lineStart(this.text, firstStart), firstStart);
    const dashCol = prefix.lastIndexOf('-');
    if (dashCol < 0) throw new BacklogEditError(`Cannot find the list markers of ${ins.seqPath.join('.')}`);
    const after = items[ins.afterIndex === -1 ? items.length - 1 : ins.afterIndex];
    const at = lineEnd(this.text, contentEnd(this.text, after, after.range![0]));
    let blank = false;
    if (items.length >= 2) {
      const gap = this.text.slice(contentEnd(this.text, items[0], items[0].range![0]), items[1].range![0]);
      blank = /\n[ \t]*\n/.test(gap);
    }
    const sep = blank ? '\n\n' : '\n';
    const text = ins.values.map((v) => sep + this.renderEntries([v], dashCol)).join('');
    return [{ start: at, end: at, text, rank: 2 }];
  }
}
