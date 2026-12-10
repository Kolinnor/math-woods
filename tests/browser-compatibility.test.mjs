import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';
import { isSitePresenceId } from '../lib/site-presence-config.ts';
import { clientErrorDetails, clientErrorEventStack } from '../lib/client-error-diagnostics.ts';

const compiled = ts.transpileModule(readFileSync(new URL('../lib/browser-uuid.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2018 }
}).outputText;
function uuid(crypto) {
  const exports = {};
  vm.runInNewContext(compiled, { exports, crypto });
  return exports.browserUUID;
}
test('native and older browsers produce valid independent UUID v4 identifiers', () => {
  for (const crypto of [webcrypto, { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) }]) {
    const make = uuid(crypto), ids = new Set();
    for (let i = 0; i < 1000; i++) { const id = make(); assert.ok(isSitePresenceId(id)); ids.add(id); }
    assert.equal(ids.size, 1000);
  }
  assert.throws(uuid(undefined)); // callers must not silently substitute weak randomness
});
test('diagnostics preserve cross-window errors and their anonymous Safari frames', () => {
  const error = vm.runInNewContext('new RangeError("Maximum call stack size exceeded")');
  assert.equal(error instanceof Error, false);
  assert.match(clientErrorDetails(error).stack, /RangeError/);
  assert.equal(clientErrorDetails(error).message, error.message);
  assert.equal(clientErrorDetails(undefined).message, 'undefined');
  const cyclic = {}; cyclic.self = cyclic;
  assert.equal(typeof clientErrorDetails(cyclic).message, 'string');
  const stack = clientErrorEventStack('@\nPk@\nNk@', 'https://mathwoods.org/concepts?token=secret#private', 415, 45);
  assert.match(stack, /Pk@\nNk@/);
  assert.match(stack, /https:\/\/mathwoods.org\/concepts:415:45/);
  assert.doesNotMatch(stack, /secret|private/);
  assert.equal(clientErrorEventStack(null, '', 0, 0), null);
  assert.equal(clientErrorEventStack('original', 'data:text/plain,private', 0, 0), 'original');
});

import { readFriendsMenuPreferences, writeFriendsMenuPreferences, DEFAULT_FRIENDS_MENU_PREFERENCES } from '../lib/friends-menu-preferences.ts';
import * as friendsPreferences from '../lib/friends-menu-preferences.ts';
import { readMiniChatDraft, writeMiniChatDraft } from '../lib/chat-drafts.ts';
import { readJsonResponse } from '../lib/json-response.ts';

test('blocked storage getters and quota failures do not break friends preferences or chat drafts', () => {
  const blocked = () => { throw new DOMException('Storage blocked', 'SecurityError'); };
  const brokenMethods = () => ({ getItem: blocked, setItem: blocked, removeItem: blocked });
  for (const storage of [blocked, brokenMethods]) {
    assert.deepEqual(readFriendsMenuPreferences(storage), DEFAULT_FRIENDS_MENU_PREFERENCES);
    assert.doesNotThrow(() => writeFriendsMenuPreferences(storage, { showOffline: false, sort: 'alphabetical' }));
    assert.equal(readMiniChatDraft(storage, 1, 2), '');
    assert.doesNotThrow(() => writeMiniChatDraft(storage, 1, 2, 'Un message'));
    assert.doesNotThrow(() => writeMiniChatDraft(storage, 1, 2, ''));
  }
  const values = new Map();
  const storage = () => ({ getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) });
  writeFriendsMenuPreferences(storage, { showOffline: false, sort: 'alphabetical' });
  assert.deepEqual(readFriendsMenuPreferences(storage), { showOffline: false, sort: 'alphabetical' });
  writeMiniChatDraft(storage, 1, 2, 'Brouillon');
  assert.equal(readMiniChatDraft(storage, 1, 2), 'Brouillon');
  writeMiniChatDraft(storage, 1, 2, '');
  assert.equal(readMiniChatDraft(storage, 1, 2), '');
});

// Run the actual component effects with controlled browser events and requests.
function friendsMenuEffects({ abortThrows = false } = {}) {
  const effects = [], writes = [], requests = [], timers = new Map();
  let nextTimer = 0, stateIndex = 0;
  const window = new EventTarget();
  Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError'); } });
  window.setTimeout = callback => { const id = ++nextTimer; timers.set(id, callback); return id; };
  window.clearTimeout = id => timers.delete(id);
  const document = Object.assign(new EventTarget(), { title: 'Math Woods', visibilityState: 'visible', head: {} });
  const modules = {
    react: {
      useState: initial => { const index = stateIndex++; return [initial, value => writes.push({ index, value })]; },
      useRef: current => ({ current }), useEffect: effect => effects.push(effect)
    },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    '@/components/useChatScroll': { useChatScroll: () => ({ isAtBottom: true, noteNewMessages() {}, resetScroll() {}, scrollToBottom() {} }) },
    '@/lib/friends-menu-preferences': friendsPreferences,
    '@/lib/json-response': { readJsonResponse },
    '@/lib/chat-unread': { CHAT_READ_EVENT: 'chat-read', chatUnreadDocumentTitle: title => title }
  };
  class BrowserAbortController extends AbortController {
    abort() { super.abort(); if (abortThrows) throw new DOMException('signal is aborted without reason', 'AbortError'); }
  }
  const exports = {};
  const code = ts.transpileModule(readFileSync('components/FriendsMenuClient.tsx', 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
  } }).outputText;
  vm.runInNewContext(code, { exports, require: name => modules[name] ?? {}, window, document,
    MutationObserver: class { observe() {} disconnect() {} }, AbortController: BrowserAbortController,
    fetch: (_url, options) => new Promise((resolve,reject) => requests.push({ ...options, resolve, reject }))
  });
  exports.FriendsMenuClient({ initialData: { friends: [], locale: 'fr', labels: {}, unreadChatCount: 0 } });
  const cleanups = effects.map(effect => effect());
  return { requests, writes, timers,
    refresh: () => window.dispatchEvent(new Event('chat-read')),
    tick: () => { const [id, callback] = timers.entries().next().value; timers.delete(id); return callback(); },
    stop: () => cleanups.forEach(cleanup => cleanup?.())
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('friends polling ignores stale responses and retries after network/body failures without unhandled rejections', async () => {
  const menu = friendsMenuEffects();
  menu.refresh(); menu.refresh();
  assert.equal(menu.requests[0].signal.aborted, true);
  menu.requests[1].resolve(new Response(JSON.stringify({ revision: 'new' })));
  await settle();
  menu.requests[0].resolve(new Response(JSON.stringify({ revision: 'old' })));
  await settle();
  assert.deepEqual(menu.writes.filter(w => w.index === 0).map(w => w.value.revision), ['new']);
  assert.equal(menu.timers.size, 1);
  const failed = menu.tick();
  menu.requests[2].reject(new TypeError('Network unavailable'));
  await failed;
  assert.equal(menu.timers.size, 1);
  const bodyFailed = menu.tick();
  menu.requests[3].resolve({ ok: true, text: async () => { throw new DOMException('Aborted response body', 'AbortError'); } });
  await bodyFailed;
  assert.equal(menu.timers.size, 1);
  assert.equal(menu.writes.filter(w => w.index === 0).length, 1);
  const finalRequest = menu.tick();
  menu.stop();
  menu.requests[4].reject(new DOMException('Unmounted', 'AbortError'));
  await finalRequest;
  assert.equal(menu.timers.size, 0);
  menu.refresh();
  assert.equal(menu.requests.length, 5);
});


test('an exception during browser request cancellation cannot escape polling or cleanup', async () => {
  const menu = friendsMenuEffects({ abortThrows: true });
  menu.refresh(); menu.refresh();
  await settle();
  assert.equal(menu.timers.size, 1, 'a failed refresh still schedules a retry');
  menu.requests[0].reject(new DOMException('Aborted', 'AbortError'));
  await settle();
  assert.doesNotThrow(menu.stop);
  assert.equal(menu.timers.size, 0);
});
