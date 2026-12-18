import test from 'node:test';
import assert from 'node:assert/strict';
import { startPair, pairStep, pairStatus, restorePair } from '../public/pair.mjs';
import { chatEdition } from '../public/game.mjs';

const deck = { questions: Array.from({length:7}, (_, i) => ({
  id: 'q'+i, type: 'single', choices: ['A','B','C','D'], answer: {label:'A', aliases:[]},
})) };
const item = chatEdition(deck);
test('pair holds scores until both submit and alternates the opening player', () => {
  let state = startPair(item, [' A ', 'B']);
  for (let i = 0; i < 7; i++) {
    const first = i % 2;
    const before = pairStatus(item, state);
    assert.equal(before.player, first);
    assert.equal(before.index, i);
    state = pairStep(item, state, first);
    assert.equal(state.phase, 'pass');
    assert.equal(pairStep(item, state, 0), state);
    assert.deepEqual(pairStatus(item, state).scores, before.scores);
    assert.equal(pairStatus(item, state).history.length, i);
    state = pairStep(item, state, 'ready');
    assert.equal(pairStatus(item,state).player, 1-first);
    state = pairStep(item, state, 1-first);
    assert.equal(state.phase, 'reveal');
    assert.deepEqual(pairStatus(item, state).scores, [(i+1)*100,0]);
    assert.deepEqual(pairStatus(item, state).history[i].answers,['A','B']);
    assert.deepEqual(restorePair(deck, JSON.parse(JSON.stringify(state))),state);
    state = pairStep(item, state, 'next');
  }
  assert.equal(state.phase,'done');
  assert.equal(pairStep(item, state, 0),state);
  assert.deepEqual(restorePair(deck,state),state);
});

test('pair rejects stale or impossible turns and duplicate players', () => {
  const state = startPair(item, ['', '']);
  assert.throws(()=>startPair(item, ['A', ' a ']));
  for (const patch of [{phase:'pass'}, {phase:'done'}, {picks:[4]}, {signature:'old'}, {names:[]}, {phase:'reveal'}]) {
    assert.equal(restorePair(deck,{ ...state, ...patch }),null);
  }
  assert.equal(pairStep(item, state, 4), state);
  assert.deepEqual(restorePair(deck, pairStep(item,state,1)).picks,[1]);
});
