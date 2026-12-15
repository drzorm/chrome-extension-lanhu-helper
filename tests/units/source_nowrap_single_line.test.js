const test = require('node:test');
const assert = require('node:assert/strict');
const { applySourceNoWrap } = require('../../src/core/conversion/rules/typography/source-nowrap.mts');

const apply = (node, style = { ...node.style, overflowWrap: 'break-word' }, layerDataIndex = {}) => {
  const target = { ...style };
  applySourceNoWrap(node, target, null, { layerDataIndex, sourceSchema: node });
  return target;
};
const node = (overrides = {}) => {
  const props = { text: '江西大唐化学有限公司<br/>', lines: 1, ...(overrides.props || {}) };
  return {
    type: 'lanhutext',
    layerId: 3,
    style: { width: 474, height: 46, lineHeight: 20, fontSize: 48, overflowWrap: 'break-word' },
    ...overrides,
    props,
    data: overrides.data ?? { value: props.text },
  };
};

test('a declared single-line text keeps nowrap even without inline evidence', () => {
  assert.equal(apply(node()).whiteSpace, 'nowrap');
  assert.equal(apply(node({ props: { text: '江西大唐化学有限公司', lines: 1 }, data: undefined })).whiteSpace, 'nowrap');
});

test('declared single-line nowrap rejects interior breaks, markup, extra lines and explicit styles', () => {
  assert.equal(apply(node({ props: { text: '第一行<br/>第二行', lines: 1 } })).whiteSpace, undefined);
  assert.equal(apply(node({ props: { text: '<b>标题</b>', lines: 1 } })).whiteSpace, undefined);
  assert.equal(apply(node({ props: { text: '标题', lines: 2 } })).whiteSpace, undefined);
  assert.equal(apply(node({ props: { text: '标题', lines: 1 }, styleObj: { x: 1 } })).whiteSpace, undefined);
  assert.equal(
    apply(node({ props: { text: '标题', lines: 1 } }), { overflowWrap: 'break-word', whiteSpace: 'normal' })
      .whiteSpace,
    'normal'
  );
  assert.equal(apply(node({ type: 'lanhuimage' })).whiteSpace, undefined);
  assert.equal(apply(node(), undefined, { 'inline:3': { text: '标题' } }).whiteSpace, undefined);
  assert.equal(apply(node(), { overflowWrap: 'break-word', height: 100 }).whiteSpace, undefined);
});

test('a declared single-line text without break-word keeps its wrap declaration', () => {
  assert.equal(apply(node(), { width: 474, height: 46 }).whiteSpace, undefined);
});

test('a nowrap single-line box shorter than its line box uses the source box height', () => {
  const styled = node({
    style: { width: 142, height: 21, lineHeight: 51.2143, fontSize: 22, whiteSpace: 'nowrap' },
  });
  assert.equal(apply(styled).lineHeight, 21);
  const multiline = node({
    props: { text: '第一行<br/>第二行', lines: 2 },
    style: { width: 142, height: 21, lineHeight: 51.2143, fontSize: 22, whiteSpace: 'nowrap' },
  });
  assert.equal(apply(multiline).lineHeight, 51.2143);
});

test('a hard-break text with exactly one box per source line keeps each line unwrapped', () => {
  const value = node({
    data: { value: '刷题完成<br/>正确率&nbsp;17%' },
    props: { text: '刷题完成<br/>正确率&nbsp;17%', lines: 2 },
    style: { width: 138, height: 96, lineHeight: 48, fontSize: 26, overflowWrap: 'break-word' },
  });
  assert.equal(apply(value).whiteSpace, 'nowrap');
  const short = node({
    data: { value: '刷题完成<br/>正确率&nbsp;17%' },
    props: { text: '刷题完成<br/>正确率&nbsp;17%', lines: 2 },
    style: { width: 138, height: 48, lineHeight: 48, fontSize: 26, overflowWrap: 'break-word' },
  });
  assert.equal(apply(short).whiteSpace, undefined);
  const markup = node({
    data: { value: '第一行<br/><b>第二行</b>' },
    props: { text: '第一行<br/><b>第二行</b>', lines: 2 },
    style: { width: 138, height: 96, lineHeight: 48, fontSize: 26, overflowWrap: 'break-word' },
  });
  assert.equal(apply(markup).whiteSpace, undefined);
});
