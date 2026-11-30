import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isProblemStatePending, PROBLEM_STATE_CHANGED_EVENT, updateProblemBrowserState } from '../lib/problem-state-events.ts';

test('reader and catalogue mutations share a translation-family lock and authoritative state', async () => {
  const oldWindow = globalThis.window, oldFetch = globalThis.fetch;
  globalThis.window = new EventTarget();
  const changes = [];
  window.addEventListener(PROBLEM_STATE_CHANGED_EVENT, event => changes.push(event.detail));
  let resolveRequest, calls = 0;
  globalThis.fetch = () => { calls++; return new Promise(resolve => { resolveRequest = resolve; }); };
  try {
    let optimistic = false;
    const first = updateProblemBrowserState({ problemId: 1, translationGroupId: 'family', operation: 'favorite', source: 'reader', optimistic: () => { optimistic = true; } });
    assert.equal(optimistic, true);
    assert.equal(isProblemStatePending('family'), true);
    const duplicate = await updateProblemBrowserState({ problemId: 2, translationGroupId: 'family', operation: 'favorite', source: 'row', optimistic: () => assert.fail('the duplicate must not run') });
    assert.equal(duplicate, null);
    assert.equal(calls, 1);
    const state = { translationGroupId: 'family', favorite: true, favoriteCount: 3, solved: false, attempted: true };
    resolveRequest(Response.json({ ok: true, state }));
    assert.deepEqual((await first).state, state);
    assert.equal(isProblemStatePending('family'), false);
    assert.deepEqual(changes.map(change => change.pending), [true, false]);
    assert.deepEqual(changes[1].state, state);
  } finally { globalThis.window = oldWindow; globalThis.fetch = oldFetch; }
});

test('failed changes roll back and release the shared lock for a later retry', async () => {
  const oldWindow = globalThis.window, oldFetch = globalThis.fetch;
  globalThis.window = new EventTarget();
  const changes = [];
  window.addEventListener(PROBLEM_STATE_CHANGED_EVENT, event => changes.push(event.detail));
  globalThis.fetch = async () => new Response('failure', { status: 500 });
  let solved = false;
  try {
    await assert.rejects(updateProblemBrowserState({ problemId: 3, translationGroupId: 'rollback', operation: 'solve', source: 'reader',
      optimistic: () => { solved = true; }, rollback: () => { solved = false; }
    }), /update failed/);
    assert.equal(solved, false);
    assert.equal(isProblemStatePending('rollback'), false);
    assert.equal(changes.at(-1).pending, false);
    assert.equal(changes.at(-1).state, undefined);
    globalThis.fetch = async () => Response.json({ state: { translationGroupId: 'rollback', solved: true, attempted: false, favorite: false, favoriteCount: 0 } });
    assert.equal((await updateProblemBrowserState({ problemId: 3, translationGroupId: 'rollback', operation: 'solve', source: 'reader' })).state.solved, true);
  } finally { globalThis.window = oldWindow; globalThis.fetch = oldFetch; }
});
