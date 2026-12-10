const test = require('node:test');
const assert = require('node:assert/strict');

const { copyText } = require('../../src/extension/content/platform/clipboard.mts');

const createExecCommandEnv = () => {
  const appended = [];
  const removed = [];
  const textarea = {
    value: '',
    style: {},
    setAttribute(name, value) {
      this[name] = value;
    },
    selectCalled: false,
    select() {
      this.selectCalled = true;
    }
  };

  return {
    appended,
    removed,
    textarea,
    document: {
      body: {
        appendChild(node) {
          appended.push(node);
        },
        removeChild(node) {
          removed.push(node);
        }
      },
      createElement(tagName) {
        assert.equal(tagName, 'textarea');
        return textarea;
      },
      execCommand(command) {
        assert.equal(command, 'copy');
        return true;
      }
    }
  };
};

test('copyText falls back to execCommand when Clipboard API is blocked by permissions policy', async () => {
  const env = createExecCommandEnv();

  await copyText('copied text', {
    document: env.document,
    navigator: {
      clipboard: {
        writeText() {
          return Promise.reject(new Error('Permissions policy violation'));
        }
      }
    }
  });

  assert.equal(env.appended.length, 1);
  assert.equal(env.removed.length, 1);
  assert.equal(env.textarea.value, 'copied text');
  assert.equal(env.textarea.selectCalled, true);
});

test('copyText skips Clipboard API when document permissions policy disallows clipboard-write', async () => {
  const env = createExecCommandEnv();
  let writeTextCalled = false;

  env.document.permissionsPolicy = {
    allowsFeature(feature) {
      assert.equal(feature, 'clipboard-write');
      return false;
    }
  };

  await copyText('policy fallback', {
    document: env.document,
    navigator: {
      clipboard: {
        writeText() {
          writeTextCalled = true;
          return Promise.reject(new Error('Permissions policy violation'));
        }
      }
    }
  });

  assert.equal(writeTextCalled, false);
  assert.equal(env.appended.length, 1);
  assert.equal(env.textarea.value, 'policy fallback');
});

test('copyText uses Clipboard API when it is available', async () => {
  let copiedValue = '';

  await copyText('primary copy', {
    document: createExecCommandEnv().document,
    navigator: {
      clipboard: {
        writeText(value) {
          copiedValue = value;
          return Promise.resolve();
        }
      }
    }
  });

  assert.equal(copiedValue, 'primary copy');
});

test('copyText throws the original clipboard error when fallback document is unavailable', async () => {
  await assert.rejects(
    copyText('copied text', {
      navigator: {
        clipboard: {
          writeText() {
            return Promise.reject(new Error('Permissions policy violation'));
          }
        }
      },
      document: null
    }),
    /Permissions policy violation/
  );
});

test('copyText removes the temporary textarea and keeps the copy error when execCommand throws', async () => {
  const env = createExecCommandEnv();
  env.document.execCommand = () => {
    throw new Error('exec failed');
  };

  await assert.rejects(copyText('fallback throw', { document: env.document, navigator: {} }), /exec failed/);
  assert.equal(env.appended.length, 1);
  assert.deepEqual(env.removed, [env.textarea]);
});

test('copyText removes the temporary textarea and keeps the copy error when select throws', async () => {
  const env = createExecCommandEnv();
  env.textarea.select = () => {
    throw new Error('select failed');
  };

  await assert.rejects(copyText('select throw', { document: env.document, navigator: {} }), /select failed/);
  assert.equal(env.appended.length, 1);
  assert.deepEqual(env.removed, [env.textarea]);
});

test('copyText removes the temporary textarea before rejecting a failed execCommand result', async () => {
  const env = createExecCommandEnv();
  env.document.execCommand = () => false;

  await assert.rejects(copyText('fallback false', { document: env.document, navigator: {} }), /execCommand 复制失败/);
  assert.deepEqual(env.removed, [env.textarea]);
});
