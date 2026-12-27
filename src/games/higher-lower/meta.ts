/** Higher or Lower's constants the site-wide registry reads too: no game code, so nothing heavy comes along. */

/**
 * The season "Earnings in a year" asks about. One constant, so next season it
 * moves to 2027 in one line (with a new `YEAR_EARNINGS_UNTIL`).
 */
export const EARNINGS_YEAR = 2026;

/**
 * The last day "Earnings in 2026" is offered, in the setup and in Mixed
 * ("YYYY-MM-DD", inclusive). Seasonal: the owner, 19 Dec 2026, wants it "for
 * a month, until like 10th January, maybe a little later" — while the year
 * just played is the one everyone is talking about. After it the category
 * leaves the setup and Mixed, and a challenge link to it opens the setup.
 */
export const YEAR_EARNINGS_UNTIL = '2027-01-17';
