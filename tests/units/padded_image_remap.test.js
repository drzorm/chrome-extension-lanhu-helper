const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTreeData, normalizeImageData } = require('../../src/extension/design-conversion.mts');
const { buildLayerDataIndex } = require('../../src/extension/vector-composition.mts');

const oldUrl = 'https://assets.test/icon-old.png';
const newUrl = 'https://assets.test/icon-new.png';

const sourceLayer = (overrides = {}) => ({
  id: 'icon-layer',
  type: 'layer-group',
  hasExportDDSImage: true,
  exportable: true,
  layerOriginFrame: { x: 163, y: 178, width: 48, height: 48 },
  ddsOriginFrame: { x: 152, y: 169, width: 70, height: 70 },
  influenceLeft: 152,
  influenceTop: 169,
  influenceWidth: 70,
  influenceHeight: 70,
  ddsImage: { imageUrl: oldUrl, size: { width: 70, height: 70 } },
  image: { imageUrl: newUrl, size: { width: 70, height: 70 }, isNew: true },
  layers: [
    {
      id: 'icon-shape',
      parentID: 'icon-layer',
      type: 'shape',
      isVisible: true,
      opacity: 100,
      blendMode: 0,
      layerOriginFrame: { x: 163, y: 178, width: 48, height: 48 },
      ddsOriginFrame: { x: 163, y: 178, width: 48, height: 48 },
      fills: [
        {
          isEnabled: true,
          fillType: 0,
          opacity: 1,
          color: { r: 238, g: 58, b: 43, a: 1, value: 'rgba(238,58,43,1)' },
        },
      ],
    },
  ],
  ...overrides,
});

const schema = () => ({
  type: 'lanhupage',
  style: { display: 'flex', flexDirection: 'column', width: 375, height: 812 },
  children: [
    {
      type: 'lanhublock',
      style: { width: 280, height: 118 },
      props: { style: { display: 'flex', flexDirection: 'column' } },
      children: [
        {
          type: 'lanhuimage',
          id: 'icon-node',
          layerId: 'icon-layer',
          data: { value: oldUrl },
          rowDims: { left: 163, top: 178, width: 48, height: 48 },
          style: { position: 'static', left: 163, top: 178, width: 48, height: 48, alignSelf: 'center', zIndex: 22 },
          props: { style: { width: 48, height: 48, alignSelf: 'center' } },
        },
      ],
    },
  ],
});

const convert = (raw, options = {}) =>
  buildTreeData(schema(), normalizeImageData(raw), {
    imageScale: 2,
    imageFormat: 'png',
    layerDataIndex: buildLayerDataIndex(raw),
    ...options,
  })[0].children[0].children[0];

test('a remapped padded image keeps its 48x48 layout box and paints the 70x70 export frame', () => {
  const raw = { info: [sourceLayer()] };
  const node = convert(raw);
  assert.equal(node.type, 'block');
  assert.equal(node.style.width, 48);
  assert.equal(node.style.height, 48);
  assert.equal(node.style.alignSelf, 'center');
  assert.equal(node.style.position, 'relative');
  assert.equal(node.style.minHeight, 48);
  assert.equal(node.children.length, 1);
  const decoration = node.children[0];
  assert.equal(decoration.type, 'block');
  assert.equal(decoration.style.left, -11);
  assert.equal(decoration.style.top, -9);
  assert.equal(decoration.style.width, 70);
  assert.equal(decoration.style.height, 70);
  assert.equal(
    decoration.style.background,
    `url("${newUrl}?x-oss-process=image/resize,w_140,h_140/format,png") 0 0 / 100% 100% no-repeat`
  );
});

test('the padded-image remap keeps 1x PNG at the original export URL', () => {
  const raw = { info: [sourceLayer()] };
  const node = convert(raw, { imageScale: 1 });
  assert.equal(node.children.length, 1);
  assert.equal(
    node.children[0].style.background,
    `url("${newUrl}") 0 0 / 100% 100% no-repeat`
  );
});

test('a padded image with a mismatched declared image size keeps the plain image node', () => {
  const raw = { info: [sourceLayer({ image: { imageUrl: newUrl, size: { width: 71, height: 70 }, isNew: true } })] };
  const node = convert(raw);
  assert.equal(node.type, 'image');
  assert.equal(node.children.length, 0);
});
