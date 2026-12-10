import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { validateConversionSource } from '../../src/core/source/validate-conversion-source.mts';

it('validates source graphs without cloning, rewriting key order or dropping unknown metadata', () => {
  const child = { type: 'lanhutext', data: { value: 'T' }, metadata: { z: 1, a: null } };
  const schema = { type: 'lanhublock', children: [child, child] };
  const index = Object.assign(Object.create(null), {
    'inline:child': { frame: { x: 0, y: 0, width: 1, height: 1 }, optional: undefined },
    'https://asset.test/a.png': child,
    textEffects: [],
  });
  const before = JSON.stringify([schema, index]);
  validateConversionSource(schema, { info: [child] }, index);
  expect(JSON.stringify([schema, index])).toBe(before);
  expect(schema.children[0]).toBe(child);
  expect(schema.children[1]).toBe(child);
  expect(Object.getPrototypeOf(index)).toBe(null);
  expect(index['https://asset.test/a.png']).toBe(child);
});

it('rejects non-data graphs and reports the exact path without invoking source getters', () => {
  let reads = 0;
  const getter = Object.defineProperty({}, 'children', {
    get: () => {
      reads++;
      return [];
    },
  });
  const cycle: { self?: unknown } = {};
  cycle.self = cycle;
  const bad = [
    10n,
    Symbol('x'),
    () => null,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    new Date(),
    new Map(),
    cycle,
    getter,
  ];
  for (const value of bad) {
    expect(() => validateConversionSource({ metadata: value }, null, null)).toThrow(TypeError);
    expect(() => validateConversionSource({ metadata: value }, null, null)).toThrow(/data\["metadata"\]/);
  }
  expect(reads).toBe(0);
  const symbolKey = { [Symbol('private')]: true };
  expect(() => validateConversionSource(symbolKey, null, null)).toThrow(/keys/);
  expect(() => validateConversionSource({ children: new Array(2) }, null, null)).toThrow(/dense/);
  expect(() => validateConversionSource({ children: [undefined] }, null, null)).toThrow(/array element/);
});

it('checks DDS containers and raw image/index boundaries, not rule-specific CSS or geometry', () => {
  for (const data of [
    false,
    1,
    'node',
    [],
    { children: {} },
    { children: [null] },
    { props: [] },
    { data: null },
    { style: 'color:red' },
    { rowDims: false },
    { props: { style: [] } },
  ]) {
    expect(() => validateConversionSource(data, null, null)).toThrow(/:/);
  }
  expect(() => validateConversionSource({}, [], null)).toThrow(/imageData/);
  expect(() => validateConversionSource({}, null, 'index')).toThrow(/layerDataIndex/);
  expect(() => validateConversionSource({}, null, { frameEffects: {} })).toThrow(/frameEffects/);
  // Negative/nonnumeric geometry and unsupported CSS are rule inputs, not
  // evidence that a conversion is authorized. Validation must not compile them.
  expect(() =>
    validateConversionSource(
      { style: { custom: ['x', 0] }, rowDims: { width: -1 } },
      { info: [{ type: 'unknown', width: 'raw' }] },
      { 'shape:x': null, customAlias: '' }
    )
  ).not.toThrow();
  expect(() => validateConversionSource(null, undefined, null)).not.toThrow();
});

it('accepts plain source objects from another realm but rejects class instances', () => {
  const foreign: unknown = runInNewContext('({ children: [{ data: { value: "T" } }] })');
  expect(() => validateConversionSource(foreign, {}, {})).not.toThrow();
  class CustomSource {}
  expect(() => validateConversionSource(new CustomSource(), null, null)).toThrow(/object/);
});

it('walks deep trees iteratively and allows shared subgraphs but not back edges', () => {
  const root: { children?: unknown[] } = {};
  let node = root;
  for (let index = 0; index < 12000; index++) {
    const child = {};
    node.children = [child];
    node = child;
  }
  expect(() => validateConversionSource(root, null, null)).not.toThrow();
  node.children = [root];
  expect(() => validateConversionSource(root, null, null)).toThrow(/cycle/);
});
