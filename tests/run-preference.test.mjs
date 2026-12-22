import test from 'node:test';
import assert from 'node:assert/strict';
import { runPreference } from '../scripts/run-preference.mjs';

test('prefer the Max offered by the host and preserve the exact API value', () => {
  assert.deepEqual(runPreference(['low','medium','high','max']), { reasoning_effort:'max' });
  assert.deepEqual(runPreference(['low','Max','other']), { reasoning_effort:'Max' });
});
test('use the highest supported fallback on an ordered list and do not fabricate capabilities', () => {
  assert.deepEqual(runPreference(['low','medium','high']), { reasoning_effort:'high' });
  for (const unsupported of [[],undefined,null,'max',[{}, 5,'private data']]) {
    assert.deepEqual(runPreference(unsupported), {});
  }
});
