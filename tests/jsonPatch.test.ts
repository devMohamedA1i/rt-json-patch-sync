import { describe, expect, it } from 'vitest';
import { applyPatch, diff, invertPatch } from '../src/jsonPatch';
import type { JsonValue } from '../src/jsonPatch';

const BEFORE = { name: 'ada', tags: ['a', 'b'], nested: { x: 1, y: 2 } } as JsonValue;
const AFTER = { name: 'ada', tags: ['a', 'c', 'd'], nested: { x: 9 }, extra: true } as JsonValue;

describe('json patch sync', () => {
  it('diffs and applies round-trip', () => {
    const ops = diff(BEFORE, AFTER);
    expect(applyPatch(BEFORE, ops)).toEqual(AFTER);
    expect(ops.some((o) => o.op === 'replace' && o.path === '/nested/x')).toBe(true);
  });

  it('inverts patches', () => {
    const ops = diff(BEFORE, AFTER);
    const inverse = invertPatch(BEFORE, ops);
    expect(applyPatch(AFTER, inverse)).toEqual(BEFORE);
  });

  it('supports move/copy/test ops', () => {
    const doc = { a: { v: 1 } } as JsonValue;
    const out = applyPatch(doc, [
      { op: 'copy', from: '/a', path: '/b' },
      { op: 'test', path: '/b/v', value: 1 },
      { op: 'move', from: '/a', path: '/c' },
    ]);
    expect(out).toEqual({ b: { v: 1 }, c: { v: 1 } });
  });
});
