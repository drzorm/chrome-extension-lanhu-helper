const test = require('node:test');
const assert = require('node:assert/strict');

const {
  getDdsFrameState,
  getPageMode,
  hasVisibleDdsFrame,
  isDesignDetailHash,
  readVersionIdFromHash,
  shouldMountAnnotationPanel,
} = require('../../src/extension/content/page/host-mode.mts');

const detailHash = '#/item/project/detailDetach?tid=t&pid=p&image_id=image-1&fromEditor=true&type=image';

test('separates the detail page from the DDS frame', () => {
  assert.equal(getPageMode('dds.lanhuapp.com'), 'dds');
  assert.equal(getPageMode('lanhuapp.com'), 'annotation');
  assert.equal(getPageMode('www.lanhuapp.com'), 'other');
  assert.equal(getPageMode(undefined), 'other');
});

test('only design detail routes with an image can own the annotation panel', () => {
  assert.equal(isDesignDetailHash(detailHash), true);
  assert.equal(isDesignDetailHash('#/item/project/detailDetach?tid=t&pid=p'), false);
  assert.equal(isDesignDetailHash('#/item/project/project?pid=p&image_id=x'), false);
  assert.equal(isDesignDetailHash(undefined), false);
  assert.equal(shouldMountAnnotationPanel('lanhuapp.com', detailHash, false), true);
  assert.equal(shouldMountAnnotationPanel('lanhuapp.com', detailHash, true), false);
  assert.equal(shouldMountAnnotationPanel('dds.lanhuapp.com', detailHash, false), false);
});

test('reads the DDS version from the frame hash', () => {
  assert.equal(readVersionIdFromHash('#/?version_id=2b6880df-966e-4942-87dc-8dad254eb58c&plugin=ps'), '2b6880df-966e-4942-87dc-8dad254eb58c');
  assert.equal(readVersionIdFromHash('#/?version_id=%20v1%20'), 'v1');
  assert.equal(readVersionIdFromHash('#/?plugin=ps'), '');
  assert.equal(readVersionIdFromHash(undefined), '');
});

test('a DDS iframe is matched by host, never by the element id', () => {
  const frame = (src, rect = { width: 10, height: 10 }) => ({ src, getBoundingClientRect: () => rect });
  const doc = (frames, display = 'block', visibility = 'visible') => ({
    querySelectorAll: selector => {
      assert.equal(selector, 'iframe');
      return frames;
    },
    defaultView: { getComputedStyle: () => ({ display, visibility }) },
  });
  const dds = 'https://dds.lanhuapp.com/#/?version_id=v1';
  assert.equal(getDdsFrameState(doc([])), 'absent');
  assert.equal(getDdsFrameState(doc([frame('https://lanhuapp.com/web/')])), 'absent');
  assert.equal(getDdsFrameState(doc([frame('not a url')])), 'absent');
  assert.equal(getDdsFrameState(doc([frame(dds, { width: 0, height: 10 })])), 'hidden');
  assert.equal(getDdsFrameState(doc([frame(dds, { width: 10, height: 0 })])), 'hidden');
  assert.equal(getDdsFrameState(doc([frame(dds)], 'none')), 'hidden');
  assert.equal(getDdsFrameState(doc([frame(dds)], 'block', 'hidden')), 'hidden');
  assert.equal(getDdsFrameState(doc([frame('https://lanhuapp.com/web/'), frame(dds)])), 'visible');
  assert.equal(hasVisibleDdsFrame(doc([frame(dds)])), true);
  const legacyId = { id: 'dds', ...frame('https://lanhuapp.com/web/') };
  assert.equal(getDdsFrameState(doc([legacyId])), 'absent', 'an element with the old id is not a DDS frame');
});

test('an absent DDS frame is answered without measuring any frame', () => {
  // The frames below have no getBoundingClientRect: the host pre-check must
  // answer 'absent' before any layout-forcing measurement.
  const doc = frames => ({ querySelectorAll: () => frames });
  assert.equal(getDdsFrameState(doc([])), 'absent');
  assert.equal(getDdsFrameState(doc([{ src: 'https://lanhuapp.com/web/#/item/project/detailDetach?image_id=x' }])), 'absent');
  assert.equal(getDdsFrameState(doc([{ src: 'https://dds.lanhuapp.com/#/?version_id=v1', getBoundingClientRect: () => ({ width: 10, height: 10 }) }])), 'visible');
});