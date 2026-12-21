const test = require('node:test');
const assert = require('node:assert/strict');
const {
  compileSimpleSvgSlice,
  hasDashedBorder,
  hasTransparentCorners,
  hasVerifiedRoundedCorners,
  hasTranslucentStrokeEdge,
  uniformOpaqueColor,
} = require('../../src/core/source/image-facts.mts');
const {
  resolveInlineSvgSlice,
} = require('../../src/core/conversion/rules/layout/inline-svg-slice.mts');

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="181.5px" height="81.5px">
<path fill-rule="evenodd" stroke="rgb(3, 155, 245)" stroke-width="1px" stroke-linecap="butt" stroke-linejoin="miter" fill-opacity="0.2" fill="rgb(17, 195, 231)" d="M3.505,0.500 L177.506,0.500 C179.162,0.500 180.506,1.843 180.506,3.499 L180.506,77.500 C180.506,79.156 179.162,80.499 177.506,80.499 L3.505,80.499 C1.849,80.499 0.506,79.156 0.506,77.500 L0.506,3.499 C0.506,1.843 1.849,0.500 3.505,0.500 Z"/>
</svg>`;

// The host owns the encoder (browsers pass btoa); the test mirrors it.
const frame = (width, height) => ({ width, height, encode: (text) => btoa(text) });

test('simple SVG slice is rewritten to the exact frame with a non-scaling stroke', () => {
  const result = compileSimpleSvgSlice(SVG, frame(180, 80));
  assert.ok(result);
  assert.equal(result.width, 180);
  assert.equal(result.height, 80);
  assert.equal(result.viewBox, '0.006 0 181 80.999');
  assert.match(result.background, /^url\("data:image\/svg\+xml;base64,/);
  const markup = Buffer.from(result.background.slice(result.background.indexOf(',') + 1,
    result.background.indexOf('")')), 'base64').toString('utf8');
  assert.match(markup, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="180" height="80" viewBox="0\.006 0 181 80\.999" preserveAspectRatio="none">/);
  assert.match(markup, /vector-effect="non-scaling-stroke"/);
  assert.match(markup, /stroke="rgb\(3, 155, 245\)" stroke-width="1px"/);
  assert.match(markup, /fill-opacity="0\.2" fill="rgb\(17, 195, 231\)"/);
  assert.match(markup, /d="M3\.505,0\.500 L177\.506/);
});

test('simple SVG slice rejects unsupported paths and external paint', () => {
  const at = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="181.5px" height="81.5px">${body}</svg>`;
  assert.equal(compileSimpleSvgSlice(at('<g><path d="M0,0 L10,0 Z"/></g>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(at('<path d="M0,0 L10,0 Z" transform="scale(2)"/>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(at('<path d="M0,0 L10,0 Z"/><path d="M1,1 L2,2 Z"/>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(at('<path d="M0,0 L10,0 Z" fill="url(#a)"/>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(at('<path d="m0,0 l10,0 z"/>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(at('<path d="M0,0 A5,5 0 0 0 10,10 Z"/>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(at('<path d="M0,0 L10,0 Z" stroke="red"/>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(at('<filter id="f"/>'), frame(10, 10)), null);
  assert.equal(compileSimpleSvgSlice(SVG, frame(300, 80)), null);
  assert.equal(compileSimpleSvgSlice(SVG, frame(180, 0)), null);
});

test('uniformOpaqueColor accepts only one exact fully opaque color', () => {
  assert.equal(uniformOpaqueColor(new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255])), '#ffffff');
  assert.equal(uniformOpaqueColor(new Uint8Array([255, 255, 255, 255, 254, 255, 255, 255])), null);
  assert.equal(uniformOpaqueColor(new Uint8Array([255, 255, 255, 254, 255, 255, 255, 254])), null);
  assert.equal(uniformOpaqueColor(new Uint8Array()), null);
  assert.equal(uniformOpaqueColor(new Uint8Array([1, 2, 3, 255, 1, 2, 3, 255])), '#010203');
});

test('dashed border detection uses periodic gaps on the first row', () => {
  const width = 100;
  const height = 2;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let x = 0; x < width; x++) {
    const alpha = Math.floor(x / 5) % 2 === 0 ? 128 : 0;
    const i = x * 4;
    pixels[i] = 0;
    pixels[i + 1] = 107;
    pixels[i + 2] = 255;
    pixels[i + 3] = alpha;
  }
  assert.equal(hasDashedBorder(pixels, width, height), true);
  for (let x = 0; x < width; x++) pixels[x * 4 + 3] = 128;
  assert.equal(hasDashedBorder(pixels, width, height), false);
  assert.equal(hasTranslucentStrokeEdge(pixels, width, height), false);
  for (let x = 0; x < width; x++) pixels[(width + x) * 4 + 3] = 64;
  assert.equal(hasTranslucentStrokeEdge(pixels, width, height), true);
  for (let x = 0; x < width; x++) pixels[x * 4 + 3] = 255;
  assert.equal(hasTranslucentStrokeEdge(pixels, width, height), false);
  const vertical = new Uint8ClampedArray(2 * 100 * 4);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 2; x++) vertical[(y * 2 + x) * 4 + 3] = 128;
  assert.equal(hasTranslucentStrokeEdge(vertical, 2, 100), true);
  const corners = new Uint8ClampedArray(10 * 10 * 4);
  for (let i = 0; i < 100; i++) corners[i * 4 + 3] = 255;
  corners[3] = 0;
  corners[(9 * 10) * 4 + 3] = 0;
  corners[9 * 4 + 3] = 0;
  corners[(9 * 10 + 9) * 4 + 3] = 0;
  assert.equal(hasTransparentCorners(corners, 10, 10), true);
  corners[3] = 255;
  assert.equal(hasTransparentCorners(corners, 10, 10), false);
  const topOnly = new Uint8ClampedArray(10 * 10 * 4);
  for (let i = 0; i < 100; i++) topOnly[i * 4 + 3] = 255;
  topOnly[3] = 73;
  topOnly[9 * 4 + 3] = 73;
  assert.equal(hasVerifiedRoundedCorners(topOnly, 10, 10, [2, 2, 0, 0]), true);
  assert.equal(hasVerifiedRoundedCorners(topOnly, 10, 10, [2, 2, 2, 2]), false);
  topOnly[(9 * 10) * 4 + 3] = 0;
  assert.equal(hasVerifiedRoundedCorners(topOnly, 10, 10, [2, 2, 0, 0]), false);
  topOnly[3] = 255;
  assert.equal(hasVerifiedRoundedCorners(topOnly, 10, 10, [2, 2, 0, 0]), false);
  assert.equal(hasDashedBorder(new Uint8ClampedArray(4), 1, 1), false);
});

const fact = {
  image: 'https://example.test/button.png',
  svgUrl: 'https://example.test/button.svg',
  background: 'url("data:image/svg+xml;base64,PHN2Zy8+") 100% no-repeat',
  width: 180,
  height: 80,
  viewBox: '0 0 180 80',
};
const node = () => ({ type: 'lanhublock', layerId: 2899 });
const style = (overrides = {}) => ({
  width: 180,
  height: 80,
  background: 'url("https://example.test/button.png") 100% no-repeat',
  backgroundSize: '100% 100%',
  ...overrides,
});
const index = (value = fact) => ({ 'svgSlice:2899': value });

test('verified SVG slice replaces the bitmap background only for a matching box', () => {
  const key = 'background';
  assert.deepEqual(resolveInlineSvgSlice(node(), index(), style(), key), {
    background: fact.background,
    backgroundSize: '100% 100%',
  });
  assert.equal(resolveInlineSvgSlice(node(), index(), style({ width: 181 }), key), null);
  assert.equal(resolveInlineSvgSlice(node(), index(), style({ border: '1px solid red' }), key), null);
  assert.equal(resolveInlineSvgSlice(node(), index(), style({ backgroundSize: 'auto' }), key), null);
  assert.equal(resolveInlineSvgSlice(node(), {}, style(), key), null);
  assert.equal(resolveInlineSvgSlice(node(), index(), style({ background: 'url("https://example.test/other.png")' }), key), null);
  assert.equal(resolveInlineSvgSlice({ type: 'lanhublock', layerId: 1 }, index(), style(), key), null);
});

const CSS_PAINT = {
  backgroundColor: 'rgba(17,195,231,0.2)',
  borderRadius: '3.5px',
  boxShadow: 'inset 0 0 0 1px rgba(3,155,245,1)',
};
const SOURCE_D = /d="([^"]+)"/.exec(SVG)[1];
const SOURCE_HANDLE_RATIO = 1.656 / 3;
const PAINT = 'stroke="rgb(3, 155, 245)" stroke-width="1px" stroke-linecap="butt" stroke-linejoin="miter" fill-opacity="0.2" fill="rgb(17, 195, 231)" fill-rule="evenodd"';

// A tangent-handle rounded rectangle: four straight edges and four quarter arcs.
const roundedPath = (radii, width = 180, height = 80, ratio = SOURCE_HANDLE_RATIO) => {
  const [tl, tr, br, bl] = radii;
  const x0 = 0.5;
  const y0 = 0.5;
  const x1 = x0 + width;
  const y1 = y0 + height;
  const handle = (radius) => radius * ratio;
  const at = (x, y) => `${x.toFixed(3)},${y.toFixed(3)}`;
  return [
    `M${at(x0 + tl, y0)}`,
    `L${at(x1 - tr, y0)}`,
    `C${at(x1 - tr + handle(tr), y0)} ${at(x1, y0 + tr - handle(tr))} ${at(x1, y0 + tr)}`,
    `L${at(x1, y1 - br)}`,
    `C${at(x1, y1 - br + handle(br))} ${at(x1 - br + handle(br), y1)} ${at(x1 - br, y1)}`,
    `L${at(x0 + bl, y1)}`,
    `C${at(x0 + bl - handle(bl), y1)} ${at(x0, y1 - bl + handle(bl))} ${at(x0, y1 - bl)}`,
    `L${at(x0, y0 + tl)}`,
    `C${at(x0, y0 + tl - handle(tl))} ${at(x0 + tl - handle(tl), y0)} ${at(x0 + tl, y0)}`,
    'Z',
  ].join(' ');
};
const svgOf = (d, attributes = PAINT) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="181.5px" height="81.5px"><path ${attributes} d="${d}"/></svg>`;
// The same rectangle traversed counter-clockwise: valid SVG, not the PS canonical order.
const counterClockwise = (width = 180, height = 80, radius = 3, ratio = SOURCE_HANDLE_RATIO) => {
  const x0 = 0.5;
  const y0 = 0.5;
  const x1 = x0 + width;
  const y1 = y0 + height;
  const h = radius * ratio;
  const at = (x, y) => `${x.toFixed(3)},${y.toFixed(3)}`;
  return [
    `M${at(x0, y0 + radius)}`,
    `L${at(x0, y1 - radius)}`,
    `C${at(x0, y1 - radius + h)} ${at(x0 + radius - h, y1)} ${at(x0 + radius, y1)}`,
    `L${at(x1 - radius, y1)}`,
    `C${at(x1 - radius + h, y1)} ${at(x1, y1 - radius + h)} ${at(x1, y1 - radius)}`,
    `L${at(x1, y0 + radius)}`,
    `C${at(x1, y0 + radius - h)} ${at(x1 - radius + h, y0)} ${at(x1 - radius, y0)}`,
    `L${at(x0 + radius, y0)}`,
    `C${at(x0 + radius - h, y0)} ${at(x0, y0 + radius - h)} ${at(x0, y0 + radius)}`,
    'Z',
  ].join(' ');
};
const compiled = (d = SOURCE_D, attributes = PAINT, size = { width: 180, height: 80 }) => {
  const result = compileSimpleSvgSlice(svgOf(d, attributes), { ...size, encode: (text) => btoa(text) });
  assert.ok(result, 'the SVG slice itself must stay accepted');
  return result;
};

test('a uniform rounded rectangle with a translucent fill and an opaque stroke compiles to CSS paint', () => {
  const result = compiled();
  assert.deepEqual(result.css, CSS_PAINT);
  assert.match(result.background, /^url\("data:image\/svg\+xml;base64,/);
  assert.deepEqual(compiled(roundedPath([3, 3, 3, 3])).css, CSS_PAINT);
});

test('the CSS ring follows the source stroke width and the fill opacity', () => {
  const attributes = PAINT.replace('stroke-width="1px"', 'stroke-width="2px"').replace(
    'fill-opacity="0.2"',
    'fill-opacity="0.5"'
  );
  const result = compiled(SOURCE_D, attributes, { width: 182, height: 82 });
  assert.deepEqual(result.css, {
    backgroundColor: 'rgba(17,195,231,0.5)',
    borderRadius: '4px',
    boxShadow: 'inset 0 0 0 2px rgba(3,155,245,1)',
  });
  const colourAlpha = compiled(SOURCE_D, PAINT.replace('fill="rgb(17, 195, 231)"', 'fill="rgba(17, 195, 231, 0.4)"')).css;
  assert.equal(colourAlpha.backgroundColor, 'rgba(17,195,231,0.08)');
});

test('unproven paint or geometry keeps the SVG slice without any CSS paint', () => {
  const cases = [
    ['an opaque fill opacity', SOURCE_D, PAINT.replace('fill-opacity="0.2"', 'fill-opacity="1"')],
    [
      'an opaque fill colour',
      SOURCE_D,
      PAINT.replace('fill-opacity="0.2"', '').replace(
        'fill="rgb(17, 195, 231)"',
        'fill="rgba(17, 195, 231, 1)"'
      ),
    ],
    ['no fill', SOURCE_D, PAINT.replace('fill="rgb(17, 195, 231)"', 'fill="none"')],
    ['a hex fill', SOURCE_D, PAINT.replace('fill="rgb(17, 195, 231)"', 'fill="#11c3e7"')],
    ['a translucent stroke colour', SOURCE_D, PAINT.replace('stroke="rgb(3, 155, 245)"', 'stroke="rgba(3, 155, 245, 0.5)"')],
    ['a translucent stroke opacity', SOURCE_D, `${PAINT} stroke-opacity="0.5"`],
    ['a transparent fill', SOURCE_D, PAINT.replace('fill-opacity="0.2"', 'fill-opacity="0"')],
    ['no stroke', SOURCE_D, PAINT.replace('stroke="rgb(3, 155, 245)"', 'stroke="none"')],
    ['four different radii', roundedPath([3, 4, 3, 3]), PAINT],
    ['a capsule without a straight side', roundedPath([40, 40, 40, 40]), PAINT],
    ['zero radius corners', roundedPath([0, 0, 0, 0]), PAINT],
    ['a square with no corner arc', 'M0.500,0.500 L180.500,0.500 L180.500,80.500 L0.500,80.500 Z', PAINT],
    ['a handle off the circular ratio', roundedPath([3, 3, 3, 3], 180, 80, 0.9), PAINT],
    ['a corner control off its edge', SOURCE_D.replace('C179.162,0.500', 'C179.362,0.500'), PAINT],
    ['a diagonal edge', SOURCE_D.replace('L177.506,0.500', 'L177.506,1.000'), PAINT],
    ['a path that does not close', SOURCE_D.replace('3.505,0.500 Z', '3.605,0.500 Z'), PAINT],
    ['a counter-clockwise rectangle', counterClockwise(), PAINT],
  ];
  for (const [name, d, attributes] of cases) {
    const result = compiled(d, attributes);
    assert.equal('css' in result, false, name);
    assert.match(result.background, /^url\("data:image\/svg\+xml;base64,/, name);
  }
});

test('a CSS-painted slice drops the bitmap unless the node still has neutral paint', () => {
  const key = 'background';
  const cssFact = { ...fact, css: CSS_PAINT };
  assert.deepEqual(resolveInlineSvgSlice(node(), index(cssFact), style(), key), CSS_PAINT);
  const rejected = [
    ['an existing border', { border: '1px solid red' }],
    ['an existing shadow', { boxShadow: 'inset 0 0 0 1px red' }],
    ['an existing background colour', { backgroundColor: 'rgba(255,255,255,1)' }],
    ['an existing radius', { borderRadius: '3px' }],
    ['a translucent node', { opacity: 0.5 }],
    ['padding', { padding: '1px' }],
    ['a mismatched size', { width: 181 }],
  ];
  for (const [name, override] of rejected)
    assert.equal(resolveInlineSvgSlice(node(), index(cssFact), style(override), key), null, name);
});