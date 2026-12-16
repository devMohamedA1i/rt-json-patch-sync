# rt-json-patch-sync

RFC-6902 JSON Patch diff/apply engine with inverse patch generation for realtime state sync. A TypeScript package for realtime sync, state machines, and presence that runs locally, with a test suite designed to pass completely offline.

## Problem

Syncing whole documents wastes bandwidth and loses concurrent edits. JSON Patch ships minimal ops — add/remove/replace/move/copy/test — computed here by structural diff.

## Quickstart

1. Install:

```bash
npm install
```

2. Use it:

```ts
import { diff, applyPatch } from 'rt-json-patch-sync';

const ops = diff(before, after);
const next = applyPatch(before, ops);
```

3. Run checks:

```bash
npm run lint && npm test && npm run build
```

## Architecture

Diff recurses objects key-by-key and trims common array prefix/suffix before recursing the middle. Pointers escape `~`/`/` per RFC 6901. `invertPatch` walks ops against the original document, recording old values so patches can be undone.

## Usage

```ts
import { invertPatch } from 'rt-json-patch-sync';

const undo = invertPatch(doc, ops);
```

## License

Apache-2.0. See [LICENSE](LICENSE).
