const { createSchemaRelay } = require('../src/extension/background/schema-relay.mts');
const { buildLayerDataIndex } = require('../src/extension/vector-composition.mts');
const { verifySolidShapeGroups } = require('../src/extension/platform/verify-vector-assets.mts');

exports.createSchemaRelay = (options = {}) => createSchemaRelay({
  prepareLayerIndex: (image, fetch) => verifySolidShapeGroups(buildLayerDataIndex(image), fetch),
  ...options,
});
