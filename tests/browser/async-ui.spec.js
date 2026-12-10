// Real Chromium DOM and production Content bundle; controlled runtime/clipboard
// ports. Not installed-extension or live-design E2E.
const { test, expect, schema, row, pending, deliver, push, remount, settleCopy } = require('./async-ui-fixture.cjs');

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
