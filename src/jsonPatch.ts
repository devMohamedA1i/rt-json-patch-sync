export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface PatchOp {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test';
  path: string;
  value?: JsonValue;
  from?: string;
}

function parsePointer(path: string): string[] {
  if (path === '') return [];
  if (!path.startsWith('/')) throw new Error(`invalid JSON pointer: ${path}`);
  return path.slice(1).split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function escapeToken(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function getAt(doc: JsonValue, path: string): JsonValue {
  let current: JsonValue = doc;
  for (const token of parsePointer(path)) {
    if (Array.isArray(current)) {
      const index = token === '-' ? current.length - 1 : Number(token);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        throw new Error(`cannot resolve pointer ${path}`);
      }
      current = current[index]!;
    } else if (current && typeof current === 'object') {
      if (!(token in (current as Record<string, JsonValue>))) {
        throw new Error(`cannot resolve pointer ${path}`);
      }
      current = (current as Record<string, JsonValue>)[token]!;
    } else {
      throw new Error(`cannot resolve pointer ${path}`);
    }
  }
  return current;
}

function parentOf(doc: JsonValue, tokens: string[]): { parent: JsonValue; key: string } {
  let current: JsonValue = doc;
  for (const token of tokens.slice(0, -1)) {
    current = Array.isArray(current)
      ? current[Number(token)]!
      : (current as Record<string, JsonValue>)[token]!;
  }
  return { parent: current, key: tokens[tokens.length - 1]! };
}

function removeAtPath(doc: JsonValue, path: string): void {
  const tokens = parsePointer(path);
  if (!tokens.length) return;
  const { parent, key } = parentOf(doc, tokens);
  if (Array.isArray(parent)) parent.splice(Number(key), 1);
  else if (parent && typeof parent === 'object') delete (parent as Record<string, JsonValue>)[key];
}

export function applyPatch<T extends JsonValue>(doc: T, ops: PatchOp[]): T {
  let result = clone(doc) as JsonValue;
  for (const op of ops) {
    const tokens = parsePointer(op.path);
    if (tokens.length === 0) {
      if (op.op === 'remove') result = null;
      else if (op.value !== undefined) result = clone(op.value);
      continue;
    }
    const { parent, key } = parentOf(result, tokens);
    if (Array.isArray(parent)) {
      const index = key === '-' ? parent.length : Number(key);
      if (op.op === 'add') parent.splice(index, 0, clone(op.value!) as JsonValue);
      else if (op.op === 'remove') parent.splice(index, 1);
      else if (op.op === 'replace') parent[index] = clone(op.value!) as JsonValue;
      else if (op.op === 'move' || op.op === 'copy') {
        const value = clone(getAt(result, op.from!));
        if (op.op === 'move') removeAtPath(result, op.from!);
        const target = parentOf(result, tokens);
        const targetParent = target.parent as JsonValue[];
        const targetIndex = target.key === '-' ? targetParent.length : Number(target.key);
        targetParent.splice(targetIndex, 0, value);
      } else if (op.op === 'test') {
        if (JSON.stringify(parent[index]) !== JSON.stringify(op.value)) {
          throw new Error(`test failed at ${op.path}`);
        }
      }
    } else if (parent && typeof parent === 'object') {
      const obj = parent as Record<string, JsonValue>;
      if (op.op === 'add' || op.op === 'replace') obj[key] = clone(op.value!) as JsonValue;
      else if (op.op === 'remove') delete obj[key];
      else if (op.op === 'move' || op.op === 'copy') {
        const value = clone(getAt(result, op.from!));
        if (op.op === 'move') removeAtPath(result, op.from!);
        obj[key] = value;
      } else if (op.op === 'test') {
        if (JSON.stringify(obj[key]) !== JSON.stringify(op.value)) {
          throw new Error(`test failed at ${op.path}`);
        }
      }
    }
  }
  return result as T;
}

function diffInto(a: JsonValue, b: JsonValue, path: string, ops: PatchOp[]): void {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    let prefix = 0;
    while (prefix < a.length && prefix < b.length &&
           JSON.stringify(a[prefix]) === JSON.stringify(b[prefix])) prefix++;
    let suffix = 0;
    while (suffix < a.length - prefix && suffix < b.length - prefix &&
           JSON.stringify(a[a.length - 1 - suffix]) ===
             JSON.stringify(b[b.length - 1 - suffix])) suffix++;
    const aMid = a.slice(prefix, a.length - suffix);
    const bMid = b.slice(prefix, b.length - suffix);
    const common = Math.min(aMid.length, bMid.length);
    for (let i = 0; i < common; i++) {
      diffInto(aMid[i]!, bMid[i]!, `${path}/${prefix + i}`, ops);
    }
    for (let i = common; i < bMid.length; i++) {
      ops.push({ op: 'add', path: `${path}/${prefix + i}`, value: clone(bMid[i]!) });
    }
    for (let i = aMid.length - 1; i >= common; i--) {
      ops.push({ op: 'remove', path: `${path}/${prefix + i}` });
    }
    return;
  }
  if (a && b && typeof a === 'object' && !Array.isArray(a) &&
      typeof b === 'object' && !Array.isArray(b)) {
    const aObj = a as Record<string, JsonValue>;
    const bObj = b as Record<string, JsonValue>;
    for (const key of Object.keys(bObj)) {
      const childPath = `${path}/${escapeToken(key)}`;
      if (!(key in aObj)) ops.push({ op: 'add', path: childPath, value: clone(bObj[key]!) });
      else diffInto(aObj[key]!, bObj[key]!, childPath, ops);
    }
    for (const key of Object.keys(aObj)) {
      if (!(key in bObj)) ops.push({ op: 'remove', path: `${path}/${escapeToken(key)}` });
    }
    return;
  }
  ops.push({ op: 'replace', path, value: clone(b) });
}

export function diff(a: JsonValue, b: JsonValue): PatchOp[] {
  const ops: PatchOp[] = [];
  diffInto(a, b, '', ops);
  return ops;
}

export function invertPatch(doc: JsonValue, ops: PatchOp[]): PatchOp[] {
  const inverse: PatchOp[] = [];
  let working = clone(doc) as JsonValue;
  for (const op of ops) {
    if (op.op === 'add') {
      const tokens = parsePointer(op.path);
      let existed = false;
      let oldValue: JsonValue;
      try {
        oldValue = getAt(working, op.path);
        existed = true;
      } catch {
        existed = false;
      }
      if (existed && tokens.length && !Array.isArray((() => {
        try { return getAt(working, op.path.slice(0, op.path.lastIndexOf('/'))); }
        catch { return null; }
      })())) {
        inverse.unshift({ op: 'replace', path: op.path, value: clone(oldValue!) });
      } else {
        inverse.unshift({ op: 'remove', path: op.path });
      }
    } else if (op.op === 'remove') {
      inverse.unshift({ op: 'add', path: op.path, value: clone(getAt(working, op.path)) });
    } else if (op.op === 'replace') {
      inverse.unshift({ op: 'replace', path: op.path, value: clone(getAt(working, op.path)) });
    } else if (op.op === 'move' || op.op === 'copy') {
      inverse.unshift({ op: 'remove', path: op.path });
      if (op.op === 'move') {
        inverse.push({ op: 'add', path: op.from!, value: clone(getAt(working, op.from!)) });
      }
    }
    working = applyPatch(working, [op]);
  }
  return inverse;
}
