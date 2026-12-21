const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolveSolidBackgroundImage,
} = require('../../src/core/conversion/rules/layout/solid-background-image.mts');

const fact = {
  image: 'https://example.test/white.png',
  color: '#ffffff',
  width: 100,
  height: 50,
};
const node = () => ({ type: 'lanhublock', layerId: 1 });
const style = (overrides = {}) => ({
  width: 100,
  height: 50,
  background: 'url("https://example.test/white.png") 100% no-repeat',
  backgroundSize: '100% 100%',
  ...overrides,
});
const index = (value = fact) => ({ 'plainColor:1': value });
const resolve = (source = node(), sourceStyle = style(), sourceIndex = index()) => {
  const key = ['background', 'backgroundImage'].find((name) => typeof sourceStyle[name] === 'string');
  return resolveSolidBackgroundImage(source, sourceIndex, sourceStyle, key);
};

test('solid background fact becomes backgroundColor for a full-cover block', () => {
  assert.deepEqual(resolve(), { backgroundColor: '#ffffff' });
  assert.deepEqual(resolve(node(), style({ backgroundImage: style().background, background: undefined })), {
    backgroundColor: '#ffffff',
  });
});

test('solid background fact rejects mismatched URL, box, cover and independent paint', () => {
  assert.equal(resolve(node(), style({ background: 'url("https://example.test/other.png") 100% no-repeat' })), null);
  assert.equal(resolve(node(), style({ width: 101 })), null);
  assert.equal(resolve(node(), style({ backgroundSize: '100%' })), null);
  assert.equal(resolve(node(), style({ border: '1px solid red' })), null);
  assert.equal(resolve(node(), style({ borderRadius: '4px' })), null);
  assert.equal(resolve(node(), style({ boxShadow: '0 0 4px #000' })), null);
  assert.equal(resolve(node(), style({ transform: 'scale(1)' })), null);
  assert.equal(resolve(node(), style({ backgroundColor: '#fff' })), null);
  assert.equal(resolve(node(), style({ backgroundImage: style().background })), null);
});

test('solid background fact requires a matching unique layer fact and plain node', () => {
  assert.equal(resolve(node(), style(), {}), null);
  assert.equal(resolve(node(), style(), { 'plainColor:1': { ...fact, image: 'https://example.test/other.png' } }), null);
  assert.equal(resolve({ type: 'lanhuimage', layerId: 1 }), null);
  assert.equal(resolve({ type: 'lanhublock', layerId: 2 }), null);
  assert.equal(resolve({ type: 'lanhublock', layerId: 1, loopType: true }), null);
  assert.equal(resolve({ type: 'lanhublock', layerId: 1, styleObj: { color: 'red' } }), null);
});

test('solid background fact keeps neutral border/radius declarations only', () => {
  assert.deepEqual(resolve(node(), style({ border: 'none', borderRadius: 0, boxShadow: 'none', opacity: 1 })), {
    backgroundColor: '#ffffff',
  });
  assert.equal(resolve(node(), style({ opacity: 0.5 })), null);
});

test('padding and auto box dimensions do not change the full-cover background proof', () => {
  assert.deepEqual(resolve(node(), style({ padding: '12px 16px' })), { backgroundColor: '#ffffff' });
  assert.deepEqual(resolve(node(), style({ width: undefined, height: 'auto' })), { backgroundColor: '#ffffff' });
  assert.equal(resolve(node(), style({ width: 101 })), null);
});