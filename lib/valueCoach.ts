import { formatRecoveryPercent } from "./recoveryFeedback";
import { calculateClearFaceCount, calculateSweepScaleDeductionPercent, isProductEligible } from "./calculations";
import { PRODUCT_LABELS, type CutSolution, type GradeStandards, type ProductClass, type SegmentScore } from "./types";

type Labels = Record<ProductClass, string>;
export type CoachCause = "defect" | "sweep" | "diameter" | "length" | "unused" | "price_mix" | "mix";
export interface CoachPoint {
  cause: CoachCause;
  heading: string;
  message: string;
  comparison?: { userValue: number; optimalValue: number; userCount: number; optimalCount: number };
}
export interface ValueCoach {
  kind: "optimal" | "near" | "gap" | "better" | "zero" | "unavailable";
  gap: number;
  recovery: number | null;
  summary: string;
  points: CoachPoint[];
}

const EPSILON = 0.00001;
const money = (n: number) => "$" + n.toFixed(2);
const ft = (n: number) => Number(n.toFixed(2)).toString() + " ft";
const inches = (n: number) => n.toFixed(1) + '"';
/** Choose sufficient precision to distinguish unequal SEDs from the cutoff. */
export function comparisonDiameters(...values: number[]): string[] {
  for (let precision = 1; precision <= 8; precision++) {
    const displayed = values.map(v => v.toFixed(precision));
    if (!values.some((v,i) => values.some((other,j) => v !== other && displayed[i] === displayed[j]))) {
      return displayed.map(v=>v+'"');
    }
  }
  return values.map(v=>String(v)+'"');
}
const span = (s: SegmentScore) => `${Number(s.startFt.toFixed(2))}–${ft(s.endFt)}`;
const width = (s: SegmentScore) => Math.max(0, s.endFt - s.startFt);
const overlap = (a: SegmentScore, b: SegmentScore) => Math.max(0, Math.min(a.endFt,b.endFt) - Math.max(a.startFt,b.startFt));
const plural = (n: number) => n === 1 ? "log" : "logs";

interface OverlapGroup { user: SegmentScore[]; optimal: SegmentScore[]; userValue: number; optimalValue: number; gap: number; }
interface Candidate {
  optimal: SegmentScore;
  user: SegmentScore[];
  // Uniform length allocation is ONLY a ranking heuristic, not a board-foot,
  // price, or causal attribution model. Never display it as a dollar leak.
  rank: number;
  uncredited: number;
  group: OverlapGroup;
}

/** Physical interval union, so overlapping paid intervals never double count footage. */
function paidCoverage(optimal: SegmentScore, user: SegmentScore[]): number {
  const intervals = user.filter(s => s.value > 0 && overlap(s, optimal) > EPSILON)
    .map(s => [Math.max(s.startFt, optimal.startFt), Math.min(s.endFt, optimal.endFt)])
    .sort((a,b) => a[0]-b[0]);
  let covered = 0, end = optimal.startFt;
  for (const [start, stop] of intervals) {
    covered += Math.max(0, stop-Math.max(start,end));
    end = Math.max(end, stop);
  }
  return covered;
}

/** Connected components of complete scored intervals. A long log crossing two
 * shorter ones belongs with BOTH; transitively include all overlapping logs.
 * Group totals are exact full-log sums, not prorated footage values. */
export function overlapGroups(user: SegmentScore[], optimal: SegmentScore[]): OverlapGroup[] {
  const visitedOptimal = new Set<number>(), visitedUser = new Set<number>();
  const groups: OverlapGroup[] = [];
  for (let start=0; start<optimal.length; start++) {
    if (visitedOptimal.has(start)) continue;
    const oi=[start], ui:number[]=[];
    visitedOptimal.add(start);
    let oCursor=0,uCursor=0;
    while(oCursor<oi.length || uCursor<ui.length) {
      while(oCursor<oi.length) {
        const o=optimal[oi[oCursor++]];
        user.forEach((u,i) => { if (!visitedUser.has(i) && overlap(o,u)>EPSILON) {visitedUser.add(i);ui.push(i);} });
      }
      while(uCursor<ui.length) {
        const u=user[ui[uCursor++]];
        optimal.forEach((o,i) => { if (!visitedOptimal.has(i) && overlap(o,u)>EPSILON) {visitedOptimal.add(i);oi.push(i);} });
      }
    }
    const us=ui.map(i=>user[i]).sort((a,b)=>a.startFt-b.startFt), os=oi.map(i=>optimal[i]).sort((a,b)=>a.startFt-b.startFt);
    const userValue=Math.round(us.reduce((sum,u)=>sum+u.value,0)*100)/100;
    const optimalValue=Math.round(os.reduce((sum,o)=>sum+o.value,0)*100)/100;
    groups.push({user:us,optimal:os,userValue,optimalValue,gap:Math.round((optimalValue-userValue)*100)/100});
  }
  // A user-only component cannot yield a positive optimizer advantage, so is not
  // a coaching target. It remains included in the whole-stem comparison.
  return groups;
}

function describe(optimal: SegmentScore, user: SegmentScore, labels: Labels, includeValues: boolean) {
  return {
    before: `your ${ft(user.nominalLengthFt)} ${labels[user.product]} (${span(user)}${includeValues ? "; "+money(user.value) : ""})`,
    after: `the optimizer’s ${ft(optimal.nominalLengthFt)} ${labels[optimal.product]} (${span(optimal)}${includeValues ? "; "+money(optimal.value) : ""})`
  };
}

function groupPoint(candidate: Candidate, standards: GradeStandards, labels: Labels): CoachPoint {
  const point = pointFor(candidate, standards, labels);
  const group = candidate.group;
  const comparison = {userValue:group.userValue,optimalValue:group.optimalValue,userCount:group.user.length,optimalCount:group.optimal.length};
  if (group.user.length > 1 || group.optimal.length > 1) {
    const seq=[...group.user,...group.optimal], start=Math.min(...seq.map(s=>s.startFt)), end=Math.max(...seq.map(s=>s.endFt));
    const u = `your ${group.user.length} ${plural(group.user.length)} total ${money(group.userValue)}`;
    const o = `the optimizer’s ${group.optimal.length} ${plural(group.optimal.length)} total ${money(group.optimalValue)}`;
    point.message = `Across the overlapping log zone ${Number(start.toFixed(2))}–${ft(end)}, ${u}; ${o}. ${point.message}`;
  }
  return {...point,comparison};
}

function pointFor(candidate: Candidate, standards: GradeStandards, labels: Labels): CoachPoint {
  const o = candidate.optimal;
  const targets = candidate.user.filter(u => u.value > 0)
    .sort((a,b) => overlap(o,b)-overlap(o,a) || a.startFt-b.startFt);
  const u = targets[0];
  const unused = (): CoachPoint => ({
    cause: "unused", heading: "Recover paying footage",
    message: `At ${span(o)}, ${ft(candidate.uncredited)} of the optimizer’s ${ft(o.nominalLengthFt)} ${labels[o.product]} did not overlap a paying log in your pattern; the optimizer’s entire log is worth ${money(o.value)}.`
  });
  if (!u || candidate.uncredited >= width(o) - EPSILON) return unused();
  const { before, after } = describe(o,u,labels,candidate.group.user.length === 1 && candidate.group.optimal.length === 1);
  const rule = standards[o.product];
  const gradeChange = o.product !== u.product && o.pricePerMbf > u.pricePerMbf;
  // Eligibility reasons are from the active engine and active standards; do
  // not infer the cause merely from the presence of a defect or different grade.
  const rejection = gradeChange ? isProductEligible(u,o.product,standards) : null;
  const reason = rejection && !rejection.eligible ? rejection.reason : "";
  const onlyInUser = u.defects.filter(d => !o.defects.some(x => x.id === d.id));
  const namedDefects = onlyInUser.filter(d => {
    if (o.product.endsWith("_veneer")) return d.impactClass === "veneer_and_sawlog" ||
      d.productImpacts[o.product]?.eligible === false ||
      (d.impactClass === "veneer_only" && d.productImpacts[o.product]?.eligible !== true);
    return d.impactClass === "sawlog_grade" || d.impactClass === "veneer_and_sawlog";
  });
  const defects = [...new Set(namedDefects.map(d=>d.type.replaceAll("_"," ")))].slice(0,2).join(" and ");
  if (gradeChange && defects && (/clear face|clear cutting|excludes/i.test(reason))) {
    const uFaces = calculateClearFaceCount(u, rule), oFaces = calculateClearFaceCount(o, rule);
    if (/excludes/i.test(reason)) {
      const excluded = namedDefects.find(d => reason.toLowerCase().startsWith(d.type.replaceAll("_"," ").toLowerCase()));
      if (excluded) return { cause:"defect", heading:"Keep veneer-blocking defects outside the log",
        message:`Compare ${before} with ${after}: the engine rejects your log for ${labels[o.product]} because of ${excluded.type.replaceAll("_"," ")}, which is outside the optimizer’s log.` };
    } else if (/clear cutting/i.test(reason)) {
      return { cause:"defect", heading:"Protect clear cuttings",
        message:`Compare ${before} with ${after}: your log includes ${defects} outside the optimizer’s log and fails the active clear-cutting requirement.` };
    } else if ((uFaces < oFaces && uFaces < rule.minClearFaces) || (/no clear faces/i.test(reason) && uFaces === 0 && oFaces > 0)) {
      return { cause:"defect", heading:"Protect clear faces",
        message:`Compare ${before} with ${after}: your log includes ${defects} outside the optimizer’s log, leaving ${uFaces}/4 versus ${oFaces}/4 clear faces under the ${labels[o.product]} standard.` };
    }
  }
  const userSweep = calculateSweepScaleDeductionPercent(u.sweepIn), optimalSweep = calculateSweepScaleDeductionPercent(o.sweepIn);
  if (u.sweepIn > o.sweepIn + EPSILON && (userSweep > optimalSweep || /sweep/i.test(reason))) {
    const sweepLimit = o.product.endsWith("_veneer") ? 1 : rule.maxSweepIn;
    const detail = /sweep/i.test(reason) && gradeChange && sweepLimit !== null
      ? `; your sweep exceeds the ${inches(sweepLimit)} ${labels[o.product]} limit`
      : "";
    return { cause:"sweep", heading:"Avoid longer logs across sweep",
      message:`Compare ${before} with ${after}: sweep falls from ${inches(u.sweepIn)} to ${inches(o.sweepIn)} (sweep deduction ${userSweep}% to ${optimalSweep}%)${detail}.` };
  }
  if (gradeChange && /Small end diameter is below/i.test(reason) && u.smallEndDiameterIn < rule.minSmallEndDiameterIn && o.smallEndDiameterIn >= rule.minSmallEndDiameterIn) {
    const [userDiameter, threshold, optimalDiameter] = comparisonDiameters(u.smallEndDiameterIn,rule.minSmallEndDiameterIn,o.smallEndDiameterIn);
    return { cause:"diameter", heading:"Protect small-end diameter",
      message:`Compare ${before} with ${after}: your ${userDiameter} small end is below the ${threshold} ${labels[o.product]} minimum; the optimizer’s is ${optimalDiameter}.` };
  }
  if (gradeChange && /not an allowed nominal length/i.test(reason) && !rule.allowedNominalLengthsFt.includes(u.nominalLengthFt) && rule.allowedNominalLengthsFt.includes(o.nominalLengthFt)) {
    return { cause:"length", heading:"Meet the grade’s length requirement",
      message:`Compare ${before} with ${after}: your ${ft(u.nominalLengthFt)} length is not allowed for ${labels[o.product]}, while the optimizer’s ${ft(o.nominalLengthFt)} is.` };
  }
  // Footage without a paying log is physically measured, not a prorated dollar value.
  if (candidate.uncredited >= Math.min(1,width(o)*0.2) && candidate.uncredited > EPSILON) return unused();
  if (gradeChange || o.pricePerMbf > u.pricePerMbf) {
    return { cause:"price_mix", heading:"Compare the product prices",
      message:`Compare ${before} at ${money(u.pricePerMbf)}/MBF (${u.volumeMbf.toFixed(3)} MBF) with ${after} at ${money(o.pricePerMbf)}/MBF (${o.volumeMbf.toFixed(3)} MBF) under your active market.` };
  }
  if (candidate.user.length > 1) {
    return { cause:"mix", heading:"Compare the overlapping log mix",
      message:`The optimizer’s ${ft(o.nominalLengthFt)} ${labels[o.product]} at ${span(o)} overlaps ${candidate.user.length} of your logs. Compare the full log lengths, grades and net scale in the tables.` };
  }
  return { cause:"mix", heading:"Compare length and net scale",
    message:`Compare ${before} (${u.volumeMbf.toFixed(3)} MBF; ${u.scaleDeductionPercent}% total deduction) with ${after} (${o.volumeMbf.toFixed(3)} MBF; ${o.scaleDeductionPercent}% total deduction).` };
}

export function buildValueCoach(user: CutSolution, optimized: CutSolution | undefined, standards: GradeStandards, labels: Labels = PRODUCT_LABELS): ValueCoach {
  if (!optimized || user.logRule !== optimized.logRule) return { kind:"unavailable", gap:0, recovery:null, summary:"No comparable optimal result is available under the active settings.", points:[] };
  const gap = Math.round((optimized.totalValue-user.totalValue)*100)/100;
  const recovery = optimized.totalValue > 0 ? 100 * user.totalValue/optimized.totalValue : null;
  if (gap < -0.01) return { kind:"better", gap, recovery, summary:`Your pattern is worth ${money(-gap)} more than the optimizer’s comparison; it found ${money(optimized.totalValue)} under the current settings.`, points:[] };
  if (optimized.totalValue <= 0) return { kind:"zero", gap, recovery:null, summary:"Neither pattern recovered paying value under the active settings; check the market prices and specifications.", points:[] };
  if (Math.abs(gap) <= 0.01) return { kind:"optimal", gap, recovery, summary:`Optimal bucking — your ${money(user.totalValue)} matches the available comparison value (${money(optimized.totalValue)}) within one cent.`, points:[] };
  const kind = (recovery !== null && recovery >= 97) || gap < 5 ? "near" : "gap";
  const groups = overlapGroups(user.segments,optimized.segments)
    .filter(g=>g.gap > 0.01)
    .sort((a,b)=>b.gap-a.gap || a.optimal[0].startFt-b.optimal[0].startFt);
  function candidateFor(group: OverlapGroup): Candidate | undefined {
    const candidates = group.optimal.filter(o=>o.value > 0 && width(o)>EPSILON).map(o=>{
      const matching=group.user.filter(u=>overlap(o,u)>EPSILON);
      const rank=o.value-matching.reduce((sum,u)=>sum+u.value*overlap(o,u)/Math.max(width(u),EPSILON),0);
      return {optimal:o,user:matching,rank,uncredited:Math.max(0,width(o)-paidCoverage(o,matching)),group};
    }).sort((a,b)=>b.rank-a.rank || a.optimal.startFt-b.optimal.startFt);
    return candidates[0];
  }
  const first = groups[0] ? candidateFor(groups[0]) : undefined;
  const points: CoachPoint[] = first ? [groupPoint(first,standards,labels)] : [];
  if (kind === "gap" && first) {
    const secondGroup=groups.slice(1).find(g=>g.gap>=Math.max(15,gap*0.25));
    const second=secondGroup ? candidateFor(secondGroup) : undefined;
    if(second) points.push(groupPoint(second,standards,labels));
  }
  return {
    kind, gap, recovery,
    summary:`${kind === "near" ? "Strong bucking — only " : ""}${money(gap)} of stem value remained in the optimizer’s comparison${recovery === null ? "" : ` (${formatRecoveryPercent(recovery)} recovery)`}.`,
    points
  };
}
