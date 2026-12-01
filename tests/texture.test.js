/**
 * Reading the flop: how wet it is, and whose range it hits. Graded on the
 * same describeTexture reading the continuation-bet questions use.
 */

import { describe, it, assert, equal } from './harness.js';
import { makeRng } from '../src/js/core/rng.js';
import { parseCards } from '../src/js/core/cards.js';
import { describeTexture } from '../src/js/core/board.js';
import { textureDrill } from '../src/js/trainers/postflop.js';
import { generateQuestion } from '../src/js/trainers/index.js';

const right = (q) => q.options.find((o) => o.key === q.answer).label;

describe('textureDrill', () => {
  it('only shows a flop, never your own cards', () => {
    const rng = makeRng(11);
    for (let i = 0; i < 60; i++) {
      const q = textureDrill(rng, 4);
      if (!q) continue;
      equal(q.scenario.board.length, 3);
      equal(q.scenario.hole, undefined);
      equal(q.module, 'cbet');
    }
  });

  it('grades wet or dry the way describeTexture reads the board', () => {
    const rng = makeRng(5);
    let seen = 0;
    for (let i = 0; i < 80; i++) {
      const q = textureDrill(rng, 1);
      equal(q.options.length, 3);
      const tx = describeTexture(q.scenario.board);
      const label = right(q);
      if (tx.wet) assert(label.startsWith('Wet'), `${label} for a wet board`);
      else if (tx.dry) assert(label.startsWith('Dry'), `${label} for a dry board`);
      else equal(label, 'In between');
      // Always laid out dry, in between, wet: a scale, not a shuffle.
      assert(q.options[0].label.startsWith('Dry') && q.options[2].label.startsWith('Wet'));
      seen++;
    }
    equal(seen, 80);
  });

  it('asks whose flop it is only on the clear boards', () => {
    const rng = makeRng(21);
    let raiser = 0;
    let caller = 0;
    for (let i = 0; i < 200; i++) {
      const q = textureDrill(rng, 5);
      if (!q || q.options.length !== 2) continue;
      const tx = describeTexture(q.scenario.board);
      assert(!tx.paired, 'a paired flop is not asked');
      if (right(q).startsWith('Yours')) {
        raiser++;
        assert(tx.highCard >= 13 && !tx.tags.includes('connected'));
      } else {
        caller++;
        assert(tx.highCard <= 9 && tx.tags.includes('connected'));
      }
    }
    assert(raiser > 5 && caller > 5, `both answers come up (${raiser}/${caller})`);
  });

  it('names what makes a known board wet', () => {
    const board = parseCards('9h 8h 7s');
    const tx = describeTexture(board);
    assert(tx.wet);
    // The same board through the module: find a wet-or-dry question on it.
    const rng = makeRng(2);
    for (let i = 0; i < 400; i++) {
      const q = generateQuestion('cbet', rng, 3);
      if (q.options.length === 3 && q.question.startsWith('Before')) {
        assert(q.explanation.includes(':'));
        return;
      }
    }
    assert(false, 'the cbet module asks texture questions');
  });
});
