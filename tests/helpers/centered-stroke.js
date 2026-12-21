const { PNG } = require('pngjs');
const assert = require('node:assert/strict');

const cases = ['solid', 'dashed', 'horizontal', 'vertical', 'missing', 'corrupt'];
function strokeFixture(kind) {
  const url = `https://assets.lanhuapp.com/${kind}.png`;
  const width = kind === 'vertical' ? 2 : 100;
  const height = kind === 'horizontal' ? 2 : kind === 'vertical' ? 100 : 20;
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const edge = !x || !y || x === width - 1 || y === height - 1;
    let alpha = edge ? 128 : 255;
    if (kind === 'dashed' && !y && x % 10 < 5) alpha = 0;
    if ((height === 2 && y) || (width === 2 && x)) alpha = 64;
    png.data[(y * width + x) * 4 + 3] = alpha;
  }
  const bytes = kind === 'missing' ? null : kind === 'corrupt' ? Buffer.from('not a PNG') : PNG.sync.write(png);
  const info = ['first', 'second'].map((id, i) => ({
    id, type: 'shape', ddsType: 'rectangle', isClosed: true, ddsImage: { imageUrl: url },
    layerOriginFrame: { x: 1, y: 1 + i * 20, width: 98, height: 18 },
    ddsOriginFrame: { x: 0, y: i * 20, width: 100, height: 20 },
    points: [[1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => ({
      point: { x, y }, hasCurveFrom: false, hasCurveTo: false, curveMode: 1, cornerRadius: 2,
    })),
    fills: [{ type: 'color', color: { r: 255, g: 255, b: 255, a: 1 } }],
    borders: [{ type: 'color', position: 'center', thickness: 1, color: { r: 0, g: 0, b: 0, a: 1 } }],
  }));
  info[1].hasClippingMask = true;
  const children = info.map(({ id, layerOriginFrame: frame }) => ({
    type: 'lanhublock', layerId: id, rowDims: { left: frame.x, top: frame.y, width: 98, height: 18 },
    props: { style: { width: 98, height: 18, boxSizing: 'border-box',
      borderRadius: '2px', backgroundColor: 'rgba(255,255,255,1)', border: '1px solid rgba(0,0,0,1)' } },
  }));
  children.push({ type: 'lanhublock', props: { style: { width: 98, height: 18,
    background: `url(${url}) -1px -1px no-repeat`, backgroundSize: '100px 20px' } } });
  return { url, bytes, imageData: { ArtboardID: 'artboard', info }, schema: {
    type: 'lanhupage', layerId: 'artboard', props: { style: { width: 100, height: 80 } }, children,
  } };
}

function assertStrokeOutput(kind, root) {
  assert.equal(root.children.length, 3);
  assert.equal(root.children[1].style.overflow, 'hidden');
  for (const { style } of root.children.slice(0, 2)) {
    if (kind === 'solid') {
      assert.equal(style.border, '1px solid rgba(0, 0, 0, 0.5)');
      assert.equal(style.boxShadow, '0 0 0 1px rgba(0, 0, 0, 0.5)');
    } else {
      assert.equal(style.border, '1px solid rgba(0,0,0,1)');
      assert.equal(style.boxShadow, undefined);
    }
  }
  if (kind !== 'solid') assert.ok(root.children[2].style.background.includes(`${kind}.png`));
}
module.exports = { cases, strokeFixture, assertStrokeOutput };
