/**
 * Postflop drills: continuation betting, defence frequencies, bluff catching
 * and bet sizing. The graded answers come from board texture plus real equity,
 * not from a table of hand-written verdicts.
 */

import { makeDeck, cardsToString, rankOf } from '../core/cards.js';
import { evaluate, categoryOf, describeScore, CAT } from '../core/evaluator.js';
import { handEquity } from '../core/equity.js';
import {
  minimumDefenceFrequency, breakEvenBluffFrequency, bluffShareOfRange,
  requiredEquity, spr,
} from '../core/odds.js';
import { shuffle, randInt } from '../core/rng.js';
import { PROFILES } from '../engine/bots.js';
import {
  readRange, equityAgainst, READ_BANDS, nearestBand, marginFor,
} from '../core/handRead.js';

/** Street names as a reader says them, so a question can open with one. */
const STREET_NAMES = { flop: 'Flop', turn: 'Turn', river: 'River' };
import { buildChoices, percentDistractors, attempt, describeTexture, pct } from './helpers.js';
import { t } from '../i18n/index.js';

// Read through t() at call time rather than once at module load: the language
// can change while the app is open, and a constant captured at import would
// still be in whichever language happened to be current then.
const SIZE_SMALL = () => t('Bet small (about a third of the pot)');
const SIZE_BIG = () => t('Bet big (about three quarters of the pot)');
const CHECK = () => t('Check');

/**
 * A dealt spot for a question that is really about arithmetic.
 *
 * "The pot is 100 and they bet 75" is an exam question; the same numbers with
 * a flop and your two cards under them is a hand of poker. The maths does not
 * change — that is the point, and the explanation says so where it matters.
 *
 * @param {function} rng
 * @param {number} boardSize  3 for a flop, 4 a turn, 5 a river
 * @param {function} [wanted] optional predicate on (hero, board) to keep the
 *                            picture honest when the question claims something
 *                            about what you are holding
 */
function dealtSpot(rng, boardSize, wanted) {
  return attempt(() => {
    const deck = shuffle(rng, makeDeck());
    const hero = deck.slice(0, 2);
    const board = deck.slice(2, 2 + boardSize);
    if (wanted && !wanted(hero, board)) return null;
    return { hole: hero, board };
  }, 200);
}

/** Nothing at all: the hand a pure bluff is made with. */
const missedEverything = (hero, board) => categoryOf(evaluate([...hero, ...board])) === CAT.HIGH_CARD;

/**
 * A pair that is not the best pair available — the hand that can only beat a
 * bluff, which is exactly what a bluff catcher is.
 */
function bluffCatcher(hero, board) {
  const score = evaluate([...hero, ...board]);
  if (categoryOf(score) !== CAT.PAIR) return false;
  const topBoard = Math.max(...board.map(rankOf));
  return !hero.some((c) => rankOf(c) >= topBoard);
}

/**
 * Should you continuation bet, and how big?
 * The heuristic: on dry boards your whole range can bet small, because the
 * caller missed too. On wet boards you need a real hand to keep firing.
 */
export function cbetDrill(rng, difficulty = 3) {
  const spot = attempt(() => {
    const deck = shuffle(rng, makeDeck());
    const hero = deck.slice(0, 2);
    const board = deck.slice(2, 5);
    const equity = handEquity([hero], board, { trials: 900, rng }).equity[0];
    const texture = describeTexture(board);
    // Skip the genuinely close spots; a drill should have a defensible answer.
    if (equity > 0.42 && equity < 0.48) return null;
    return { hero, board, equity, texture };
  });
  if (!spot) return null;

  const { hero, board, equity, texture } = spot;
  let correct;
  let why;

  if (equity >= 0.70) {
    correct = texture.wet ? SIZE_BIG() : SIZE_SMALL();
    why = texture.wet
      ? t('You are well ahead ({equity} equity) on a board that gives them plenty of draws. Bet big: charge the '
        + 'draws and build the pot while you are in front.', { equity: pct(equity) })
      : t('You are well ahead ({equity} equity) on a dry board. Bet small — they have few draws to charge, and a '
        + 'small bet keeps their weak hands in.', { equity: pct(equity) });
  } else if (equity >= 0.48) {
    correct = texture.wet ? SIZE_BIG() : SIZE_SMALL();
    why = texture.wet
      ? t('{equity} equity on a coordinated board. Bet big to deny equity — checking lets every draw see a free '
        + 'card.', { equity: pct(equity) })
      : t('{equity} equity on a dry board. A small bet works with your whole range: they missed this flop as '
        + 'often as you did.', { equity: pct(equity) });
  } else if (!texture.wet) {
    correct = SIZE_SMALL();
    why = t('You only have {equity} equity, but this board is dry and disconnected. A small continuation bet '
      + 'folds out everything that missed, and that is most of their range.', { equity: pct(equity) });
  } else {
    correct = CHECK();
    why = t('{equity} equity on a wet, connected board. They have too many hands that will continue — a bluff '
      + 'here just donates chips. Check and give up cheaply.', { equity: pct(equity) });
  }

  const { options, answer } = buildChoices(rng, correct, [SIZE_SMALL(), SIZE_BIG(), CHECK()]);
  return {
    module: 'cbet',
    difficulty,
    scenario: { board, hole: hero, texture: texture.tags },
    question: t('You raised preflop and the big blind called. They check to you on the flop. What now?'),
    options,
    answer,
    explanation: `${t('{board} is {tags}.',
      { board: cardsToString(board), tags: texture.tags.map((tag) => t(tag)).join(', ') })} ${why}`,
    xp: 14 + difficulty * 3,
  };
}

/** How wet a flop is, as a word: the three answers of a texture question. */
const WET = () => t('Wet: lots of draws and strong hands');
const MIDDLE = () => t('In between');
const DRY = () => t('Dry: few draws, little to fear');

/**
 * The three things that make a flop wet, each scored the way describeTexture
 * scores it, so the explanation can name exactly the ones this board has.
 */
function wetPoints(board, texture) {
  const out = [];
  out.push(texture.monotone
    ? t('one suit three times: a flush is already possible')
    : texture.twoTone ? t('two of a suit: flush draws are out') : t('three suits: no flush draw'));
  out.push(texture.tags.includes('connected')
    ? t('the cards sit close together: straight draws everywhere')
    : t('not all three close together: fewer straight draws'));
  out.push(texture.highCard <= 11
    ? t('nothing above a jack: the middle cards a caller holds hit it')
    : t('a high card on top: it hits the raiser more than the caller'));
  return out;
}

/** Wet or dry? Only the board, read the way the coach reads it. */
function wetOrDry(rng, difficulty) {
  const deck = shuffle(rng, makeDeck());
  const board = deck.slice(0, 3);
  const texture = describeTexture(board);
  const correct = texture.wet ? WET() : texture.dry ? DRY() : MIDDLE();
  const { options, answer } = buildChoices(rng, correct, [DRY(), MIDDLE(), WET()], {
    sorted: (a, b) => [DRY(), MIDDLE(), WET()].indexOf(a) - [DRY(), MIDDLE(), WET()].indexOf(b),
  });
  const plan = texture.wet
    ? t('On a wet flop bet big with real hands and check your misses: too much of their range continues.')
    : texture.dry
      ? t('On a dry flop a small bet works with your whole range: they missed it as often as you did.')
      : t('In between: a small bet still does most of the work, but slow down when they call.');
  return {
    module: 'cbet',
    difficulty,
    // No texture line under the board: naming its tags would give the answer away.
    scenario: { board },
    question: t('Before you think about your own two cards: how wet is this flop?'),
    options,
    answer,
    explanation: `${t('{board}: {points}.', { board: cardsToString(board), points: wetPoints(board, texture).join('; ') })} ${plan}`,
    xp: 10 + difficulty * 2,
  };
}

/**
 * Whose flop is it? The raiser opened with the big cards, the big blind
 * called with the small connected ones. Only the clear boards are asked, so
 * the answer is never a coin toss.
 */
function whoseFlop(rng, difficulty) {
  const spot = attempt(() => {
    const board = shuffle(rng, makeDeck()).slice(0, 3);
    const texture = describeTexture(board);
    if (texture.paired) return null;
    const connected = texture.tags.includes('connected');
    if (texture.highCard >= 13 && !connected) return { board, texture, raiser: true };
    if (texture.highCard <= 9 && connected) return { board, texture, raiser: false };
    return null;
  }, 400);
  if (!spot) return null;
  const RAISER = t('Yours, the preflop raiser');
  const CALLER = t('The big blind\'s, who called');
  const { options, answer } = buildChoices(rng, spot.raiser ? RAISER : CALLER, [RAISER, CALLER], { sorted: (a, b) => (a === RAISER ? -1 : 0) - (b === RAISER ? -1 : 0) });
  return {
    module: 'cbet',
    difficulty,
    scenario: { board: spot.board },
    question: t('You raised preflop and the big blind called. Whose flop is this: who has more strong hands here?'),
    options,
    answer,
    explanation: spot.raiser
      ? t('{board}: an ace or king on top with nothing connected. You opened with most of the big aces and kings; '
        + 'the big blind would often have three-bet those. Your range hits this flop harder, so you can bet often and small.',
      { board: cardsToString(spot.board) })
      : t('{board}: low and connected. The big blind calls with the small suited and connected hands that make two pair, '
        + 'sets and straights here, while your big cards mostly missed. Bet less often, and check more of your range.',
      { board: cardsToString(spot.board) }),
    xp: 12 + difficulty * 2,
  };
}

/**
 * Reading the flop before reading your hand: how wet it is, and whose range
 * it hits. The continuation bet questions grade on the same reading, so this
 * is the step before them, asked on its own.
 */
export function textureDrill(rng, difficulty = 3) {
  return difficulty >= 3 && rng() < 0.5 ? whoseFlop(rng, difficulty) : wetOrDry(rng, difficulty);
}

/* ---- the turn card ------------------------------------------------------ */

/** Can three of these ranks sit inside one straight? An ace counts low too. */
export function straightPossible(ranks) {
  const set = new Set(ranks);
  if (set.has(14)) set.add(1);
  for (let low = 1; low <= 10; low++) {
    let n = 0;
    for (let r = low; r < low + 5; r++) if (set.has(r)) n++;
    if (n >= 3) return true;
  }
  return false;
}

/**
 * What a turn card did to the flop, each thing it can do read on its own:
 * a third card of a suit, a straight that was not possible before, a pair,
 * a card above everything on the flop. None of them is a blank.
 */
export function readTurn(flop, turn) {
  const flopRanks = flop.map(rankOf);
  const suits = [0, 0, 0, 0];
  for (const c of flop) suits[c & 3]++;
  const r = rankOf(turn);
  const changes = [];
  if (suits[turn & 3] === 2) changes.push('flush');
  if (!straightPossible(flopRanks) && straightPossible([...flopRanks, r])) changes.push('straight');
  if (flopRanks.includes(r)) changes.push('paired');
  if (r > Math.max(...flopRanks)) changes.push('overcard');
  return changes;
}

const TURN_ANSWERS = {
  flush: () => t('It brought the flush: a third card of one suit'),
  straight: () => t('It brought a straight that was not there'),
  paired: () => t('It paired the board'),
  overcard: () => t('An overcard: higher than everything on the flop'),
  blank: () => t('A blank: it changed nothing'),
};
const TURN_ORDER = ['flush', 'straight', 'paired', 'overcard', 'blank'];

/**
 * The turn card: what did it change? The step before deciding whether to bet
 * again, asked on its own. Only turns that did exactly one thing are asked,
 * so the answer is never two of the five.
 */
export function turnCardDrill(rng, difficulty = 4) {
  const spot = attempt(() => {
    const deck = shuffle(rng, makeDeck());
    const flop = deck.slice(0, 3);
    const flopTexture = describeTexture(flop);
    // A flush already possible, or a paired flop, muddies what the turn did.
    if (flopTexture.monotone || flopTexture.paired) return null;
    const turn = deck[3];
    const changes = readTurn(flop, turn);
    if (changes.length > 1) return null;
    return { flop, turn, kind: changes[0] || 'blank' };
  }, 400);
  if (!spot) return null;
  const correct = TURN_ANSWERS[spot.kind]();
  const labels = TURN_ORDER.map((k) => TURN_ANSWERS[k]());
  const { options, answer } = buildChoices(rng, correct, labels, {
    sorted: (a, b) => labels.indexOf(a) - labels.indexOf(b),
  });
  const turnStr = cardsToString([spot.turn]);
  const why = {
    flush: t('{turn} is the third card of its suit, so a flush draw from the flop has arrived. The caller holds those draws far more often than you do: with one pair, slow down.', { turn: turnStr }),
    straight: t('With {turn}, three ranks fit inside one straight, so the connected hands a caller keeps have just got there. With one pair, slow down; with a straight draw of your own, it is a card to bet.', { turn: turnStr }),
    paired: t('{turn} pairs a flop card. Few hands have just made trips, so whoever was ahead on the flop usually still is: a good card to keep betting your range.', { turn: turnStr }),
    overcard: t('{turn} is higher than every flop card. The preflop raiser holds more of the big cards, so this is the scare card to bet again, and the one that worries their pairs.', { turn: turnStr }),
    blank: t('{turn} adds no flush, no straight, no pair and nothing above the flop. Nothing changed: keep betting the hands you bet the flop for value, and give up the bluffs that have nothing behind them.', { turn: turnStr }),
  }[spot.kind];
  return {
    module: 'streets',
    difficulty,
    // Board only: the question is about the card, not your hand.
    scenario: { board: [...spot.flop, spot.turn] },
    question: t('You bet the flop {flop} and were called. The turn is {turn}. What did that card change?',
      { flop: cardsToString(spot.flop), turn: turnStr }),
    options,
    answer,
    explanation: why,
    xp: 14 + difficulty * 2,
  };
}

/* ---- the river card ----------------------------------------------------- */

/**
 * The draws a turned board leaves open, and which of them the river card
 * completed. A flush draw is open when a suit is on the board twice and none
 * three times; a straight draw when no three ranks yet fit in one straight
 * but two do.
 */
export function readRiver(turnBoard, river) {
  const ranks = turnBoard.map(rankOf);
  const suits = [0, 0, 0, 0];
  for (const c of turnBoard) suits[c & 3]++;
  const flushOpen = Math.max(...suits) === 2;
  const straightOpen = !straightPossible(ranks);
  return {
    flushOpen,
    straightOpen,
    flush: flushOpen && suits[river & 3] === 2,
    straight: straightOpen && straightPossible([...ranks, rankOf(river)]),
  };
}

const RIVER_ANSWERS = {
  flush: () => t('The flush got there'),
  straight: () => t('The straight got there'),
  both: () => t('Both got there'),
  neither: () => t('Neither: every draw missed'),
};
const RIVER_ORDER = ['flush', 'straight', 'both', 'neither'];

/**
 * The river card: which draws arrived? On the river a draw has either got
 * there or missed, and that splits every range in two. Only boards where both
 * a flush draw and a straight draw were open on the turn are asked, so all
 * four answers are always possible. The kind is chosen first, so a rare one
 * (both arriving at once) comes up as often as the others.
 */
export function riverCardDrill(rng, difficulty = 4) {
  const want = RIVER_ORDER[randInt(rng, RIVER_ORDER.length)];
  const spot = attempt(() => {
    const deck = shuffle(rng, makeDeck());
    const board = deck.slice(0, 4);
    if (new Set(board.map(rankOf)).size < 4) return null;
    const river = deck[4];
    const read = readRiver(board, river);
    if (!read.flushOpen || !read.straightOpen) return null;
    // A straight draw that nothing completes is no draw at all.
    if (!deck.slice(4).some((c) => straightPossible([...board.map(rankOf), rankOf(c)]))) return null;
    const kind = read.flush && read.straight ? 'both' : read.flush ? 'flush' : read.straight ? 'straight' : 'neither';
    return kind === want ? { board, river, kind } : null;
  }, 3000);
  if (!spot) return null;
  const labels = RIVER_ORDER.map((k) => RIVER_ANSWERS[k]());
  const { options, answer } = buildChoices(rng, RIVER_ANSWERS[spot.kind](), labels, {
    sorted: (a, b) => labels.indexOf(a) - labels.indexOf(b),
  });
  const river = cardsToString([spot.river]);
  const why = {
    flush: t('{river} is the third card of the suit that was on the turn twice: the flush draws arrived, the straight draws missed. A big bet from the player who called along now is mostly a flush; one pair is a bluff-catcher at best.', { river }),
    straight: t('{river} puts three ranks inside one straight: the straight draws arrived, the flush draws missed. A caller who chased now has either a straight or nothing, so their big bets are polarised.', { river }),
    both: t('{river} completes the flush and a straight at once: the worst river there is for one pair. Almost every draw the caller had has got there; check, and fold to a big bet without a strong hand.', { river }),
    neither: t('{river} brings no third suited card and no straight: every draw missed. Missed draws have no showdown value, so they bluff or give up. Your medium pair is good more often now, and a caller\'s sudden big bet is often a missed draw.', { river }),
  }[spot.kind];
  return {
    module: 'streets',
    difficulty,
    scenario: { board: [...spot.board, spot.river] },
    question: t('The turn left a flush draw and a straight draw on {board}. The river is {river}. Which draws got there?',
      { board: cardsToString(spot.board), river }),
    options,
    answer,
    explanation: why,
    xp: 14 + difficulty * 2,
  };
}

/** Minimum defence frequency: how much you must call to stop being bluffed. */
export function mdfDrill(rng, difficulty = 4) {
  const dealt = dealtSpot(rng, 3 + randInt(rng, 2));
  if (!dealt) return null;
  const pot = (4 + randInt(rng, 10)) * 10;
  const fraction = [0.33, 0.5, 0.66, 0.75, 1][randInt(rng, 5)];
  const bet = Math.round(pot * fraction / 5) * 5;
  const mdf = minimumDefenceFrequency(bet, pot);
  const truePct = Math.round(mdf * 100);
  const { options, answer } = buildChoices(
    rng, `${truePct}%`, percentDistractors(rng, truePct, 3, 12, 7).map((p) => `${p}%`),
  );

  return {
    module: 'mdf',
    difficulty,
    scenario: { ...dealt, pot, toCall: bet },
    question: t('The pot is {pot} and your opponent bets {bet}. What share of your range must you continue with '
      + 'to stop a pure bluff from printing money?', { pot, bet }),
    options,
    answer,
    entry: { unit: '%', value: truePct, tolerance: 2 },
    explanation: t('Minimum defence frequency is pot ÷ (pot + bet) = {pot} ÷ {total} = {mdf}. Fold more often '
      + 'than that and any two cards can profitably bluff you. Note this is a defensive guideline, not a law: '
      + 'against someone who never bluffs, over-folding is correct.',
      { pot, total: pot + bet, mdf: pct(mdf, 1) }),
    xp: 16 + difficulty * 3,
  };
}

/** How often does a bluff have to work? */
export function bluffMathDrill(rng, difficulty = 4) {
  const dealt = dealtSpot(rng, 5, missedEverything);
  if (!dealt) return null;
  const pot = (4 + randInt(rng, 10)) * 10;
  const fraction = [0.5, 0.66, 0.75, 1, 1.5][randInt(rng, 5)];
  const bet = Math.round(pot * fraction / 5) * 5;
  const need = breakEvenBluffFrequency(bet, pot);
  const truePct = Math.round(need * 100);
  const { options, answer } = buildChoices(
    rng, `${truePct}%`, percentDistractors(rng, truePct, 3, 12, 7).map((p) => `${p}%`),
  );

  return {
    module: 'bluffing',
    difficulty,
    scenario: { ...dealt, pot, betSize: bet },
    question: t('You have missed everything — this hand wins nothing at showdown. You want to bluff {bet} into '
      + 'a pot of {pot}. How often must they fold for this to break even?', { bet, pot }),
    options,
    answer,
    entry: { unit: '%', value: truePct, tolerance: 2 },
    explanation: t('You risk {bet} to win {pot}, so you need {bet} ÷ {total} = {need}. Bigger bluffs need to work '
      + 'more often — which is why sizing up is not automatically better.',
      { bet, pot, total: bet + pot, need: pct(need, 1) }),
    xp: 16 + difficulty * 3,
  };
}

/** Balanced bluff-to-value ratio for a river bet. */
export function balanceDrill(rng, difficulty = 5) {
  // A range question, not a hand question: the board is the shared context,
  // so this one shows the river and no hole cards.
  const dealt = dealtSpot(rng, 5);
  if (!dealt) return null;
  const pot = 100;
  const fraction = [0.5, 0.75, 1][randInt(rng, 3)];
  const bet = Math.round(pot * fraction);
  const share = bluffShareOfRange(bet, pot);
  const truePct = Math.round(share * 100);
  const { options, answer } = buildChoices(
    rng, `${truePct}%`, percentDistractors(rng, truePct, 3, 12, 6).map((p) => `${p}%`),
  );

  return {
    module: 'bluffing',
    difficulty,
    scenario: { board: dealt.board, pot, betSize: bet },
    question: t('You bet {bet} into {pot} on the river. For a balanced range that gives your opponent no '
      + 'profitable choice, what share of your betting hands should be bluffs?', { bet, pot }),
    options,
    answer,
    entry: { unit: '%', value: truePct, tolerance: 2 },
    explanation: t('Your opponent needs {need} to call. To make them exactly indifferent, bluffs should be {share} '
      + 'of your betting range — roughly {ratio} bluffs for every value hand. At pot size that is the familiar '
      + '1 bluff per 2 value bets.',
      { need: pct(requiredEquity(bet, pot + bet), 1), share: pct(share, 1), ratio: (share / (1 - share)).toFixed(2) }),
    xp: 20 + difficulty * 3,
  };
}

/**
 * Bluff catching against a known player type — the drill that turns
 * "reading players" into arithmetic.
 */
export function bluffCatchDrill(rng, difficulty = 4) {
  const keys = ['rock', 'tag', 'lag', 'station', 'maniac'];
  const villain = PROFILES[keys[randInt(rng, keys.length)]];
  const dealt = dealtSpot(rng, 5, bluffCatcher);
  if (!dealt) return null;
  const pot = (4 + randInt(rng, 8)) * 10;
  const fraction = [0.5, 0.75, 1][randInt(rng, 3)];
  const bet = Math.round(pot * fraction / 5) * 5;
  const need = requiredEquity(bet, pot + bet);

  // `villain.bluff` was used here as "how often they bluff", and it is not
  // that: it is a knob inside the bot's decision, rolled only for hands under
  // an equity ceiling and competing with every value bet. The share of an
  // actual betting range that is air comes out lower — 31% against a stated
  // 55% for the maniac — and grading on the knob marked the wrong answer in
  // 113 of 345 generated spots. Build the range and price the call against it.
  const line = { toCall: 0, street: 'river', heroIsAggressor: false, dead: dealt.hole };
  const range = readRange(villain.key, dealt.board, 'bet', line);
  if (!range) return null;
  const equity = equityAgainst(range, dealt.hole, dealt.board);
  const bluffFreq = range.share.air;
  if (Math.abs(equity - need) < 0.05) return null;

  const shouldCall = equity > need;
  const { options, answer } = buildChoices(rng, shouldCall ? t('Call') : t('Fold'), [t('Call'), t('Fold')]);
  const opener = t('You need to be right {need} of the time. Of every hand {name} would bet here, {freq} is air '
    + '— so your hand wins {equity} of the time. {tell}',
  { need: pct(need, 1), name: villain.name, freq: pct(bluffFreq), equity: pct(equity), tell: t(villain.tell) });
  const verdict = shouldCall
    ? t('Since {equity} beats the {need} you need, this is a profitable call.',
      { equity: pct(equity), need: pct(need) })
    : t('Since {equity} falls short of the {need} you need, folding is correct.',
      { equity: pct(equity), need: pct(need) });

  return {
    module: 'exploit',
    difficulty,
    scenario: { ...dealt, pot, toCall: bet, villain: { name: villain.name, style: t(villain.style), tag: villain.tag, tell: t(villain.tell) } },
    question: t('River. You have {hand} — it beats a bluff and nothing else. {name} ({style}) bets {bet} into '
      + '{pot}. Call or fold?',
    { hand: describeScore(evaluate([...dealt.hole, ...dealt.board])), name: villain.name, style: t(villain.style), bet, pot }),
    options,
    answer,
    explanation: `${opener} ${verdict} ${t(villain.counter)}`,
    xp: 18 + difficulty * 4,
  };
}


/**
 * The skill under everything else: what does that line represent?
 *
 * Every postflop verdict in this app was computed against the villain's real
 * cards, which is the one thing a table never shows you. This asks for the
 * read instead, and grades it against the range built from the bot's own
 * decision rule — so the answer is not an opinion about player types, it is
 * what those hands would actually do.
 */
export function rangeReadDrill(rng, difficulty = 4) {
  const spot = attempt(() => {
    const keys = ['rock', 'tag', 'lag', 'station', 'maniac', 'pro'];
    const villain = PROFILES[keys[randInt(rng, keys.length)]];
    // Every postflop street, not only the river. The turn and the flop are
    // where the pots are still being built, and the read there is worth more
    // than the one made after the last card is already out.
    const [size, street] = [[3, 'flop'], [4, 'turn'], [5, 'river']][randInt(rng, 3)];
    const dealt = dealtSpot(rng, size, size === 5 ? bluffCatcher : null);
    if (!dealt) return null;
    const range = readRange(villain.key, dealt.board, 'bet',
      { toCall: 0, street, heroIsAggressor: false, dead: dealt.hole });
    if (!range) return null;

    const air = range.share.air * 100;
    const band = nearestBand(air, marginFor(dealt.board));
    if (band === null) return null;      // two defensible answers: ask another
    return { villain, dealt, range, air, band, street };
  }, 120);
  if (!spot) return null;

  const { villain, dealt, range, band, street } = spot;
  const pot = (4 + randInt(rng, 8)) * 10;
  const bet = Math.round(pot * [0.5, 0.75, 1][randInt(rng, 3)] / 5) * 5;
  const need = requiredEquity(bet, pot + bet);
  const equity = equityAgainst(range, dealt.hole, dealt.board);

  const { options, answer } = buildChoices(
    rng, `${band}%`, READ_BANDS.filter((b) => b !== band).map((b) => `${b}%`),
    // A ladder of shares is a scale, and picking a place on a scale is what
    // the question asks; shuffled, they have to be read one at a time.
    { sorted: true },
  );

  return {
    module: 'exploit',
    difficulty,
    scenario: {
      ...dealt,
      pot,
      toCall: bet,
      villain: { name: villain.name, style: t(villain.style), tag: villain.tag, tell: t(villain.tell) },
    },
    question: t('{street}. You check and {name} ({style}) bets {bet} into {pot}. Of every hand they would '
      + 'bet here, roughly what share is air — a hand that only wins if you fold?',
    { street: t(STREET_NAMES[street]), name: villain.name, style: t(villain.style), bet, pot }),
    options,
    answer,
    explanation: `${t('Run every hand they could hold through the way they play, and {air} of their betting '
      + 'range is air, {strong} wants a call, and the rest are bluff-catchers like yours. {tell}',
    { air: pct(range.share.air), strong: pct(range.share.strong), tell: t(villain.tell) })} `
      + t('That is what the read is worth: your hand beats {equity} of that range, and the price asks for '
        + '{need}, so this is a {verdict}.',
      { equity: pct(equity), need: pct(need, 1), verdict: equity > need ? t('call') : t('fold') }),
    xp: 20 + difficulty * 4,
  };
}

/** Stack-to-pot ratio: the number that decides whether you can fold later. */
export function sprDrill(rng, difficulty = 4) {
  const dealt = dealtSpot(rng, 3);
  if (!dealt) return null;
  const pot = (2 + randInt(rng, 8)) * 10;
  const stack = pot * (1 + randInt(rng, 12));
  const ratio = spr(stack, pot);
  const rounded = Math.round(ratio);
  const { options, answer } = buildChoices(
    rng, String(rounded), [rounded + 2, Math.max(1, rounded - 2), rounded + 5].map(String),
  );
  const guidance = ratio <= 3
    ? t('With an SPR of 3 or less, top pair is usually committed: plan to get all the chips in.')
    : ratio <= 6
      ? t('A medium SPR means you need a strong hand — overpairs and better — to play a big pot.')
      : t('A deep SPR means one pair is just one pair. Keep the pot small and look for a hand that can stack them.');

  return {
    module: 'spr',
    difficulty,
    scenario: { ...dealt, pot, effectiveStack: stack },
    question: t('The pot is {pot} on the flop and the effective stack is {stack}. What is the stack-to-pot ratio?',
      { pot, stack }),
    options,
    answer,
    entry: { unit: '', value: rounded, tolerance: 0 },
    explanation: `${t('SPR = {stack} ÷ {pot} = {ratio}.', { stack, pot, ratio: ratio.toFixed(1) })} ${guidance}`,
    xp: 14 + difficulty * 3,
  };
}

/* ---- committed or not ---------------------------------------------------- */

/**
 * What you hold on the flop, as the stack-depth lesson sorts it: top pair
 * with a good kicker, an overpair, or better (a set, or two pair with both
 * cards). Null for anything else, and for a paired flop, which muddies it.
 */
export function commitHand(hero, board) {
  const boardRanks = board.map(rankOf);
  if (new Set(boardRanks).size < board.length) return null;
  const [a, b] = hero.map(rankOf);
  const top = Math.max(...boardRanks);
  if (a === b) {
    if (boardRanks.includes(a)) return 'strong';
    return a > top ? 'overpair' : null;
  }
  const hitA = boardRanks.includes(a);
  const hitB = boardRanks.includes(b);
  if (hitA && hitB) return 'strong';
  const hit = hitA ? a : hitB ? b : null;
  const kicker = hitA ? b : a;
  if (hit === top && kicker >= 10 && kicker !== top) return 'top';
  return null;
}

/** The three depths the lesson names, kept clear of the edges between them. */
const COMMIT_DEPTHS = { low: [1.5, 2, 2.5, 3], mid: [4, 4.5, 5], deep: [7, 8, 10, 12] };
const depthOf = (ratio) => (ratio <= 3 ? 'low' : ratio >= 4 && ratio <= 5.5 ? 'mid' : ratio >= 7 ? 'deep' : null);

/** Is this hand happy to play for every chip at this depth? */
export function committed(hand, depth) {
  if (depth === 'low') return true;
  if (depth === 'mid') return hand !== 'top';
  return hand === 'strong';
}

/**
 * Stack depth put to use: the stack-to-pot ratio and your hand, and the one
 * question the ratio is for: are you playing for all the chips? The depth and
 * the hand are chosen first, so every pairing comes up.
 */
export function commitDrill(rng, difficulty = 4) {
  const depths = Object.keys(COMMIT_DEPTHS);
  const depth = depths[randInt(rng, depths.length)];
  const kinds = ['top', 'overpair', 'strong'];
  const kind = kinds[randInt(rng, kinds.length)];
  const dealt = dealtSpot(rng, 3, (hero, board) => commitHand(hero, board) === kind);
  if (!dealt) return null;
  const pot = (2 + randInt(rng, 8)) * 10;
  const choices = COMMIT_DEPTHS[depth];
  const stack = Math.round((pot * choices[randInt(rng, choices.length)]) / 5) * 5;
  const ratio = spr(stack, pot);
  if (depthOf(ratio) !== depth) return null;
  const yes = committed(kind, depth);
  const ALL_IN = t('Play for all the chips: you are committed');
  const SMALL = t('Keep the pot small: this hand is not enough at this depth');
  const { options, answer } = buildChoices(rng, yes ? ALL_IN : SMALL, [ALL_IN, SMALL], {
    sorted: (a, b) => (a === ALL_IN ? -1 : 0) - (b === ALL_IN ? -1 : 0),
  });
  const handName = { top: t('top pair with a good kicker'), overpair: t('an overpair'), strong: t('a set or two pair') }[kind];
  const why = depth === 'low'
    ? t('With an SPR of 3 or less, {hand} is committed: there is barely a pot-sized bet left behind, and folding it later would waste what is already in.', { hand: handName })
    : depth === 'mid'
      ? (yes
        ? t('A medium SPR asks for an overpair or better to play a big pot, and {hand} is that. Build the pot so the chips go in by the river.', { hand: handName })
        : t('A medium SPR asks for an overpair or better to play a big pot. Top pair is a good hand here, but not one to stack off with: bet for value and keep the pot in check.'))
      : (yes
        ? t('A deep SPR means one pair is just one pair, but {hand} is more than that. Build the pot: this is the hand deep stacks are for.', { hand: handName })
        : t('A deep SPR means one pair is just one pair, and {hand} is one pair. Keep the pot small unless you improve: the hands that pay off three big bets beat you.', { hand: handName }));
  return {
    module: 'spr',
    difficulty,
    scenario: { ...dealt, pot, effectiveStack: stack },
    question: t('The pot is {pot} on the flop and the effective stack is {stack}. You hold {hand}. Are you playing for all the chips?',
      { pot, stack, hand: handName }),
    options,
    answer,
    explanation: `${t('SPR = {stack} ÷ {pot} = {ratio}.', { stack, pot, ratio: ratio.toFixed(1) })} ${why}`,
    xp: 14 + difficulty * 3,
  };
}
