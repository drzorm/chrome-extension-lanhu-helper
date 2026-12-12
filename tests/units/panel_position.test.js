const test = require('node:test');
const assert = require('node:assert/strict');
const { createContentSettings, PANEL_POSITION_STORAGE_KEY } = require('../../src/extension/content/platform/settings.mts');
const {
  clampAnchorIntoViewport,
  clampOpenButtonIntoViewport,
  clampPanelIntoViewport,
  placeOpenButtonAtPanel,
  placePanelAtOpenButton,
  readVisiblePosition,
} = require('../../src/extension/content/ui/panel.mts');

test('panel position accepts only finite numeric coordinates', () => {
  for (const raw of [null, '', '{', 'null', '[]', '{}', '{"left":"10","top":20}', '{"left":10,"top":null}', '{"left":1e400,"top":0}']) {
    const settings = createContentSettings({ localStorage: { getItem: () => raw } });
    assert.equal(settings.getStoredPanelPosition(), null);
  }
  const settings = createContentSettings({ localStorage: { getItem: key => {
    assert.equal(key, PANEL_POSITION_STORAGE_KEY);
    return '{"left":-10.5,"top":200}';
  } } });
  assert.deepEqual(settings.getStoredPanelPosition(), { left: -10.5, top: 200 });
});

test('denied storage leaves panel position initialization and writes usable', () => {
  const settings = createContentSettings({ get localStorage() { throw new Error('denied'); } });
  assert.equal(settings.getStoredPanelPosition(), null);
  assert.doesNotThrow(() => settings.writeSetting(PANEL_POSITION_STORAGE_KEY, '{"left":10,"top":20}'));
});

test('resize clamping keeps a visible panel inside the viewport', () => {
  const viewport = { innerWidth: 500, innerHeight: 600 };
  const panel = (left, top, width = 320, height = 480, hidden = false) => ({
    hidden, offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height, style: {},
  });
  const moved = panel(880, 290);
  assert.equal(clampPanelIntoViewport({ panel: moved }, viewport), true);
  assert.deepEqual(moved.style, { left: '180px', top: '120px', bottom: 'auto' });

  const inside = panel(10, 20);
  assert.equal(clampPanelIntoViewport({ panel: inside }, viewport), false);
  assert.deepEqual(inside.style, {});

  assert.equal(clampPanelIntoViewport({ panel: panel(880, 290, 320, 480, true) }, viewport), false);
  assert.equal(clampPanelIntoViewport({ panel: { hidden: false, style: {} } }, viewport), false, 'unmeasured panels are skipped');
  assert.equal(clampPanelIntoViewport({ panel: null }, viewport), false);
});

test('a viewport smaller than the panel clamps it to the origin', () => {
  const panel = { hidden: false, offsetLeft: 90, offsetTop: 80, offsetWidth: 320, offsetHeight: 480, style: {} };
  assert.equal(clampPanelIntoViewport({ panel }, { innerWidth: 200, innerHeight: 300 }), true);
  assert.deepEqual(panel.style, { left: '0px', top: '0px', bottom: 'auto' });
});

test('the collapsed button is clamped by its own size and only once it is shown', () => {
  const viewport = { innerWidth: 500, innerHeight: 600 };
  const button = (left, top, hidden = false) => ({
    hidden, offsetLeft: left, offsetTop: top, offsetWidth: 32, offsetHeight: 32, style: {},
  });
  const dragged = button(480, 590);
  assert.equal(clampOpenButtonIntoViewport({ openButton: dragged }, viewport), true);
  assert.deepEqual(dragged.style, { left: '468px', top: '568px', bottom: 'auto' });

  const inside = button(16, 552);
  assert.equal(clampOpenButtonIntoViewport({ openButton: inside }, viewport), false);
  assert.deepEqual(inside.style, {});

  assert.equal(clampOpenButtonIntoViewport({ openButton: button(480, 590, true) }, viewport), false);
  assert.equal(clampOpenButtonIntoViewport({ openButton: { hidden: false, style: {} } }, viewport), false, 'unmeasured buttons are skipped');
  assert.equal(clampOpenButtonIntoViewport({ openButton: null }, viewport), false);
});

test('an explicit shared position is clamped by the receiving element', () => {
  const viewport = { innerWidth: 1000, innerHeight: 800 };
  const panel = { hidden: false, offsetLeft: 10, offsetTop: 20, offsetWidth: 320, offsetHeight: 480, style: {} };
  assert.equal(clampPanelIntoViewport({ panel }, viewport, { left: 968, top: 768 }), true);
  assert.deepEqual(panel.style, { left: '680px', top: '320px', bottom: 'auto' });

  const button = { hidden: false, offsetLeft: 968, offsetTop: 768, offsetWidth: 32, offsetHeight: 32, style: {} };
  assert.equal(clampOpenButtonIntoViewport({ openButton: button }, viewport, { left: 680, top: 320 }), true);
  assert.deepEqual(button.style, { left: '680px', top: '320px', bottom: 'auto' });
  button.offsetLeft = 680;
  button.offsetTop = 320;
  assert.equal(
    clampOpenButtonIntoViewport({ openButton: button }, viewport, { left: 680, top: 320 }),
    false,
    'an unchanged position is not rewritten'
  );
});

test('a hidden element reports no position, so the shared place is never read as zero', () => {
  assert.deepEqual(readVisiblePosition({ hidden: false, offsetLeft: 680, offsetTop: 320 }), { left: 680, top: 320 });
  assert.equal(readVisiblePosition({ hidden: true, offsetLeft: 680, offsetTop: 320 }), null);
  assert.equal(readVisiblePosition({ hidden: false }), null);
  assert.equal(readVisiblePosition(null), null);
});

test('the panel shares an inside corner with the collapsed button', () => {
  const viewport = { innerWidth: 1280, innerHeight: 900 };
  const button = { width: 32, height: 32 };
  const panel = { width: 320, height: 500 };
  const place = (anchor, viewportSize = viewport) => {
    const result = placePanelAtOpenButton(anchor, button, panel, viewportSize);
    return { left: result.left, top: result.top, bottom: result.bottom, maxHeight: result.maxHeight };
  };

  // Below-right of the button, pinned by its top edge and capped by the space.
  assert.deepEqual(place({ left: 100, top: 100 }), { left: 100, top: 100, bottom: undefined, maxHeight: 800 });
  // Bottom-left button: opens above it with the same left edge.
  assert.deepEqual(place({ left: 16, top: 850 }), { left: 16, top: undefined, bottom: 18, maxHeight: 882 });
  // Bottom-right button: opens above it with the same right edge.
  assert.deepEqual(place({ left: 1248, top: 866 }), { left: 960, top: undefined, bottom: 2, maxHeight: 898 });
  // Top-right button: opens below it with the same right edge.
  assert.deepEqual(place({ left: 1200, top: 16 }), { left: 912, top: 16, bottom: undefined, maxHeight: 884 });
  // A viewport narrower than the panel still keeps the button side first.
  assert.deepEqual(place({ left: 16, top: 218 }, { innerWidth: 400, innerHeight: 300 }), {
    left: 16,
    top: undefined,
    bottom: 50,
    maxHeight: 250,
  });
});

test('a clamped panel preserves an anchor between corners on either side', () => {
  const viewport = { innerWidth: 500, innerHeight: 800 };
  const button = { width: 32, height: 32 };
  const panel = { width: 322, height: 502 };
  for (const [left, expected] of [[234, 178], [235, 0]]) {
    const anchor = { left, top: 20 };
    const placed = placePanelAtOpenButton(anchor, button, panel, viewport);
    assert.equal(placed.left, expected);
    const box = { ...panel, left: placed.left, top: placed.top };
    assert.deepEqual(placeOpenButtonAtPanel(box, button, anchor, viewport), anchor);
  }
});

test('closing after content shrinks preserves the anchor, unlike a deliberate drop', () => {
  const viewport = { innerWidth: 500, innerHeight: 800 };
  const button = { width: 32, height: 32 };
  const anchor = { left: 234, top: 500 };
  const opened = placePanelAtOpenButton(anchor, button, { width: 322, height: 502 }, viewport);
  assert.equal(opened.bottom, 268);
  const box = { left: opened.left, top: 332, width: 322, height: 200 };
  assert.equal(placePanelAtOpenButton(anchor, button, box, viewport).top, 500);
  assert.deepEqual(placeOpenButtonAtPanel(box, button, anchor, viewport), anchor);
  assert.deepEqual(placeOpenButtonAtPanel(box, button, anchor, viewport, 'drop'), { left: 178, top: 332 });
});

test('all four inside corners round-trip without moving the button', () => {
  const viewport = { innerWidth: 1000, innerHeight: 800 };
  const button = { width: 36, height: 28 };
  const panel = { width: 322, height: 502 };
  for (const left of [12, 952]) {
    for (const top of [16, 756]) {
      const anchor = { left, top };
      const placed = placePanelAtOpenButton(anchor, button, panel, viewport);
      const box = {
        ...panel,
        left: placed.left,
        top: placed.top ?? viewport.innerHeight - placed.bottom - panel.height,
      };
      assert.equal(box.left, left === 12 ? left : left + button.width - panel.width);
      assert.equal(box.top, top === 16 ? top : top + button.height - panel.height);
      assert.deepEqual(placeOpenButtonAtPanel(box, button, anchor, viewport), anchor);
    }
  }
});

test('closing puts the button on a visible panel corner closest to where it was', () => {
  const viewport = { innerWidth: 1000, innerHeight: 800 };
  const button = { width: 32, height: 32 };
  const box = { left: 100, top: 100, width: 320, height: 480 };

  // The corner the panel opens from reproduces the panel, so it is kept and
  // repeated open/close never moves the button.
  assert.deepEqual(placeOpenButtonAtPanel(box, button, { left: 100, top: 100 }, viewport), { left: 100, top: 100 });
  // A fresh close uses the panel's own corner, not the page centre.
  assert.deepEqual(placeOpenButtonAtPanel(box, button, null, viewport), { left: 100, top: 100 });
  // After a drop the stored panel top-left maps back to a reproducing corner.
  assert.deepEqual(
    placeOpenButtonAtPanel({ left: 300, top: 200, width: 320, height: 480 }, button, { left: 300, top: 200 }, viewport),
    { left: 300, top: 200 }
  );
  // Corners outside the viewport lose to visible ones.
  const edge = { left: 960, top: 300, width: 322, height: 400 };
  const clampedEdge = placeOpenButtonAtPanel(edge, button, { left: 1282, top: 268 }, viewport);
  assert.ok(clampedEdge.left >= 0 && clampedEdge.top >= 0);
  assert.ok(clampedEdge.left + button.width <= viewport.innerWidth);
  assert.ok(clampedEdge.top + button.height <= viewport.innerHeight);
  // A viewport smaller than the panel still leaves the button on the page.
  const small = { innerWidth: 200, innerHeight: 300 };
  const clamped = placeOpenButtonAtPanel(box, button, { left: 420, top: 580 }, small);
  assert.ok(clamped.left >= 0 && clamped.left + button.width <= small.innerWidth);
  assert.ok(clamped.top >= 0 && clamped.top + button.height <= small.innerHeight);
});

test('a restored anchor stays on the page until the button can measure itself', () => {
  const viewport = { innerWidth: 500, innerHeight: 600 };
  assert.deepEqual(clampAnchorIntoViewport({ left: 960, top: 382 }, viewport), { left: 500, top: 382 });
  assert.deepEqual(clampAnchorIntoViewport({ left: 120, top: 80 }, viewport), { left: 120, top: 80 });
});
