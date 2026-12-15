/**
 * The river card: which draws got there. Graded on readRiver; only boards
 * with both a flush draw and a straight draw open on the turn are asked.
 */

import { describe, it, assert, equal } from './harness.js';
import { makeRng } from '../src/js/core/rng.js';
import { parseCards } from '../src/js/core/cards.js';
import { riverCardDrill, readRiver } from '../src/js/trainers/postflop.js';
import { generateQuestion } from '../src/js/trainers/index.js';

const right = (q) => q.options.find((o) => o.key === q.answer).label;
const read = (board, river) => readRiver(parseCards(board), parseCards(river)[0]);

describe('the river card', () => {
  it('reads which draws a known river completed', () => {
    const r1 = read('Kh 9h 4c 2d', '7h');
    assert(r1.flushOpen && r1.straightOpen && r1.flush && !r1.straight);
    const r2 = read('Kh 9h 4c 2d', 'Ts');
    assert(!r2.flush && r2.straight);
    const r3 = read('Kh 9h 4c 2d', 'Jh');
    assert(r3.flush && r3.straight);
    const r4 = read('Kh 9h 4c 2d', '7s');
    assert(!r4.flush && !r4.straight);
    // A flush already possible on the turn leaves no flush draw.
    equal(read('Kh 9h 4h 2d', '7h').flushOpen, false);
  });

  it('asks a turned board and a river, four answers in a fixed order, all four coming up', () => {
    const rng = makeRng(9);
    const kinds = {};
    for (let i = 0; i < 200; i++) {
      const q = riverCardDrill(rng, 4);
      assert(q, 'the drill always finds a spot');
      equal(q.module, 'streets');
      equal(q.scenario.board.length, 5);
      equal(q.scenario.hole, undefined);
      equal(q.options.length, 4);
      assert(q.options[3].label.startsWith('Neither'), 'neither is last');
      const turn = q.scenario.board.slice(0, 4);
      const r = readRiver(turn, q.scenario.board[4]);
      assert(r.flushOpen && r.straightOpen, 'both draws open on the turn');
      const kind = r.flush && r.straight ? 'Both' : r.flush ? 'The flush' : r.straight ? 'The straight' : 'Neither';
      assert(right(q).startsWith(kind), `${right(q)} for ${kind}`);
      kinds[kind] = (kinds[kind] || 0) + 1;
    }
    for (const k of ['Both', 'The flush', 'The straight', 'Neither']) assert(kinds[k] > 20, `${k} comes up (${JSON.stringify(kinds)})`);
  });

  it('is asked in the Turn & River chapter', () => {
    const rng = makeRng(6);
    for (let i = 0; i < 200; i++) {
      if (/Which draws got there/.test(generateQuestion('streets', rng, 4).question)) return;
    }
    assert(false, 'the streets module never asks about the river card');
  });
});
