/**
 * "Top Answers": a team survey game run from the big screen.
 *
 * Each team has its own question per round. A team's members each give one answer (full points),
 * then the same question passes to the next team, whose members each give one answer for half
 * points. The last team's question passes to the first team. The board shows the top
 * (2 × team size) answers; higher-ranked answers score more.
 */

export type FeudQuestion = { text: string; answers: string[] };
export type Team = { name: string; score: number };

export type Feud = {
  /** Pairs the host's phone remote with this board. */
  code: string;
  teams: Team[];
  members: number;
  questions: FeudQuestion[];
  round: number;
  /** 0..2×teams−1 within a round: even = a team's own question, odd = that question passed on. */
  turn: number;
  /** Per board answer: index of the team that found it, or null while hidden. */
  found: (number | null)[];
  /** Answers given this turn (right or wrong). */
  guesses: number;
  /** Wrong answers this turn. */
  misses: number;
  /** play: answering · turnDone: ready to pass on · questionDone: question finished · end: game over */
  phase: 'play' | 'turnDone' | 'questionDone' | 'end';
  /** All answers shown after the question is finished. */
  showAll: boolean;
};

export const FEUD_GAME_KEY = 'feud-game';
export const FEUD_SETUP_KEY = 'feud-setup';

/** Board size for a team size: 4 people → top 8, 5 people → top 10. */
export const boardSize = (members: number) => members * 2;

/** Points for the answer at `rank` (0 = top): top of 8 is 80, then 70 … 10; halved when passed. */
export const points = (rank: number, size: number, passed: boolean) => {
  const full = (size - rank) * 10;
  return passed ? Math.round(full / 2) : full;
};

export const totalRounds = (g: Pick<Feud, 'questions' | 'teams'>) => Math.floor(g.questions.length / g.teams.length);

/** Who is answering what right now. */
export function current(g: Feud) {
  const n = g.teams.length;
  const owner = Math.floor(g.turn / 2);
  const passed = g.turn % 2 === 1;
  const team = passed ? (owner + 1) % n : owner;
  const q = g.questions[g.round * n + owner];
  const board = q.answers.slice(0, boardSize(g.members));
  return { owner, passed, team, q, board, nextTeam: (owner + 1) % n };
}

export function newFeud(teams: string[], members: number, questions: FeudQuestion[]): Feud {
  const g: Feud = {
    code: String(Math.floor(1000 + Math.random() * 9000)),
    teams: teams.map((name) => ({ name, score: 0 })),
    members,
    questions,
    round: 0,
    turn: 0,
    found: [],
    guesses: 0,
    misses: 0,
    phase: 'play',
    showAll: false,
  };
  return { ...g, found: current(g).board.map(() => null) };
}

/** After an answer: is this turn over? */
function settle(g: Feud): Feud {
  const { passed, board } = current(g);
  const allFound = board.every((_, i) => g.found[i] !== null);
  if (g.guesses < g.members && !allFound) return g;
  // Nothing left to pass on, or the passed turn is over: the question is finished.
  return { ...g, phase: passed || allFound ? 'questionDone' : 'turnDone' };
}

/** The host marks answer `rank` as said by the team on turn. */
export function hit(g: Feud, rank: number): Feud {
  const { passed, team, board } = current(g);
  if (g.phase !== 'play' || rank < 0 || rank >= board.length || g.found[rank] !== null) return g;
  const found = [...g.found];
  found[rank] = team;
  const teams = g.teams.map((t, i) => (i === team ? { ...t, score: t.score + points(rank, board.length, passed) } : t));
  return settle({ ...g, found, teams, guesses: g.guesses + 1 });
}

/** The host marks the answer as not on the board. */
export function miss(g: Feud): Feud {
  if (g.phase !== 'play') return g;
  return settle({ ...g, guesses: g.guesses + 1, misses: g.misses + 1 });
}

/** Pass the question on, or move to the next question / final scores. */
export function next(g: Feud): Feud {
  if (g.phase === 'turnDone') return { ...g, turn: g.turn + 1, guesses: 0, misses: 0, phase: 'play' };
  if (g.phase !== 'questionDone') return g;
  // A finished question always ends on an odd turn, except when the owner found every answer.
  let turn = g.turn % 2 === 0 ? g.turn + 2 : g.turn + 1;
  let round = g.round;
  if (turn >= g.teams.length * 2) {
    turn = 0;
    round++;
  }
  if (round >= totalRounds(g)) return { ...g, phase: 'end' };
  const moved: Feud = { ...g, turn, round, guesses: 0, misses: 0, phase: 'play', showAll: false };
  return { ...moved, found: current(moved).board.map(() => null) };
}

/** Same teams and questions, scores back to zero. */
export const replayFeud = (g: Feud): Feud => ({
  ...newFeud(
    g.teams.map((t) => t.name),
    g.members,
    g.questions,
  ),
  code: g.code,
});

/** What the host can do, from the board or the phone remote. */
export type Move = { type: 'hit'; rank: number } | { type: 'miss' } | { type: 'next' } | { type: 'showAll' } | { type: 'undo' };

export function apply(g: Feud, m: Move): Feud {
  switch (m?.type) {
    case 'hit':
      return hit(g, Number(m.rank));
    case 'miss':
      return miss(g);
    case 'next':
      return next(g);
    case 'showAll':
      return g.phase === 'questionDone' ? { ...g, showAll: true } : g;
    default:
      return g;
  }
}

export const remoteRoom = (code: string) => `feud-${code}`;

/**
 * Text format: question line, then its answers one per line, most popular first
 * (optional "1." / "-" before each). Questions are separated by a blank line.
 */
export function parseFeud(src: string): { qs: FeudQuestion[]; err: string | null } {
  const blocks = src
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const qs: FeudQuestion[] = [];
  for (const [i, b] of blocks.entries()) {
    const [text, ...rest] = b.split('\n').map((l) => l.trim());
    const answers = rest.map((l) => l.replace(/^(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean);
    if (answers.length < 3) return { qs: [], err: `Question ${i + 1}: needs at least 3 answers.` };
    qs.push({ text: text.slice(0, 200), answers: answers.map((a) => a.slice(0, 60)) });
  }
  return { qs, err: qs.length ? null : 'Add at least one question.' };
}

const IRREGULAR: Record<string, string> = {
  elves: 'elf',
  shelves: 'shelf',
  wolves: 'wolf',
  leaves: 'leaf',
  knives: 'knife',
  mice: 'mouse',
  geese: 'goose',
  children: 'child',
  kids: 'kid',
  men: 'man',
  women: 'woman',
  teeth: 'tooth',
  feet: 'foot',
  potatoes: 'potato',
  tomatoes: 'tomato',
};

/** Lowercase, no punctuation or leading article, singular-ish: "The Ornaments!" → "ornament". */
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(a|an|the|some|his|her|their)\b/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .map((w) => IRREGULAR[w] ?? w)
    // Same rules on both sides, so plurals and spellings line up: cookies/cookie → cooky, rudolph/rudolf.
    .map((w) => (w.length > 3 ? w.replace(/([^s])s$/, '$1').replace(/ie$/, 'y') : w).replace(/ph/g, 'f'))
    .join(' ');
}

/** Edit distance where swapping two neighbouring letters counts as one typo ("tinsle" → "tinsel"). */
function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

const close = (typed: string, answer: string) => {
  if (!typed || !answer) return false;
  if (typed === answer) return true;
  // "christmas lights" ↔ "lights": one contains the other as whole words.
  if (typed.length >= 3 && answer.length >= 3 && (` ${typed} `.includes(` ${answer} `) || ` ${answer} `.includes(` ${typed} `)))
    return true;
  if (typo(typed, answer)) return true;
  // Every word of one is (nearly) a word of the other: "potato" ↔ "mashed potatoes".
  const a = typed.split(' ');
  const b = answer.split(' ');
  const within = (xs: string[], ys: string[]) =>
    xs.join('').length >= 3 && xs.every((x) => ys.some((y) => x === y || typo(x, y)));
  return within(a, b) || within(b, a);
};

/** Small typos: 1 letter off for short words, 2 for longer ones. */
function typo(x: string, y: string) {
  const n = Math.min(x.length, y.length);
  return distance(x, y) <= (n >= 8 ? 2 : n >= 4 ? 1 : 0);
}

/**
 * Match what the host typed against the board. Returns the answer's rank, whether it was already
 * found, or null when it isn't on the board.
 */
export function matchAnswer(board: string[], found: (number | null)[], typed: string) {
  const t = norm(typed);
  if (!t) return null;
  const ranks = board.map((a, rank) => ({ rank, a: norm(a) })).filter((x) => close(t, x.a));
  if (!ranks.length) return null;
  // Prefer an exact match, then an answer still hidden.
  const best = ranks.find((x) => x.a === t) ?? ranks.find((x) => found[x.rank] === null) ?? ranks[0];
  return { rank: best.rank, already: found[best.rank] !== null };
}
