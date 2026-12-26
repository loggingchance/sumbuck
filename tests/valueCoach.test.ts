import { describe, it, expect } from "vitest";
import { buildValueCoach } from "../lib/valueCoach";
import { recoveryFeedback, recoveryPercent } from "../lib/recoveryFeedback";
import { scoreSegment } from "../lib/calculations";
import { scoreAttempt } from "../lib/feedback";
import { DEFAULT_GRADE_STANDARDS } from "../lib/specifications";
import { NORTHERN_HARDWOODS_MARKET } from "../lib/markets";
import { PRACTICE_LOGS } from "../data/practiceLogs";
import { INSTRUCTION_LOGS } from "../data/instructionLogs";
import { PRODUCT_LABELS, SPECIES, type CutSolution, type Defect, type GradeStandards, type LogRule, type LogSegment, type PriceTable, type SegmentScore } from "../lib/types";

const rule = "international_1_4" as const;
const standards: GradeStandards = structuredClone(DEFAULT_GRADE_STANDARDS);
const prices: PriceTable = {
  slicer_veneer:0, rotary_veneer:0, prime_sawlog:2000, select_sawlog:350,
  number_1_sawlog:225, number_2_sawlog:175, number_3_sawlog:100, pallet_log:50
};
const labels = {...PRODUCT_LABELS, prime_sawlog:"Premium local grade", select_sawlog:"Standard local grade"};
const knot: Defect = {
  id:"knot-outside", type:"open_knot", startFt:14, endFt:15, faces:["face_1"], severity:"major", visibility:"visible",
  impactClass:"sawlog_grade", productImpacts:{}, notes:"Open knot"
};
function raw(id:string, start:number, length:number, patch:Partial<LogSegment> = {}): LogSegment {
  return {id,startFt:start,endFt:start+length+0.5,stemLengthFt:60,nominalLengthFt:length,
    trimFt:0.5,smallEndDiameterIn:16,heartwoodDiameterIn:4,heartwoodPercent:25,sweepIn:0.8,species:"hard maple",defects:[],...patch};
}
function graded(id:string,start:number,len:number,patch:Partial<LogSegment>={},spec=standards) {
  return scoreSegment(raw(id,start,len,patch),prices,rule,spec);
}
function sol(segments:SegmentScore[], logRule:LogRule=rule): CutSolution {
  return {segments, cutPositionsFt:segments.map(s=>s.endFt), logRule, totalValue:Math.round(segments.reduce((n,s)=>n+s.value,0)*100)/100};
}
function diagnostic(u:SegmentScore[],o:SegmentScore[],spec=standards) {return buildValueCoach(sol(u),sol(o),spec,labels);}
const exactValues = (u:SegmentScore,o:SegmentScore,message:string) => {
  expect(message).toContain("$"+u.value.toFixed(2)); expect(message).toContain("$"+o.value.toFixed(2));
  expect(message).toContain(labels[u.product]); expect(message).toContain(labels[o.product]);
  expect(message).not.toMatch(/prime_sawlog|select_sawlog|slicer_veneer/);
};

describe("deterministic overlap value coach", () => {
  it("identifies a real removed sawlog defect and compares actual clear faces under the same specification", () => {
    const u=graded("u",0,16,{defects:[knot]}),o=graded("o",0,12);
    const result=diagnostic([u],[o]);
    expect(result.points[0].cause).toBe("defect");
    expect(result.points[0].message).toContain("open knot");
    expect(result.points[0].message).toContain("3/4 versus 4/4");
    exactValues(u,o,result.points[0].message);
  });
  it("names the actual veneer blocker excluded by an alternative cut", () => {
    const highVeneerPrices={...prices,slicer_veneer:5000,rotary_veneer:100};
    const defect={...knot,id:"veneer-mark",type:"minor_stain",startFt:9.0,endFt:9.8,impactClass:"veneer_only" as const,productImpacts:{slicer_veneer:{eligible:false,reason:"stain excludes slicer veneer"}}};
    const u=scoreSegment(raw("u",0,10,{defects:[defect]}),highVeneerPrices,rule,standards);
    const o=scoreSegment(raw("o",0,8),highVeneerPrices,rule,standards);
    const result=diagnostic([u],[o]);
    expect(result.points[0].cause).toBe("defect");
    expect(result.points[0].message).toContain("minor stain");
    expect(result.points[0].heading).toBe("Keep veneer-blocking defects outside the log");
  });
  it("recognizes a configured clear-cutting failure with actual excluded defects", () => {
    const spec=structuredClone(standards);
    spec.prime_sawlog.sawlogGradingBasis="clear_cuttings";
    const d={...knot,faces:["face_1","face_2","face_3"] as Defect["faces"],startFt:12.6,endFt:15.9};
    const u=graded("u",0,16,{defects:[d]},spec), o=graded("o",0,12,{},spec);
    expect(diagnostic([u],[o],spec).points[0].heading).toBe("Protect clear cuttings");
  });
  it("classifies actual sweep and its sweep-only deduction, not hollow or total deduction", () => {
    const u=graded("u",0,16,{sweepIn:3.1}),o=graded("o",0,12,{sweepIn:1.0});
    const result=diagnostic([u],[o]);
    expect(result.points[0].cause).toBe("sweep");
    expect(result.points[0].message).toContain('3.1" to 1.0"');
    expect(result.points[0].message).toContain("15% to 0%");
    exactValues(u,o,result.points[0].message);
  });
  it("uses the configured minimum diameter and actual measured SED", () => {
    const u=graded("u",0,16,{smallEndDiameterIn:13.8}),o=graded("o",0,12,{smallEndDiameterIn:14.2});
    const result=diagnostic([u],[o]);
    expect(result.points[0].cause).toBe("diameter");
    expect(result.points[0].message).toContain('13.8" small end is below the 14.0"');
    expect(result.points[0].message).toContain('14.2"');
    exactValues(u,o,result.points[0].message);
  });
  it("uses actual allowed length list in an altered market", () => {
    const spec=structuredClone(standards);spec.prime_sawlog.allowedNominalLengthsFt=[12];
    const u=graded("u",0,16,{},spec),o=graded("o",0,12,{},spec);
    const result=diagnostic([u],[o],spec);
    expect(result.points[0].cause).toBe("length");
    expect(result.points[0].message).toContain("16 ft length is not allowed");
    exactValues(u,o,result.points[0].message);
  });
  it("reports uncovered physical footage and full optimal log value without attributing additive dollar losses", () => {
    const o=graded("o",20,12);
    const result=diagnostic([], [o]);
    expect(result.points[0].cause).toBe("unused");
    expect(result.points[0].message).toContain("12.5 ft");
    expect(result.points[0].message).toContain("entire log is worth $"+o.value.toFixed(2));
    expect(result.gap).toBe(o.value);
    // Part of an optimal log can overlap a paying user log; union excludes unpayable footage.
    const u=graded("u",16,8,{smallEndDiameterIn:12});
    expect(diagnostic([u],[o]).points[0].message).toContain("8 ft");
  });
  it("shows the actual price and net MBF tradeoff without claiming a different price guarantees an improvement", () => {
    const u=graded("u",0,16,{heartwoodPercent:55}),o=graded("o",0,12);
    const result=diagnostic([u],[o]);
    expect(result.points[0].cause).toBe("price_mix");
    expect(result.points[0].message).toContain("$"+u.pricePerMbf.toFixed(2)+"/MBF");
    expect(result.points[0].message).toContain("$"+o.pricePerMbf.toFixed(2)+"/MBF");
    expect(result.points[0].message).toContain(u.volumeMbf.toFixed(3)+" MBF");
    expect(result.points[0].message).toContain(o.volumeMbf.toFixed(3)+" MBF");
    exactValues(u,o,result.points[0].message);
  });
  it("does not infer defect causation from a visible mark when a diameter cutoff controls eligibility", () => {
    const u=graded("u",0,16,{defects:[knot],smallEndDiameterIn:13.8}),o=graded("o",0,12);
    expect(diagnostic([u],[o]).points[0].cause).toBe("diameter");
  });
  it("congratulates optimum, near optimum, exceeds-comparison, and avoids 100% on zero prices", () => {
    const o=graded("o",0,12);
    expect(diagnostic([o],[o]).kind).toBe("optimal");
    expect(diagnostic([{...o,value:o.value-0.01}],[o]).kind).toBe("optimal");
    expect(diagnostic([{...o,value:o.value-1}],[o]).kind).toBe("near");
    expect(diagnostic([{...o,value:o.value+1}],[o]).kind).toBe("better");
    expect(diagnostic([],[]).kind).toBe("zero");
    expect(buildValueCoach(sol([o]),undefined,standards).kind).toBe("unavailable");
    expect(buildValueCoach(sol([o],"doyle"),sol([o],"scribner"),standards).kind).toBe("unavailable");
  });
  it("selects at most two distinct, substantial points and does not repeat a single user log across them", () => {
    const u1=graded("u",0,16,{heartwoodPercent:55}),u2=graded("u2",20,16,{heartwoodPercent:55});
    const o1=graded("o",0,12),o2=graded("o2",20,12);
    expect(diagnostic([u1,u2],[o1,o2]).points).toHaveLength(2);
    const sameUser=graded("u",0,26,{heartwoodPercent:55});
    const o3=graded("o3",12.5,12);
    expect(diagnostic([sameUser],[o1,o3]).points).toHaveLength(1);
  });
  it("uses exact scored engine values and active custom labels on the benchmark for all three scale rules", () => {
    const log={...PRACTICE_LOGS[0],species:"hard maple" as const};
    const market=NORTHERN_HARDWOODS_MARKET;
    for(const [r,value] of [["international_1_4",199.58],["doyle",150.93],["scribner",181.43]] as const) {
      const a=scoreAttempt(log,[16.5,33,45.5],market.pricesBySpecies["hard maple"],r,market.standardsBySpecies["hard maple"]);
      const coach=buildValueCoach(a.user,a.optimized,market.standardsBySpecies["hard maple"],labels);
      expect(a.user.totalValue).toBe(value);
      expect(coach.gap).toBeCloseTo(a.optimized!.totalValue-a.user.totalValue,2);
      expect(coach.summary).toContain("$"+coach.gap.toFixed(2));
      expect(coach.points.length).toBeGreaterThan(0);
      expect(JSON.stringify(coach)).not.toMatch(/slicer_veneer|prime_sawlog|select_sawlog/);
      if(r==="international_1_4"){ expect(a.optimized!.totalValue).toBe(349.63);expect(coach.summary).toContain("57.1%");}
    }
  });
  it("handles real practice and instruction records for every species and all three rules with custom market prices", () => {
    for(const [i,species] of SPECIES.entries()) {
      const market=NORTHERN_HARDWOODS_MARKET;
      const custom={...market.pricesBySpecies[species],prime_sawlog:market.pricesBySpecies[species].prime_sawlog+175};
      const spec=market.standardsBySpecies[species];
      for (const source of [PRACTICE_LOGS[i],INSTRUCTION_LOGS[i]]) {
        const log={...source,species};
        for (const r of ["international_1_4","doyle","scribner"] as const) {
          const a=scoreAttempt(log,[12.5,25],custom,r,spec);
          const coach=buildValueCoach(a.user,a.optimized,spec,labels);
          const recovery=recoveryPercent(a.user.totalValue,a.optimized!.totalValue);
          const badge=recoveryFeedback(a.user.totalValue,a.optimized!.totalValue);
          const expected=recovery===null ? "neutral" : recovery>=95 ? "solid-green" : recovery>=85 ? "light-green" : recovery>=70 ? "amber" : "red";
          expect(badge.band).toBe(expected);
          expect(badge.label.length).toBeGreaterThan(0);
          expect(coach.points.length).toBeLessThanOrEqual(2);
          expect(coach.gap).toBeCloseTo(a.optimized!.totalValue-a.user.totalValue,2);
          expect(JSON.stringify(coach)).not.toMatch(/undefined|NaN|prime_sawlog|slicer_veneer/);
        }
      }
    }
  },20000);
});

describe("overlap group and threshold precision regressions",()=>{
  it("groups two shorter optimal logs against one longer user log, with exact higher combined value and no misleading individual dollar comparison",()=>{
    const u={...graded("u",0,16),value:181.90};
    const o1={...graded("o1",0,8),value:110.50};
    const o2={...graded("o2",8.5,8),value:91.60};
    const c=diagnostic([u],[o1,o2]);
    expect(c.points[0].comparison).toEqual({userValue:181.9,optimalValue:202.1,userCount:1,optimalCount:2});
    expect(c.points[0].message).toContain("$181.90");expect(c.points[0].message).toContain("$202.10");
    expect(c.points[0].message).not.toContain("$110.50");
  });
  it("does not choose a group where combined optimizer values are lower",()=>{
    const u={...graded("u",0,16),value:150},o1={...graded("o1",0,8),value:50},o2={...graded("o2",8.5,8),value:50};
    const u2={...graded("u2",30,12),value:10},o3={...graded("o3",30,12),value:200};
    const c=diagnostic([u,u2],[o1,o2,o3]);
    expect(c.points).toHaveLength(1);
    expect(c.points[0].comparison).toEqual({userValue:10,optimalValue:200,userCount:1,optimalCount:1});
  });
  it("uses two decimals when a diameter just below threshold would otherwise read equal",()=>{
    const spec=structuredClone(standards);spec.prime_sawlog.minSmallEndDiameterIn=13;
    const u=graded("u",0,16,{smallEndDiameterIn:12.97},spec),o=graded("o",0,12,{smallEndDiameterIn:13.00},spec);
    const c=diagnostic([u],[o],spec);
    expect(c.points[0].cause).toBe("diameter");
    expect(c.points[0].message).toContain('12.97" small end is below the 13.00"');
    expect(c.points[0].message).toContain('optimizer’s is 13.00"');
  });
  it("never shows a lower/equal optimal combined comparison for the reported stems and additional live-engine cut patterns",()=>{
    const cases=[{source:PRACTICE_LOGS[26],species:"white ash",rule:"scribner"},{source:INSTRUCTION_LOGS[5],species:"hickory",rule:"international_1_4"}] as const;
    for(const item of cases)for(const cuts of [[14.5,29,43.5],[12.5,25,37.5],[16.5,33,45.5],[10.5,19,27.5]]) {
      const log={...item.source,species:item.species};
      const market=NORTHERN_HARDWOODS_MARKET;
      const spec=market.standardsBySpecies[item.species];
      const a=scoreAttempt(log,cuts.filter(c=>c<log.totalLengthFt),market.pricesBySpecies[item.species],item.rule,spec);
      const coach=buildValueCoach(a.user,a.optimized,spec);
      for(const point of coach.points) {
        expect(point.comparison).toBeDefined();
        expect(point.comparison!.optimalValue).toBeGreaterThan(point.comparison!.userValue);
      }
    }
  });
});
