/**
 * Committed or not: the stack-to-pot ratio put to the question it is for.
 */

import { describe, it, assert, equal } from './harness.js';
import { makeRng } from '../src/js/core/rng.js';
import { parseCards } from '../src/js/core/cards.js';
import { spr } from '../src/js/core/odds.js';
import { commitDrill, commitHand, committed } from '../src/js/trainers/postflop.js';
import { generateQuestion } from '../src/js/trainers/index.js';

const hand = (h, b) => commitHand(parseCards(h), parseCards(b));

describe('committed or not', () => {
  it('sorts a flop hand the way the lesson does', () => {
    equal(hand('Ah Qd', 'As 8c 3d'), 'top');
    equal(hand('Ah 5d', 'As 8c 3d'), null);
    equal(hand('Kh Kd', 'Qs 8c 3d'), 'overpair');
    equal(hand('8h 8d', 'Qs 8c 3d'), 'strong');
    equal(hand('Qh 8d', 'Qs 8c 3d'), 'strong');
    equal(hand('Ah Kd', 'Qs Qc 3d'), null);
  });

  it('commits by depth: everything shallow, overpairs at medium, only better deep', () => {
    assert(committed('top', 'low') && committed('overpair', 'mid') && committed('strong', 'deep'));
    assert(!committed('top', 'mid') && !committed('overpair', 'deep') && !committed('top', 'deep'));
  });

  it('asks every depth and hand, and grades by them', () => {
    const rng = makeRng(13);
    let yes = 0;
    let no = 0;
    for (let i = 0; i < 300; i++) {
      const q = commitDrill(rng, 4);
      if (!q) continue;
      equal(q.module, 'spr');
      equal(q.options.length, 2);
      assert(q.options[0].label.startsWith('Play for all'), 'all in is first');
      const ratio = spr(q.scenario.effectiveStack, q.scenario.pot);
      assert(ratio <= 3 || (ratio >= 4 && ratio <= 5.5) || ratio >= 7, `SPR ${ratio} sits on an edge`);
      const kind = commitHand(q.scenario.hole, q.scenario.board);
      assert(kind, 'the hand is one the lesson names');
      const depth = ratio <= 3 ? 'low' : ratio >= 7 ? 'deep' : 'mid';
      const right = q.options.find((o) => o.key === q.answer).label;
      equal(right.startsWith('Play for all'), committed(kind, depth), `${kind} at SPR ${ratio}`);
      if (committed(kind, depth)) yes++; else no++;
    }
    assert(yes > 40 && no > 40, `both answers come up (${yes}/${no})`);
  });

  it('is asked in the Stack Depth chapter', () => {
    const rng = makeRng(3);
    for (let i = 0; i < 100; i++) {
      if (/Are you playing for all the chips/.test(generateQuestion('spr', rng, 4).question)) return;
    }
    assert(false, 'the spr module never asks the commitment question');
  });
});
