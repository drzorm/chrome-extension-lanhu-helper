import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createVectorPaintResolver } from '../../src/core/conversion/rules/paint/vector-paint.mts';
import { buildVectorIndex } from '../../src/core/source/build-vector-index.mts';
import { createVectorUrlKeys } from '../../src/core/source/vector-url-keys.mts';
import { createVectorAnalyzers } from '../../src/extension/vector-analyzers.mts';

// Ports the public fixture corpus never calls. Empty since the PS text/effect,
// point-text and page-band fixtures were added; keep the mechanism so a fixture that
// stops reaching a port (or a newly added port) fails here instead of silently
// narrowing coverage.
const PUBLIC_UNREACHED: string[] = [];
// Ports that are called but never return a proof. Array-valued ports require
// a nonempty result (an empty artwork/URL list is not successful evidence).
// Whole-fixture bytes and per-port fixed comparisons are separate guards.
const PUBLIC_UNPROVED: string[] = ['compile_thin_line'];

const countPorts = () => {
  const urlKeys = createVectorUrlKeys((value) => new URL(value));
  const resolveVectorStyles = createVectorPaintResolver({ urlKeys });
  const base = createVectorAnalyzers({ urlKeys, resolveVectorStyles });
  const keys = Object.keys(base);
  const counts: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]));
  const proved: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]));
  // A read returns a counting wrapper, so only actual invocations are recorded; the
  // builder's own `typeof` probe must not count as a call.
  const analyzers = new Proxy(base, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== 'function' || typeof key !== 'string') return value;
      return (...args: unknown[]) => {
        counts[key] += 1;
        const result = (value as (...callArgs: unknown[]) => unknown)(...args);
        if (Array.isArray(result) ? result.length > 0 : result) proved[key] += 1;
        return result;
      };
    },
  });
  return { analyzers, counts, proved, keys };
};

const publicFixtures = () => {
  const directory = path.join(import.meta.dirname, '../fixtures');
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(readFileSync(path.join(directory, name), 'utf8')));
};

describe('analyzer port reachability over the public corpus', () => {
  it('keeps the unreached and unproved port allowlists exact', () => {
    const { analyzers, counts, proved, keys } = countPorts();
    for (const data of publicFixtures()) buildVectorIndex(data, analyzers);
    const unreached = keys.filter((key) => counts[key] === 0).sort();
    const unproved = keys.filter((key) => proved[key] === 0).sort();
    expect(unreached).toEqual([...PUBLIC_UNREACHED].sort());
    expect(unproved).toEqual([...PUBLIC_UNPROVED].sort());
  });
});
