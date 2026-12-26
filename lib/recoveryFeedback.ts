export type RecoveryBand = "solid-green" | "light-green" | "amber" | "red" | "neutral";
export interface RecoveryFeedback { band: RecoveryBand; emoji: string; label: string; }

const BANDS: Record<RecoveryBand, RecoveryFeedback> = {
  "solid-green": {band:"solid-green",emoji:"😄",label:"On / near optimal"},
  "light-green": {band:"light-green",emoji:"🙂",label:"Close — try a small tweak"},
  amber: {band:"amber",emoji:"🤔",label:"Room to improve — try again"},
  red: {band:"red",emoji:"😬",label:"Major value left — try a new cut plan"},
  neutral: {band:"neutral",emoji:"",label:"No positive optimal value for comparison"}
};

export function recoveryPercent(userValue: number, optimalValue: number): number | null {
  if (!Number.isFinite(userValue) || !Number.isFinite(optimalValue) || optimalValue <= 0) return null;
  const value = userValue / optimalValue * 100;
  return Number.isFinite(value) ? value : null;
}

function feedbackForPercent(recovery: number | null): RecoveryFeedback {
  return recovery === null || !Number.isFinite(recovery) ? BANDS.neutral
    : recovery >= 95 ? BANDS["solid-green"]
    : recovery >= 85 ? BANDS["light-green"]
    : recovery >= 70 ? BANDS.amber : BANDS.red;
}

/** Use the unrounded ratio, including an above-optimal result. Returns no numeric spoiler. */
export function recoveryFeedback(userValue: number, optimalValue: number): RecoveryFeedback {
  return feedbackForPercent(recoveryPercent(userValue,optimalValue));
}

/** Keep the familiar tenth-percent display, but avoid rounding across a band boundary. */
export function formatRecoveryPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const band=feedbackForPercent(value).band;
  for (let precision=1;precision<=8;precision++) {
    const shown=value.toFixed(precision);
    if (feedbackForPercent(Number(shown)).band===band) return shown+"%";
  }
  return String(value)+"%";
}

export interface ScoreVisibility { userValue: number; optimalValue: number; compared: boolean; }
interface ComparedTotals { count: number; userValue: number; optimalValue: number; recovery: number | null; }
function comparedTotals(scores: ScoreVisibility[]): ComparedTotals {
  const compared=scores.filter(s=>s.compared);
  const userValue=compared.reduce((sum,s)=>sum+s.userValue,0);
  const optimalValue=compared.reduce((sum,s)=>sum+s.optimalValue,0);
  return {count:compared.length,userValue,optimalValue,recovery:recoveryPercent(userValue,optimalValue)};
}

/** Safe render projection: pending rows don't contribute optimal OR user dollars
 * to exact totals, and their exact recovery is never returned. Previous revealed
 * comparisons remain available, clearly identified as compared only. */
export function visibleBuckingScoreboard(scores: ScoreVisibility[]) {
  const latest=scores.at(-1);
  return {
    scoredCount:scores.length,
    overall:comparedTotals(scores),
    recent:comparedTotals(scores.slice(-10)),
    recentCount:Math.min(scores.length,10),
    latest:latest ? {
      compared:latest.compared,
      band:recoveryFeedback(latest.userValue,latest.optimalValue),
      recovery:latest.compared ? recoveryPercent(latest.userValue,latest.optimalValue) : null
    } : null
  };
}
