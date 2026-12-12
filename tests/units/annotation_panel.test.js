const test = require('node:test');
const assert = require('node:assert/strict');

const { startAnnotationPanel } = require('../../src/extension/content/page/annotation-panel.mts');

const createOwner = () => {
  const owner = {
    panel: { hidden: false },
    openButton: { hidden: true },
    disposed: 0,
    popoverOpen: false,
    closeDescriptionPopover() { owner.popoverOpen = false; },
    ui: { dispose() { owner.disposed += 1; } },
  };
  return owner;
};
const createWindow = () => ({ addEventListener() {} });
const createDocument = () => ({ documentElement: {} });

test('mounts only on the design route without a visible DDS frame', () => {
  let created = 0;
  const owner = createOwner();
  const controller = startAnnotationPanel({
    window: createWindow(),
    document: createDocument(),
    create: () => { created += 1; return owner; },
    isRouteActive: () => true,
    ddsFrameState: () => 'absent',
  });
  assert.equal(created, 1);
  controller.refresh();
  assert.equal(created, 1, 'a mounted panel is reused');
  controller.dispose();
  assert.equal(owner.disposed, 1);
});

test('a visible DDS frame suppresses the panel without losing notes', () => {
  let dds = false;
  let created = 0;
  const owner = createOwner();
  const controller = startAnnotationPanel({
    window: createWindow(),
    document: createDocument(),
    create: () => { created += 1; return owner; },
    isRouteActive: () => true,
    ddsFrameState: () => (dds ? 'visible' : 'absent'),
  });
  owner.popoverOpen = true;
  dds = true;
  controller.refresh();
  assert.equal(owner.panel.hidden, true);
  assert.equal(owner.openButton.hidden, true);
  assert.equal(owner.popoverOpen, false, 'the separate remark overlay is closed too');
  assert.equal(owner.disposed, 0);

  dds = false;
  controller.refresh();
  assert.equal(owner.panel.hidden, false);
  assert.equal(owner.openButton.hidden, true);
  assert.equal(created, 1);
  controller.dispose();
});

test('restores the user-closed state and disposes when leaving the design route', () => {
  let dds = false;
  let route = true;
  let created = 0;
  const owner = createOwner();
  owner.panel.hidden = true;
  owner.openButton.hidden = false;
  const controller = startAnnotationPanel({
    window: createWindow(),
    document: createDocument(),
    create: () => { created += 1; return owner; },
    isRouteActive: () => route,
    ddsFrameState: () => (dds ? 'visible' : 'hidden'),
  });
  dds = true;
  controller.refresh();
  assert.equal(owner.panel.hidden, true);
  assert.equal(owner.openButton.hidden, true);
  dds = false;
  controller.refresh();
  assert.equal(owner.panel.hidden, true, 'the closed panel stays closed');
  assert.equal(owner.openButton.hidden, false, 'the open button returns');

  route = false;
  controller.refresh();
  assert.equal(owner.disposed, 1);
  route = true;
  controller.refresh();
  assert.equal(created, 2);
  controller.dispose();
});

test('never creates a panel on a page where the DDS frame is already visible', () => {
  let created = 0;
  const controller = startAnnotationPanel({
    window: createWindow(),
    document: createDocument(),
    create: () => { created += 1; return createOwner(); },
    isRouteActive: () => true,
    ddsFrameState: () => 'visible',
  });
  assert.equal(created, 0);
  controller.dispose();
});