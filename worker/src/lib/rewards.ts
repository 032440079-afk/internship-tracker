import { BETA } from '../config.js';

/** n'inci başarılı davette davet edene verilecek kredi. Her davette ilan kredisi, her 3.'de ek ön yazı. */
export function referralReward(successfulCount: number): { jobs: number; coverLetters: number } {
  return {
    jobs: BETA.referralReward.jobs,
    coverLetters: successfulCount > 0 && successfulCount % BETA.coverLetterEvery === 0 ? 1 : 0,
  };
}
