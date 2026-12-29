/**
 * What a stack is worth: ICM against a straight share of the chips.
 */

import { describe, it, assert, equal } from './harness.js';
import { makeRng } from '../src/js/core/rng.js';
import { icmEquity } from '../src/js/core/odds.js';
import { icmWorthDrill } from '../src/js/trainers/advanced.js';
import { generateQuestion } from '../src/js/trainers/index.js';

describe('what a stack is worth', () => {
  it('grades ICM, offers the chip share as a wrong answer, and sorts the numbers', () => {
    const rng = makeRng(17);
    let short = 0;
    let big = 0;
    for (let i = 0; i < 150; i++) {
      const q = icmWorthDrill(rng, 6);
      assert(q, 'the drill finds a spot');
      equal(q.module, 'icm');
      const stacks = q.scenario.stacks.map((s) => s.chips);
      const total = stacks.reduce((a, b) => a + b, 0);
      const worth = icmEquity(stacks, [500, 300, 200])[0];
      const chips = Math.round(Math.round((stacks[0] / total) * 1000) / 10) * 10;
      const right = Number(q.options.find((o) => o.key === q.answer).label);
      assert(Math.abs(right - worth) <= 6, `${right} for an ICM worth of ${worth}`);
      assert(q.options.some((o) => Number(o.label) === chips), 'the chip share is one of the answers');
      const values = q.options.map((o) => Number(o.label));
      assert(values.every((v, k) => k === 0 || values[k - 1] < v), `answers in order: ${values}`);
      if (right > chips) short++; else big++;
    }
    assert(short > 20 && big > 20, `short and big stacks both come up (${short}/${big})`);
  });

  it('is asked in the ICM chapter', () => {
    const rng = makeRng(2);
    for (let i = 0; i < 100; i++) {
      if (/is your stack worth/.test(generateQuestion('icm', rng, 6).question)) return;
    }
    assert(false, 'the icm module never asks what a stack is worth');
  });
});
