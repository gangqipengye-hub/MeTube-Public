import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Cdp} from './lib/cdp.mjs';

function fixture(sequence) {
  const cdp = new Cdp(null);
  let marked = false, sent = false, polls = 0;
  cdp.evaluate = async expression => {
    if (!sent) {
      assert.match(expression, /window\[.*\]=true/);
      marked = true;
      return true;
    }
    assert.match(expression, /!Object\.hasOwn\(window,/);
    assert.match(expression, /document\.readyState !== 'loading'/);
    const next = sequence[Math.min(polls++, sequence.length - 1)];
    if (next instanceof Error) throw next;
    return next;
  };
  cdp.send = async (method, params) => {
    assert(marked, 'old document marked before reload');
    assert.equal(method, 'Page.reload');
    assert.deepEqual(params, {ignoreCache:true});
    sent = true;
  };
  return {cdp, polls:()=>polls};
}

test('reload waits past stale DOM, context destruction and loading document', async () => {
  const f = fixture([false, new Error('Execution context was destroyed.'), false, true]);
  await f.cdp.reloadFresh(2000);
  assert.equal(f.polls(), 4);
});
test('reload cannot pass on stale document only', async () => {
  const f = fixture([false]);
  await assert.rejects(f.cdp.reloadFresh(200), /fresh document/);
});
test('unrelated CDP errors fail rather than being hidden', async () => {
  const f = fixture([new Error('unrelated CDP error')]);
  await assert.rejects(f.cdp.reloadFresh(2000), /unrelated CDP error/);
  assert.equal(f.polls(), 1);
});
