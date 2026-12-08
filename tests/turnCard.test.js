/**
 * The turn card: what it changed. Graded on readTurn, which reads each thing
 * a turn can do on its own; only turns that did exactly one are asked.
 */

import { describe, it, assert, equal } from './harness.js';
import { makeRng } from '../src/js/core/rng.js';
import { parseCards } from '../src/js/core/cards.js';
import { turnCardDrill, readTurn, straightPossible } from '../src/js/trainers/postflop.js';
import { generateQuestion } from '../src/js/trainers/index.js';

const right = (q) => q.options.find((o) => o.key === q.answer).label;
const read = (flop, turn) => readTurn(parseCards(flop), parseCards(turn)[0]);

describe('the turn card', () => {
  it('reads what a turn did to a known flop', () => {
    equal(read('Kh 7h 2c', 'Ah').join(), 'flush,overcard');
    equal(read('Kh 7h 2c', '3h').join(), 'flush');
    equal(read('Qd 8c 3s', '9h').join(), 'straight');
    equal(read('Kd 8c 3s', '8h').join(), 'paired');
    equal(read('Td 7c 2s', 'Qh').join(), 'overcard');
    equal(read('Kd 8c 3s', '2h').join(), '');
    // A straight already possible on the flop is not brought by the turn.
    equal(read('9d 8c 7s', '6h').join(), '');
  });

  it('counts the ace low for a straight', () => {
    assert(straightPossible([14, 2, 4]));
    assert(!straightPossible([14, 9, 4]));
  });

  it('asks a flop and a turn, no hand, five answers in a fixed order', () => {
    const rng = makeRng(7);
    const kinds = {};
    for (let i = 0; i < 300; i++) {
      const q = turnCardDrill(rng, 4);
      if (!q) continue;
      equal(q.module, 'streets');
      equal(q.scenario.board.length, 4);
      equal(q.scenario.hole, undefined);
      equal(q.options.length, 5);
      assert(q.options[4].label.startsWith('A blank'), 'the blank is last');
      const changes = readTurn(q.scenario.board.slice(0, 3), q.scenario.board[3]);
      assert(changes.length <= 1, 'a turn that did two things is asked');
      const label = right(q);
      const kind = changes[0] || 'blank';
      kinds[kind] = (kinds[kind] || 0) + 1;
      const starts = { flush: 'It brought the flush', straight: 'It brought a straight', paired: 'It paired', overcard: 'An overcard', blank: 'A blank' };
      assert(label.startsWith(starts[kind]), `${label} for a ${kind} turn`);
    }
    for (const k of ['flush', 'straight', 'paired', 'overcard', 'blank']) {
      assert(kinds[k] > 5, `a ${k} turn comes up (${JSON.stringify(kinds)})`);
    }
  });

  it('is asked in the Turn & River chapter', () => {
    const rng = makeRng(4);
    for (let i = 0; i < 200; i++) {
      const q = generateQuestion('streets', rng, 4);
      if (/The turn is/.test(q.question)) return;
    }
    assert(false, 'the streets module never asks about the turn card');
  });
});
