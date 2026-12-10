const test = require('node:test');
const assert = require('node:assert/strict');
const { createHelper } = require('../helpers/dom_fixture');

// rowDims is the only source of the copied bounds field; both nodes carry a
// complete frame so the assertions observe the serializer decision itself.
const framedSchema = () => ({ id: 'root', layerId: 'design', type: 'lanhublock',
  rowDims: { left: 0, top: 0, width: 320, height: 200 }, children: [
    { id: 'text', layerId: 'text-layer', type: 'lanhutext', value: 'Hello',
      rowDims: { left: 8, top: 12, width: 60, height: 20 } }
  ] });

test('release hides ID debug control and ignores saved or manually changed ID preference', async () => {
  const reads = [];
  const { helper, document, copied } = createHelper({
    idDebug: false,
    localStorage: { getItem(key) { reads.push(key); return 'true'; }, setItem() {} }
  });
  assert.equal(document.querySelector('.lanhu-helper-include-ids'), null);
  assert.equal(reads.includes('lanhu-helper-include-ids'), false);
  assert.equal(helper.includeNodeIds, false);
  helper.handleSchemaData(framedSchema());
  helper.includeNodeIds = true;
  helper.copyNodeAndChildren(helper.treeState.byId.get('root')[0]);
  await Promise.resolve();
  assert.equal(copied[0].id, undefined);
  assert.equal(copied[0].layerId, undefined);
  assert.equal(copied[0].children[0].id, undefined);
  assert.equal(copied[0].children[0].layerId, undefined);
  assert.equal(copied[0].bounds, undefined);
  assert.equal(copied[0].children[0].bounds, undefined);
});

test('dev copies keep source bounds only while the ID debug switch is on', async () => {
  const { helper, copied } = createHelper();
  helper.handleSchemaData(framedSchema());
  helper.copyNodeAndChildren(helper.treeState.byId.get('root')[0]);
  await Promise.resolve();
  assert.equal(copied[0].bounds, undefined);
  assert.equal(copied[0].children[0].bounds, undefined);
  helper.includeNodeIds = true;
  helper.copyNodeAndChildren(helper.treeState.byId.get('root')[0]);
  await Promise.resolve();
  assert.deepEqual(copied[1].bounds, { left: 0, top: 0, width: 320, height: 200 });
  assert.deepEqual(copied[1].children[0].bounds, { left: 8, top: 12, width: 60, height: 20 });
  assert.equal(copied[1].id, 'root');
});

test('source installs retain the ID debug control', () => {
  const { helper, document } = createHelper({ storedValues: { 'lanhu-helper-include-ids': 'true' } });
  assert.ok(document.querySelector('.lanhu-helper-include-ids'));
  assert.equal(helper.includeNodeIds, true);
});
