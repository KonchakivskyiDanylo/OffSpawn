import { RECORD_VERSION, ref, type RoundRecord, type Stored } from '@/analytics/types';

/** A stored Career Earnings run of one pair, called right or not. */
export const recordedRound = (shown: { id: string; name: string }, hidden: { id: string; name: string }, correct: boolean): Stored<RoundRecord> => ({
  id: 1,
  at: '2026-12-20T12:00:00.000Z',
  body: {
    v: RECORD_VERSION,
    game: 'higher-lower',
    app: 'check',
    data: 'check',
    setup: { category: 'earnings', level: 'easy' },
    outcome: 'lost',
    r: { score: correct ? 1 : 0, pairs: [{ shown: ref(shown), hidden: ref(hidden), answer: 'higher', correct, category: 'earnings' }] },
  },
});
