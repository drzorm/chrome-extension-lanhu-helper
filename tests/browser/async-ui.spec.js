// Real Chromium DOM and production Content bundle; controlled runtime/clipboard
// ports. Not installed-extension or live-design E2E.
const { test, expect, schema, row, pending, deliver, push, remount, settleCopy, initializePage } = require('./async-ui-fixture.cjs');

const remark = async (page, text) => {
  await row(page, 'text').hover();
  await row(page, 'text').locator('.lanhu-helper-remark').click();
  await page.locator('.lanhu-helper-description-textarea').fill(text);
  await page.locator('.lanhu-helper-description-confirm').click();
};
const copy = async (page, id = 'text') => {
  await row(page, id).hover();
  await row(page, id).locator('.lanhu-helper-copy').click();
};
const panel = page => page.locator('.lanhu-helper-panel');

test('standalone DDS clears the old tree before a mismatched reply, independent of WebMCP', async ({ page }) => {
  await row(page, 'text').click();
  await remark(page, 'v1 note');
  await page.evaluate(() => { location.hash = '#/?version_id=v2'; });
  await expect(row(page, 'text')).toHaveCount(0);
  const [request] = await pending(page);
  await deliver(page, request.requestId);
  await expect(page.locator('.lanhu-helper-tree-item')).toHaveCount(0);
  expect(await page.evaluate(() => window.__asyncUI.sourceRequests)).toEqual(['v2']);
  await page.evaluate(data => {
    window.__asyncUI.setSource(data, 'synthetic-design', null, 'v2');
    window.__asyncUI.notify();
  }, schema('new version'));
  const [next] = await pending(page);
  await deliver(page, next.requestId);
  await expect(row(page, 'text')).toContainText('new version');
  await expect(row(page, 'text')).not.toHaveClass(/selected/);
  await copy(page);
  const exported = await page.evaluate(() => JSON.parse(window.__asyncUI.copies.at(-1).text));
  expect(exported.text).toBe('new version');
  expect(exported).not.toHaveProperty('description');
});

test('annotation ownership follows delayed attribute-only DDS frame and container changes', async ({ page }) => {
  await page.route('https://lanhuapp.com/web/**', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><style>.inactive { display: none }</style>
      <button id="text">page text</button>
      <section class="inactive"><iframe src="https://dds.lanhuapp.com/" srcdoc=""></iframe></section>`,
  }));
  await page.goto('https://lanhuapp.com/web/#/item/project/detailDetach?image_id=test');
  await initializePage(page);
  const container = page.locator('section');
  const frame = page.locator('iframe');
  const logo = page.locator('.lanhu-helper-open');
  const original = await panel(page).elementHandle();
  await page.mouse.click(800, 200);
  // Let both the initial and click-driven checks expire before changing CSS.
  await page.waitForTimeout(300);
  await container.evaluate(element => element.classList.remove('inactive'));
  await expect(panel(page)).toBeHidden();
  await expect(logo).toBeHidden();
  await frame.evaluate(element => { element.style.visibility = 'hidden'; });
  await expect(panel(page)).toBeVisible();
  await page.locator('.lanhu-helper-close').click();
  await expect(logo).toBeVisible();
  await page.waitForTimeout(300);
  await frame.evaluate(element => { element.style.visibility = ''; });
  await expect(logo).toBeHidden();
  await container.evaluate(element => { element.hidden = true; });
  await expect(logo).toBeVisible();
  await expect(panel(page)).toBeHidden();
  // A pending single click must not reopen the annotation panel over DDS.
  await logo.evaluate(button => {
    button.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true }));
    document.querySelector('section').hidden = false;
  });
  await expect(logo).toBeHidden();
  await page.waitForTimeout(400);
  await expect(panel(page)).toBeHidden();
  await frame.evaluate(element => { element.src = 'about:blank'; });
  await expect(logo).toBeVisible();
  expect(await panel(page).evaluate((element, old) => element === old, original)).toBe(true);
});

test('mounted host is bare and isolated from page styles', async ({ page }) => {
  await page.addStyleTag({ content: 'lanhu-helper { all: unset !important; opacity: 0 !important; }' });
  const host = page.locator('lanhu-helper');
  expect(await host.evaluate(element => element.outerHTML)).toBe('<lanhu-helper></lanhu-helper>');
  await expect(host).toHaveCSS('opacity', '1');
  await expect(host).toHaveCSS('position', 'fixed');
  await expect(host).toHaveCSS('inset', '0px');
  await expect(host).toHaveCSS('display', 'block');
  await expect(host).toHaveCSS('pointer-events', 'none');
  await expect(host).toHaveCSS('overflow', 'visible');
  await expect(host).toHaveCSS('z-index', '2147483647');
});

test('double-clicking the collapsed logo copies the root with edits and children without opening', async ({ page }) => {
  await remark(page, 'included in root copy');
  await copy(page, 'root');
  const expected = await page.evaluate(() => window.__asyncUI.copies[0].text);
  await page.locator('.lanhu-helper-close').click();
  await page.getByRole('button', { name: '打开设计稿结构' }).dblclick();
  await expect.poll(() => page.evaluate(() => window.__asyncUI.copies.length)).toBe(2);
  expect(await page.evaluate(() => window.__asyncUI.copies[1].text)).toBe(expected);
  await expect(page.locator('.lanhu-helper-toast')).toHaveText(['已复制到剪贴板', '已复制到剪贴板']);
  // Cross the delayed single-click boundary: it must not reopen after copying.
  await page.waitForTimeout(400);
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('button', { name: '打开设计稿结构' })).toBeVisible();
  await page.getByRole('button', { name: '打开设计稿结构' }).click();
  await expect(panel(page)).toBeVisible();
});

test('a collapsed logo click cannot open a replacement mount', async ({ page }) => {
  await page.locator('.lanhu-helper-close').click();
  await page.getByRole('button', { name: '打开设计稿结构' }).click();
  await remount(page);
  await page.waitForTimeout(400);
  await expect(panel(page)).toBeHidden();
  await page.getByRole('button', { name: '打开设计稿结构' }).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
});

test('panel transitions share the logo corner and respect reduced motion', async ({ page }) => {
  const toggle = () => panel(page).evaluate(element => {
    const root = element.getRootNode();
    root.querySelector(element.hidden ? '.lanhu-helper-open' : '.lanhu-helper-close').click();
    const style = getComputedStyle(element);
    return {
      origin: style.transformOrigin,
      transitions: element.getAnimations().map(animation => animation.transitionProperty),
    };
  });
  for (const visible of [false, true]) {
    const result = await toggle();
    expect(result.origin).toBe('0px 0px');
    expect(result.transitions).toEqual(expect.arrayContaining(['scale', 'opacity']));
    await panel(page).evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished.then(() => true))));
    await expect(panel(page)).toBeVisible({ visible });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await toggle()).transitions).toEqual([]);
  expect((await toggle()).transitions).toEqual([]);
});

test('a remounted logo animates from its original position in a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 800 });
  const logo = page.locator('.lanhu-helper-open');
  await page.locator('.lanhu-helper-close').click();
  const start = await logo.boundingBox();
  await page.mouse.move(start.x + 8, start.y + 8);
  await page.mouse.down();
  await page.mouse.move(242, 28, { steps: 5 });
  await page.mouse.up();
  await remount(page);
  await expect(panel(page)).toBeHidden();
  for (let i = 0; i < 2; i++) {
    expect(await logo.boundingBox()).toMatchObject({ x: 234, y: 20 });
    const opening = await logo.evaluate(button => {
      button.click();
      const element = button.getRootNode().querySelector('.lanhu-helper-panel');
      return {
        left: element.offsetLeft,
        origin: getComputedStyle(element).transformOrigin,
        transitions: element.getAnimations().map(animation => animation.transitionProperty),
      };
    });
    expect(opening.left).toBe(178);
    expect(opening.origin).toBe('72px 0px');
    expect(opening.transitions).toEqual(expect.arrayContaining(['scale', 'opacity']));
    await page.locator('.lanhu-helper-close').click();
    await expect(panel(page)).toBeHidden();
    expect(await logo.boundingBox()).toMatchObject({ x: 234, y: 20 });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lanhu-helper-panel-position'))))
      .toEqual({ left: 234, top: 20 });
  }
});

test('shrinking an upward-opening panel keeps the logo and saved anchor in place', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const logo = page.locator('.lanhu-helper-open');
  const close = page.locator('.lanhu-helper-close');
  await close.click();
  const start = await logo.boundingBox();
  await page.mouse.move(start.x + 8, start.y + 8);
  await page.mouse.down();
  await page.mouse.move(242, 508, { steps: 5 });
  await page.mouse.up();
  const anchor = { x: 234, y: 500 };
  expect(await logo.boundingBox()).toMatchObject(anchor);
  const setHeight = height => panel(page).evaluate((element, px) => {
    element.style.height = px + 'px';
  }, height);
  await setHeight(500);
  await logo.press('Enter');
  expect(await panel(page).boundingBox()).toMatchObject({ y: 30, height: 502 });
  await setHeight(198);
  expect(await panel(page).boundingBox()).toMatchObject({ y: 332, height: 200 });
  await close.click();
  expect(await logo.boundingBox()).toMatchObject(anchor);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lanhu-helper-panel-position'))))
    .toEqual({ left: anchor.x, top: anchor.y });
  await logo.press('Enter');
  expect(await panel(page).boundingBox()).toMatchObject({ y: 500, height: 200 });
  await close.click();
  expect(await logo.boundingBox()).toMatchObject(anchor);
});

test('a dropped panel keeps its bottom anchor when content shrinks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const logo = page.locator('.lanhu-helper-open');
  const close = page.locator('.lanhu-helper-close');
  await close.click();
  const start = await logo.boundingBox();
  await page.mouse.move(start.x + 8, start.y + 8);
  await page.mouse.down();
  await page.mouse.move(1256, 876, { steps: 5 });
  await page.mouse.up();
  await panel(page).evaluate(element => { element.style.height = '500px'; });
  await logo.press('Enter');

  const before = await panel(page).boundingBox();
  const title = await page.locator('.lanhu-helper-title').boundingBox();
  await page.mouse.move(title.x + 10, title.y + 10);
  await page.mouse.down();
  await page.mouse.move(title.x + 10 + 650 - before.x, title.y + 10 + 260 - before.y, { steps: 5 });
  await page.mouse.up();
  expect(await panel(page).boundingBox()).toMatchObject({ x: 650, y: 260, height: 502 });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('lanhu-helper-panel-position')));
  expect(await saved()).toEqual({ left: 650, top: 730 });

  await panel(page).evaluate(element => { element.style.height = '198px'; });
  expect(await panel(page).boundingBox()).toMatchObject({ x: 650, y: 562, height: 200 });
  await close.click();
  expect(await logo.boundingBox()).toMatchObject({ x: 650, y: 730 });
  expect(await saved()).toEqual({ left: 650, top: 730 });
});

test('the collapsed logo anchors the panel and keeps its own position', async ({ page }) => {
  const reopen = page.getByRole('button', { name: '打开设计稿结构' });
  const openBox = await panel(page).boundingBox();
  await page.locator('.lanhu-helper-close').click();
  // Closing places the logo on the panel's inside top-left corner.
  const collapsed = await reopen.boundingBox();
  expect(collapsed.x).toBeCloseTo(openBox.x, 0);
  expect(collapsed.y).toBeCloseTo(openBox.y, 0);

  // Dragging the logo moves the anchor, stores it and does not open the panel.
  await page.mouse.move(collapsed.x + 10, collapsed.y + 10);
  await page.mouse.down();
  await page.mouse.move(410, 310, { steps: 5 });
  await page.mouse.up();
  const dragged = await reopen.boundingBox();
  expect(dragged.x).toBeCloseTo(400, 0);
  expect(dragged.y).toBeCloseTo(300, 0);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lanhu-helper-panel-position')));
  expect(stored.left).toBeCloseTo(dragged.x, 0);
  expect(stored.top).toBeCloseTo(dragged.y, 0);
  await page.waitForTimeout(400);
  await expect(panel(page)).toBeHidden();

  // The panel replaces the logo at its top-left corner; closing again leaves the logo untouched.
  await reopen.click();
  await expect(panel(page)).toBeVisible();
  const reopened = await panel(page).boundingBox();
  expect(reopened.x).toBeCloseTo(dragged.x, 0);
  expect(reopened.y).toBeCloseTo(dragged.y, 0);
  await page.locator('.lanhu-helper-close').click();
  const again = await reopen.boundingBox();
  expect(again.x).toBeCloseTo(dragged.x, 0);
  expect(again.y).toBeCloseTo(dragged.y, 0);

  // At the bottom-right edge the panel expands up and left from the logo.
  const parked = await reopen.boundingBox();
  await page.mouse.move(parked.x + 10, parked.y + 10);
  await page.mouse.down();
  await page.mouse.move(1400, 1000, { steps: 5 });
  await page.mouse.up();
  const corner = await reopen.boundingBox();
  expect(corner.x).toBeCloseTo(1280 - corner.width, 0);
  expect(corner.y).toBeCloseTo(900 - corner.height, 0);
  await page.waitForTimeout(400);
  await reopen.click();
  await expect(panel(page)).toBeVisible();
  const beside = await panel(page).boundingBox();
  expect(beside.x).toBeGreaterThanOrEqual(0);
  expect(beside.y).toBeGreaterThanOrEqual(0);
  expect(beside.x + beside.width).toBeLessThanOrEqual(1280.5);
  expect(beside.y + beside.height).toBeLessThanOrEqual(900.5);
  expect(beside.x + beside.width).toBeCloseTo(corner.x + corner.width, 0);
  expect(beside.y + beside.height).toBeCloseTo(corner.y + corner.height, 0);
  await page.locator('.lanhu-helper-close').click();
  const kept = await reopen.boundingBox();
  expect(kept.x).toBeCloseTo(corner.x, 0);
  expect(kept.y).toBeCloseTo(corner.y, 0);

  // A deliberate panel drop is the corner the logo returns to.
  await page.mouse.move(corner.x + 10, corner.y + 10);
  await page.mouse.down();
  await page.mouse.move(410, 310, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  await reopen.click();
  await expect(panel(page)).toBeVisible();
  const header = page.locator('.lanhu-helper-title');
  const headerBox = await header.boundingBox();
  await page.mouse.move(headerBox.x + 20, headerBox.y + 10);
  await page.mouse.down();
  await page.mouse.move(1400, 1000, { steps: 5 });
  await page.mouse.up();
  const pinned = await panel(page).boundingBox();
  expect(pinned.x + pinned.width).toBeCloseTo(1280, 0);
  expect(pinned.y + pinned.height).toBeCloseTo(900, 0);
  await page.locator('.lanhu-helper-close').click();
  const under = await reopen.boundingBox();
  const atCorner = (icon, box) => {
    const xs = [
      Math.abs(icon.x - box.x),
      Math.abs(icon.x + icon.width - box.x - box.width),
    ];
    const ys = [
      Math.abs(icon.y - box.y),
      Math.abs(icon.y + icon.height - box.y - box.height),
    ];
    return xs.some(distance => distance < 1) && ys.some(distance => distance < 1);
  };
  expect(atCorner(under, pinned)).toBe(true);

  // A smaller viewport pulls the visible logo back inside, and the anchor
  // survives a reload with both elements kept on the page.
  await page.setViewportSize({ width: 500, height: 600 });
  await expect.poll(async () => {
    const box = await reopen.boundingBox();
    return [box.x >= 0, box.y >= 0, box.x + box.width <= 500.5, box.y + box.height <= 600.5];
  }).toEqual([true, true, true, true]);
  await page.reload();
  await initializePage(page);
  await page.locator('.lanhu-helper-close').click();
  const restored = await reopen.boundingBox();
  expect(restored.x).toBeGreaterThanOrEqual(0);
  expect(restored.y).toBeGreaterThanOrEqual(0);
  expect(restored.x + restored.width).toBeLessThanOrEqual(500.5);
  expect(restored.y + restored.height).toBeLessThanOrEqual(600.5);
  await reopen.click();
  await expect(panel(page)).toBeVisible();
  const reloaded = await panel(page).boundingBox();
  expect(reloaded.x).toBeGreaterThanOrEqual(0);
  expect(reloaded.y).toBeGreaterThanOrEqual(0);
  expect(reloaded.x + reloaded.width).toBeLessThanOrEqual(500.5);
  expect(reloaded.y + reloaded.height).toBeLessThanOrEqual(600.5);
});

test('panel title and reopen button use the bundled logo without a page document icon', async ({ page }) => {
  const logo = await page.locator('.lanhu-helper-title').evaluate(element => getComputedStyle(element, '::before').backgroundImage);
  expect(logo).toContain('data:image/svg+xml');
  expect(logo).toContain('5975f2');
  await expect(page.locator('.lanhu-helper-tree-icon.page')).toHaveCount(1);
  await expect(page.locator('.lanhu-helper-tree-icon.page')).toBeHidden();
  await page.locator('.lanhu-helper-close').click();
  const reopen = page.getByRole('button', { name: '打开设计稿结构' });
  await expect(reopen).toBeVisible();
  await expect(reopen).toHaveText('');
  expect(await reopen.evaluate(element => getComputedStyle(element, '::before').backgroundImage)).toBe(logo);
  await reopen.click();
  await expect(panel(page)).toBeVisible();
});

test('dragged panel position survives remount and page reload and fits a smaller viewport', async ({ page }) => {
  const header = page.locator('.lanhu-helper-title');
  const bounds = await header.boundingBox();
  await page.mouse.move(bounds.x + 20, bounds.y + 10);
  await page.mouse.down();
  await page.mouse.move(700, 200);
  await page.mouse.up();
  const position = await panel(page).boundingBox();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('lanhu-helper-panel-position')));
  expect(stored.left).toBeCloseTo(position.x, 0);
  expect(stored.top).toBeCloseTo(position.y, 0);
  await remount(page);
  expect((await panel(page).boundingBox()).x).toBe(position.x);
  expect((await panel(page).boundingBox()).y).toBe(position.y);
  await page.reload();
  await initializePage(page);
  expect((await panel(page).boundingBox()).x).toBe(position.x);
  expect((await panel(page).boundingBox()).y).toBe(position.y);
  await page.setViewportSize({ width: 500, height: 600 });
  await page.reload();
  await initializePage(page);
  const smaller = await panel(page).boundingBox();
  expect(smaller.x).toBeGreaterThanOrEqual(0);
  expect(smaller.x + smaller.width).toBeLessThanOrEqual(500);
  expect(smaller.y).toBeGreaterThanOrEqual(0);
  expect(smaller.y + smaller.height).toBeLessThanOrEqual(600);
});

test('a window resize pulls the panel back into the viewport', async ({ page }) => {
  const header = page.locator('.lanhu-helper-title');
  const bounds = await header.boundingBox();
  await page.mouse.move(bounds.x + 20, bounds.y + 10);
  await page.mouse.down();
  await page.mouse.move(900, 300);
  await page.mouse.up();
  const large = await panel(page).boundingBox();
  expect(large.x + large.width).toBeGreaterThan(500);
  await page.setViewportSize({ width: 500, height: 600 });
  await expect.poll(async () => {
    const box = await panel(page).boundingBox();
    return [box.x >= 0, box.y >= 0, box.x + box.width <= 500.5, box.y + box.height <= 600.5];
  }).toEqual([true, true, true, true]);
});

test('deep tree previews and long labels fit without horizontal scrolling', async ({ page }) => {
  const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="200"><rect width="1200" height="200" fill="blue"/></svg>');
  await page.locator('.lanhu-helper-tree').evaluate((tree, src) => {
    tree.replaceChildren();
    let list = tree;
    for (let depth = 0; depth < 16; depth++) {
      const item = document.createElement('li');
      item.className = 'lanhu-helper-tree-item';
      const row = document.createElement('div');
      row.className = 'lanhu-helper-tree-node';
      row.innerHTML = '<span class="lanhu-helper-tree-toggle expanded"></span><span class="lanhu-helper-tree-icon block"></span><span class="lanhu-helper-tree-label"></span><span class="lanhu-helper-remark">📝</span><span class="lanhu-helper-copy">📋</span>';
      const label = row.children[2];
      if (depth % 3 === 0) {
        label.textContent = '长文本LongUnbrokenLabel'.repeat(12);
      } else {
        if (depth % 3 === 1) {
          const type = document.createElement('span');
          type.style.flexShrink = '0';
          type.textContent = 'block';
          label.append(type);
        }
        const preview = document.createElement('img');
        preview.className = 'lanhu-helper-tree-label-image';
        preview.src = src;
        if (depth % 3 === 1) {
          preview.style.cssText = 'flex: 1; max-width: 100%; height: 30px';
        }
        label.append(preview);
      }
      const children = document.createElement('ul');
      item.append(row, children);
      list.append(item);
      list = children;
    }
  }, image);
  await page.locator('.lanhu-helper-tree-label-image').evaluateAll(images => Promise.all(images.map(image => image.decode())));
  const metrics = await page.locator('.lanhu-helper-content').evaluate(content => ({
    width: content.clientWidth,
    scrollWidth: content.scrollWidth,
    vertical: content.scrollHeight > content.clientHeight,
    overflowX: getComputedStyle(content).overflowX,
    overflowingRows: [...content.querySelectorAll('.lanhu-helper-tree-node')].filter(row => row.scrollWidth > row.clientWidth).length,
  }));
  expect(metrics.scrollWidth).toBe(metrics.width);
  expect(metrics.overflowX).toBe('hidden');
  expect(metrics.vertical).toBe(true);
  expect(metrics.overflowingRows).toBe(0);
  await page.locator('.lanhu-helper-content').evaluate(content => { content.scrollTop = content.scrollHeight; });
  const lastRow = page.locator('.lanhu-helper-tree-node').last();
  await lastRow.hover();
  await expect(lastRow.locator('.lanhu-helper-copy')).toBeInViewport();
  await expect(lastRow.locator('.lanhu-helper-remark')).toBeInViewport();
});

test('pending refresh keeps copy, remarks, selection and collapse interactive and replays edits', async ({ page }) => {
  await push(page, schema('applied text', 50));
  await deliver(page, (await pending(page))[0].requestId);
  const originalRow = await row(page, 'text').elementHandle();
  await page.locator('.lanhu-helper-scale').selectOption('2');
  const [refresh] = await pending(page);
  await expect(panel(page)).toHaveAttribute('aria-busy', 'true');

  await row(page, 'text').locator('.lanhu-helper-tree-label').click();
  await expect(row(page, 'text')).toHaveClass(/selected/);
  expect(await page.evaluate(() => window.__asyncUI.pageClicks)).toBe(1);
  await remark(page, 'edited while pending');
  await copy(page);
  const copied = JSON.parse(await page.evaluate(() => window.__asyncUI.copies[0].text));
  expect(copied.text).toBe('applied text');
  expect(copied.description).toBe('edited while pending');
  await expect(page.locator('.lanhu-helper-toast').filter({ hasText: '已复制到剪贴板' })).toHaveCount(1);

  await row(page, 'group').locator('.lanhu-helper-tree-toggle').click();
  await expect(row(page, 'text')).toBeHidden();
  await page.locator('.lanhu-helper-content').evaluate(element => {
    element.scrollTop = 150;
    element.dispatchEvent(new Event('scroll'));
  });
  expect(await page.locator('.lanhu-helper-content').evaluate(element => element.scrollTop)).toBe(150);

  await deliver(page, refresh.requestId);
  await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
  await expect(row(page, 'text')).toBeHidden();
  await expect(row(page, 'text')).toHaveClass(/selected/);
  await expect(row(page, 'text').locator('.lanhu-helper-remark')).toHaveAttribute('title', 'edited while pending');
  expect(await row(page, 'text').evaluate((element, old) => element === old, originalRow)).toBe(true);
  expect(await page.locator('.lanhu-helper-content').evaluate(element => element.scrollTop)).toBe(150);
  await expect(page.locator('.lanhu-helper-image-warning')).toContainText('1处');
  expect(await pending(page)).toEqual([]);
});

for (const corruption of ['status', 'children', 'duplicate-key', 'image-stats']) {
  test(`invalid complete tree payload (${corruption}) keeps the applied tree and edits`, async ({ page }) => {
    await remark(page, 'must survive invalid payload');
    const originalRow = await row(page, 'text').elementHandle();
    await page.locator('.lanhu-helper-scale').selectOption('2');
    const [refresh] = await pending(page);
    await page.evaluate(({ requestId, corruption }) => {
      const reply = window.__asyncUI.requests.find(entry => entry.message.requestId === requestId).response;
      if (corruption === 'status') reply.status = 'unexpected';
      if (corruption === 'children') reply.tree[0].children = null;
      if (corruption === 'duplicate-key') reply.tree.push({ ...reply.tree[0] });
      if (corruption === 'image-stats') reply.imageStatsByKey = { absent: { total: 1, rewritten: 2 } };
    }, { requestId: refresh.requestId, corruption });
    await deliver(page, refresh.requestId);
    await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.lanhu-helper-error')).toHaveCount(0);
    expect(await row(page, 'text').evaluate((element, old) => element === old, originalRow)).toBe(true);
    await expect(row(page, 'text').locator('.lanhu-helper-remark')).toHaveAttribute('title', 'must survive invalid payload');
    await page.locator('.lanhu-helper-scale').selectOption('3');
    await deliver(page, (await pending(page))[0].requestId);
    await expect(row(page, 'text')).toContainText('applied text');
    await expect(row(page, 'text').locator('.lanhu-helper-remark')).toHaveAttribute('title', 'must survive invalid payload');
  });
}

test('newer source notification wins when replies are delivered in reverse order', async ({ page }) => {
  await push(page, schema('obsolete source'));
  const [old] = await pending(page);
  await push(page, schema('newest source'));
  const latest = (await pending(page))[1];
  await deliver(page, latest.requestId);
  await expect(row(page, 'text')).toContainText('newest source');
  await remark(page, 'note on newest source');
  await deliver(page, old.requestId);
  await expect(row(page, 'text')).toContainText('newest source');
  await expect(row(page, 'text').locator('.lanhu-helper-remark')).toHaveAttribute('title', 'note on newest source');
  await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
  await copy(page);
  expect(JSON.parse(await page.evaluate(() => window.__asyncUI.copies[0].text)).text).toBe('newest source');
});

test('rapid setting changes ignore obsolete replies without clearing the latest busy state', async ({ page }) => {
  await push(page, schema(), true, { info: [{
    image: { imageUrl: 'https://origin.test/original.png', width: 10, height: 20 },
    ddsImage: { imageUrl: 'https://assets.test/unresolved.png' },
  }] });
  await deliver(page, (await pending(page))[0].requestId);
  await page.locator('.lanhu-helper-scale').selectOption('2');
  await page.locator('.lanhu-helper-format').selectOption('webp');
  await page.locator('.lanhu-helper-scale').selectOption('3');
  const requests = await pending(page);
  expect(requests.map(({ imageScale, imageFormat }) => [imageScale, imageFormat])).toEqual([[2, 'png'], [2, 'webp'], [3, 'webp']]);
  await deliver(page, requests[1].requestId);
  await expect(panel(page)).toHaveAttribute('aria-busy', 'true');
  await deliver(page, requests[2].requestId);
  await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
  const current = await row(page, 'text').elementHandle();
  await copy(page, 'image');
  const latestImage = JSON.parse(await page.evaluate(() => window.__asyncUI.copies[0].text));
  expect(latestImage.src).toContain('w_30,h_60/format,webp');
  await remark(page, 'latest settings note');
  await deliver(page, requests[0].requestId);
  await expect(page.locator('.lanhu-helper-scale')).toHaveValue('3');
  await expect(page.locator('.lanhu-helper-format')).toHaveValue('webp');
  await expect(row(page, 'text').locator('.lanhu-helper-remark')).toHaveAttribute('title', 'latest settings note');
  expect(await row(page, 'text').evaluate((element, old) => element === old, current)).toBe(true);
  await copy(page, 'image');
  expect(JSON.parse(await page.evaluate(() => window.__asyncUI.copies[1].text)).src).toBe(latestImage.src);
});

for (const mode of ['lastError', 'missing', 'throw']) {
  test(`transport failure (${mode}) preserves the applied tree, edits and copy behavior`, async ({ page }) => {
    // Establish the existing warning before a failed refresh; it must survive too.
    await page.locator('.lanhu-helper-scale').selectOption('2');
    await deliver(page, (await pending(page))[0].requestId);
    await remark(page, 'keep during disconnect');
    await row(page, 'text').locator('.lanhu-helper-tree-label').click();
    const original = await row(page, 'text').elementHandle();
    if (mode === 'throw') await page.evaluate(() => { window.__asyncUI.throwTransport = true; });
    await page.locator('.lanhu-helper-format').selectOption('webp');
    if (mode !== 'throw') {
      await expect(panel(page)).toHaveAttribute('aria-busy', 'true');
      const delivery = await deliver(page, (await pending(page))[0].requestId, mode);
      if (mode === 'lastError') expect(delivery.lastErrorReads).toBeGreaterThan(0);
    }
    await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.lanhu-helper-error')).toHaveCount(0);
    await expect(page.locator('.lanhu-helper-empty')).toHaveCount(0);
    await expect(page.locator('.lanhu-helper-toast')).toHaveText('后台转换暂不可用，已保留当前结构树');
    await expect(page.locator('.lanhu-helper-image-warning')).toContainText('1处');
    await expect(row(page, 'text')).toHaveClass(/selected/);
    await expect(row(page, 'text').locator('.lanhu-helper-remark')).toHaveAttribute('title', 'keep during disconnect');
    expect(await row(page, 'text').evaluate((element, old) => element === old, original)).toBe(true);
    await copy(page);
    const copied = JSON.parse(await page.evaluate(() => window.__asyncUI.copies[0].text));
    expect(copied.text).toBe('applied text');
    expect(copied.description).toBe('keep during disconnect');
    // A later valid response still refreshes the tree after a transient failure.
    await page.evaluate(() => { window.__asyncUI.throwTransport = false; });
    await push(page, schema('reconnected source'));
    await deliver(page, (await pending(page))[0].requestId);
    await expect(row(page, 'text')).toContainText('reconnected source');
  });
}

for (const obsolete of ['superseded', 'remounted']) {
  test(`lastError on a ${obsolete} response is consumed without disturbing the current UI`, async ({ page }) => {
    await page.locator('.lanhu-helper-scale').selectOption('2');
    const [old] = await pending(page);
    await push(page, schema('newest source'), obsolete === 'superseded');
    if (obsolete === 'remounted') await remount(page);
    const latest = (await pending(page)).at(-1);
    expect(latest.requestId).toBeGreaterThan(old.requestId);
    const before = await page.evaluate(() => window.__asyncUI.requests.length);

    const delivery = await deliver(page, old.requestId, 'lastError');
    expect(delivery.lastErrorReads).toBeGreaterThan(0);
    await expect(panel(page)).toHaveAttribute('aria-busy', 'true');
    await expect(row(page, 'text')).toContainText('applied text');
    await expect(page.locator('.lanhu-helper-toast')).toHaveCount(0);
    await expect(page.locator('.lanhu-helper-error')).toHaveCount(0);
    expect(await page.evaluate(() => window.__asyncUI.requests.length)).toBe(before);

    await deliver(page, latest.requestId);
    await expect(row(page, 'text')).toContainText('newest source');
    await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.lanhu-helper-toast')).toHaveCount(0);
  });
}

test('remount rejects old tree callbacks and releases the obsolete runtime listener', async ({ page }) => {
  await page.locator('.lanhu-helper-scale').selectOption('2');
  await push(page, schema('obsolete before remount'));
  const stale = await pending(page);
  await push(page, schema('source after remount'), false);
  await remount(page);
  const latest = (await pending(page)).at(-1);
  await deliver(page, stale[0].requestId);
  await expect(panel(page)).toHaveAttribute('aria-busy', 'true');
  await expect(row(page, 'text')).toContainText('applied text');
  await deliver(page, latest.requestId);
  await expect(row(page, 'text')).toContainText('source after remount');
  await deliver(page, stale[1].requestId);
  await expect(row(page, 'text')).toContainText('source after remount');
  await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
  const before = await page.evaluate(() => window.__asyncUI.requests.length);
  await page.evaluate(() => window.__asyncUI.notifyRetired());
  expect(await page.evaluate(() => window.__asyncUI.requests.length)).toBe(before);
  expect(await page.evaluate(() => window.__asyncUI.retiredListenerCount)).toBe(1);
  await expect(panel(page)).toHaveCount(1);
});

for (const success of [true, false]) {
  test(`clipboard ${success ? 'success' : 'failure'} from a removed mount cannot toast in its replacement`, async ({ page }) => {
    await page.evaluate(() => { window.__asyncUI.deferClipboard = true; });
    await copy(page);
    expect(await page.evaluate(() => window.__asyncUI.copies.length)).toBe(1);
    await remount(page);
    await deliver(page, (await pending(page))[0].requestId);
    await settleCopy(page, 0, success);
    await expect(page.locator('.lanhu-helper-toast')).toHaveCount(0);
    await expect(row(page, 'text')).toContainText('applied text');
    // Prove the current mount's copy settlement still works.
    await copy(page);
    await settleCopy(page, 1, true);
    await expect(page.locator('.lanhu-helper-toast')).toHaveText('已复制到剪贴板');
  });
}
