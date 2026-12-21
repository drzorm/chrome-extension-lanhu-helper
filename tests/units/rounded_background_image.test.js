const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveRoundedBackgroundImage } = require('../../src/core/conversion/rules/layout/rounded-background-image.mts');

const url = 'https://assets.test/rounded.png';
const fact = (verified = true) => ({
  'shape:card': {
    layer: {
      id: 'card',
      ddsImage: { imageUrl: url, size: { width: 343, height: 84 } },
      layerOriginFrame: { x: 16, y: 207, width: 343, height: 84 },
      roundedCornersVerified: verified,
    },
    color: 'rgba(255,255,255,1)',
    radius: 8,
    circle: false,
  },
});
const node = { type: 'lanhublock', layerId: 'card' };
const style = { width: 343, height: 84, background: `url(${url}) 100% no-repeat`, backgroundSize: '100% 100%' };

test('verified transparent corners turn a solid background shape into radius CSS', () => {
  assert.deepEqual(resolveRoundedBackgroundImage(node, fact(), style, 'background'), {
    backgroundColor: 'rgba(255,255,255,1)',
    borderRadius: '8px',
  });
});

test('unverified corners or mismatched URL keep the bitmap', () => {
  assert.equal(resolveRoundedBackgroundImage(node, fact(false), style, 'background'), null);
  assert.equal(resolveRoundedBackgroundImage(node, fact(), { ...style, background: 'url(https://other.test/x.png)' }, 'background'), null);
});

const perCornerFact = (radii, verified = true) => ({
  'shape:card': {
    ...fact(verified)['shape:card'],
    radius: undefined,
    radii,
  },
});

test('per-corner radii become a four-value border radius in CSS corner order', () => {
  assert.deepEqual(resolveRoundedBackgroundImage(node, perCornerFact([2, 0, 0, 2]), style, 'background'), {
    backgroundColor: 'rgba(255,255,255,1)',
    borderRadius: '2px 0px 0px 2px',
  });
  assert.deepEqual(resolveRoundedBackgroundImage(node, perCornerFact([0, 2, 2, 0]), style, 'background'), {
    backgroundColor: 'rgba(255,255,255,1)',
    borderRadius: '0px 2px 2px 0px',
  });
});

test('a non-mask solid shape with an inside solid border emits an inset ring', () => {
  const source = fact(true);
  const layer = source['shape:card'].layer;
  layer.hasClippingMask = false;
  layer.ddsOriginFrame = { x: 16, y: 278, width: 343, height: 299 };
  layer.layerOriginFrame = { x: 16, y: 278, width: 343, height: 299 };
  layer.ddsImage = { imageUrl: url, size: { width: 343, height: 299 } };
  source['shape:card'].color = 'rgba(255,255,255,1)';
  source['shape:card'].boxShadow = 'inset 0 0 0 1px rgba(76,145,255,1)';
  const autoHeightNode = { ...node, rowDims: { left: 16, top: 278, width: 343, height: 299 } };
  assert.deepEqual(
    resolveRoundedBackgroundImage(autoHeightNode, source, { ...style, width: 343, height: undefined }, 'background'),
    {
      backgroundColor: 'rgba(255,255,255,1)',
      boxShadow: 'inset 0 0 0 1px rgba(76,145,255,1)',
      borderRadius: '8px',
    }
  );
  assert.equal(
    resolveRoundedBackgroundImage(node, source, { ...style, width: 343, height: undefined }, 'background'),
    null
  );
});

test('per-corner evidence still needs verified corners and a positive radius', () => {
  assert.equal(resolveRoundedBackgroundImage(node, perCornerFact([2, 0, 0, 2], false), style, 'background'), null);
  assert.equal(resolveRoundedBackgroundImage(node, perCornerFact([0, 0, 0, 0]), style, 'background'), null);
  assert.equal(resolveRoundedBackgroundImage(node, perCornerFact([2, 0, 0]), style, 'background'), null);
});

const gradientFact = (over = {}) => ({
  'shape:card': {
    kind: 'gradient',
    mask: false,
    layer: {
      id: 'card',
      ddsImage: { imageUrl: url, size: { width: 343, height: 84 } },
      ddsOriginFrame: { x: 16, y: 207, width: 343, height: 84 },
      roundedCornersVerified: true,
    },
    background: 'linear-gradient(0deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0.05) 114%)',
    radii: [0, 0, 0, 0],
    ...over,
  },
});

test('a non-mask gradient shape background becomes a CSS background', () => {
  assert.deepEqual(resolveRoundedBackgroundImage(node, gradientFact(), style, 'background'), {
    background: 'linear-gradient(0deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0.05) 114%)',
  });
  const rounded = gradientFact({ radii: [8, 8, 8, 8], boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.9)' });
  assert.deepEqual(resolveRoundedBackgroundImage(node, rounded, style, 'background'), {
    background: 'linear-gradient(0deg, rgba(255,255,255,1) 0%, rgba(255,255,255,0.05) 114%)',
    boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.9)',
    borderRadius: '8px 8px 8px 8px',
  });
  assert.equal(resolveRoundedBackgroundImage(node, gradientFact({ mask: true }), style, 'background'), null);
});

test('a rounded gradient background still needs verified corners', () => {
  const rounded = gradientFact({ radii: [8, 8, 8, 8] });
  rounded['shape:card'].layer.roundedCornersVerified = false;
  assert.equal(resolveRoundedBackgroundImage(node, rounded, style, 'background'), null);
});
