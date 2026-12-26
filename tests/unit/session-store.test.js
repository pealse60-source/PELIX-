'use strict';
// Regression test: session snapshots keep workspaces as an id-keyed object, and backup listing/rotation
// must count tabs across them without throwing "object is not iterable".
const test = require('node:test');
const assert = require('node:assert/strict');
const { SessionStore } = require('../../main/session-store.js');

test('SessionStore._countTabs handles object-keyed workspaces (real snapshot shape)', () => {
  const store = Object.create(SessionStore.prototype);
  const snap = {
    windows: [
      { workspaces: { default: { activeTabId: 'a', tabs: [{ url: 'https://a/' }, { url: 'https://b/' }] }, 'ws-2': { activeTabId: '', tabs: [] } } },
      { workspaces: { default: { tabs: [{ url: 'https://c/' }] } } },
      { workspaces: [] },
      {}
    ]
  };
  assert.equal(store._countTabs(snap), 3);
});

test('SessionStore._countTabs still accepts array workspaces and tolerates malformed data', () => {
  const store = Object.create(SessionStore.prototype);
  assert.equal(store._countTabs({ windows: [{ workspaces: [{ tabs: [{}, {}] }] }] }), 2);
  assert.equal(store._countTabs({}), 0);
  assert.equal(store._countTabs(null), 0);
});
