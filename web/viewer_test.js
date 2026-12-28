// The media viewer: files open over the page, never in a new tab.
// Run with: node --test web/*_test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./testdom.js');

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

async function app(type = 'image/png') {
  const env = await loadApp({ fetch: async () => ({ status: 200, ok: true, blob: async () => new Blob(['x'], { type }) }) });
  env.ctx.setLanguage('en');
  let made = 0;
  const freed = [];
  globalThis.URL.createObjectURL = () => `blob:${++made}`;
  globalThis.URL.revokeObjectURL = (url) => freed.push(url);
  globalThis.window.open = () => assert.fail('a new tab was opened');
  return { env, freed, viewer: () => env.doc.querySelector('dialog.viewer') };
}

test('a document opens in the viewer, and the others are one step away', async () => {
  const { env, viewer } = await app();
  const tiles = env.ctx.documentTiles([['id_front', '/a'], ['id_back', '/b'], ['selfie', '/c']]);
  await settle();
  tiles.querySelectorAll('button')[1].click();
  const title = () => viewer().querySelector('.viewer-title').textContent;
  assert.equal(title(), 'ID back (2 of 3)');
  assert.equal(viewer().querySelector('img').src, 'blob:2');
  viewer().querySelector('.viewer-next').click();
  viewer().querySelector('.viewer-next').click();
  assert.equal(title(), 'ID front (1 of 3)', 'after the last comes the first');
});

test('a chat attachment opens in the viewer and is freed when it closes', async () => {
  const { env, freed, viewer } = await app();
  await env.ctx.openAttachment('/chat/attachments/view?token=abc', 'receipt.png');
  assert.equal(viewer().querySelector('.viewer-title').textContent, 'receipt.png');
  assert.equal(viewer().querySelector('.viewer-next'), null);
  viewer().dispatchEvent({ type: 'close' });
  assert.deepEqual(freed, ['blob:1']);
  assert.equal(viewer(), null);
});

test('a file that is neither a picture nor a PDF is only offered as a link', async () => {
  const { env, viewer } = await app('text/html');
  await env.ctx.openAttachment('/chat/attachments/view?token=abc', 'page.html');
  assert.equal(viewer().querySelector('img'), null);
  assert.equal(viewer().querySelector('iframe'), null);
  assert.equal(viewer().querySelector('a').download, 'page.html');
});
