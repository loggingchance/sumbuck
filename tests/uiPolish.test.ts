import { describe,it,expect } from "vitest";
import { buckingRunKey, gradingExerciseKey, upsertLatest, nonnegativeNumber, optionalNonnegativeNumber, numericDraft, sanitizeGradeStandard, formatEligibilityNote, instructionObjective } from "../lib/uiPolish";
import { DEFAULT_GRADE_STANDARDS } from "../lib/specifications";
import { PRODUCT_CLASSES, PRODUCT_LABELS, SPECIES } from "../lib/types";
import { INSTRUCTION_LOGS } from "../data/instructionLogs";
import { PRACTICE_LOGS } from "../data/practiceLogs";
import { scoreSolution } from "../lib/calculations";
import { NORTHERN_HARDWOODS_MARKET } from "../lib/markets";

describe("scoreboard, eligibility and numeric input polish",()=>{
  it("updates Score → Compare → Score for the same run and preserves distinct stems and later runs",()=>{
    const id=buckingRunKey(0,"practice","hard maple","practice-001");
    const grade={id,userValue:199.58,optimalValue:349.63};
    let ledger=upsertLatest([],grade,s=>s.id);
    ledger=upsertLatest(ledger,{...grade},s=>s.id);
    ledger=upsertLatest(ledger,{...grade,userValue:201.00},s=>s.id);
    expect(ledger).toHaveLength(1);expect(ledger[0].userValue).toBe(201);
    for(let i=1;i<8;i++) {
      const score={...grade,id:buckingRunKey(i,"practice","hard maple",`practice-${i+1}`)};
      ledger=upsertLatest(ledger,score,s=>s.id);ledger=upsertLatest(ledger,score,s=>s.id);
    }
    expect(ledger).toHaveLength(8);
    expect(ledger.reduce((sum,row)=>sum+row.userValue,0)).toBeCloseTo(201+7*199.58,2);
    expect(buckingRunKey(1,"practice","hard maple","practice-001")).not.toBe(id);
    expect(buckingRunKey(0,"instruction","hard maple","practice-001")).not.toBe(id);
    expect(buckingRunKey(0,"practice","walnut","practice-001")).not.toBe(id);
  });
  it("keys graded-log tracking by species and log number, retries update only same species/log",()=>{
    const ids=[gradingExerciseKey("hard maple","grading-001"),gradingExerciseKey("hard maple","grading-002"),gradingExerciseKey("walnut","grading-001")];
    let ledger:{id:string,correct:boolean}[]=[];
    for(const [i,id] of ids.entries())ledger=upsertLatest(ledger,{id,correct:i!==1},x=>x.id);
    expect(ledger).toHaveLength(3);
    expect(ledger.filter(x=>x.correct)).toHaveLength(2);
    ledger=upsertLatest(ledger,{id:ids[1],correct:true},x=>x.id);
    expect(ledger).toHaveLength(3);expect(ledger.filter(x=>x.correct)).toHaveLength(3);
  });
  it("humanizes prefix and sentence grade keys, including digits, using active custom names",()=>{
    const note="number_1_sawlog: 2 clear face(s) are below the 3 required for number 1 sawlog; number_2_sawlog, number_3_sawlog.";
    expect(formatEligibilityNote(note,PRODUCT_LABELS)).toBe("#1 sawlog: 2 clear face(s) are below the 3 required for #1 sawlog; #2 sawlog, #3 sawlog.");
    expect(formatEligibilityNote(note,{...PRODUCT_LABELS,number_1_sawlog:"Local grade A"})).toBe("Local grade A: 2 clear face(s) are below the 3 required for Local grade A; #2 sawlog, #3 sawlog.");
    for(const product of PRODUCT_CLASSES) {
      const note=`${product}: review ${product.replaceAll("_"," ")}.`;
      expect(formatEligibilityNote(note,PRODUCT_LABELS)).toBe(`${PRODUCT_LABELS[product]}: review ${PRODUCT_LABELS[product]}.`);
    }
  });
  it("renders all eligibility notes from real scored logs across the eleven species and all rule variants without internal keys",()=>{
    for(const species of SPECIES)for(const scale of ["international_1_4","doyle","scribner"] as const) {
      const log={...PRACTICE_LOGS[0],species};
      const market=NORTHERN_HARDWOODS_MARKET;
      const solution=scoreSolution(log,[16.5,33,45.5],market.pricesBySpecies[species],scale,market.standardsBySpecies[species]);
      for(const segment of solution.segments)for(const note of segment.eligibilityNotes) {
        const rendered=formatEligibilityNote(note,PRODUCT_LABELS);
        expect(rendered).not.toMatch(/(?:slicer_veneer|rotary_veneer|prime_sawlog|select_sawlog|number_[123]_sawlog|pallet_log|number [123] sawlog)/);
      }
    }
  });
  it("keeps empty drafts clear, prevents leading zero and clamps negative/nonfinite required or optional numeric values",()=>{
    expect(numericDraft("")).toBe("");expect(numericDraft("0100")).toBe("100");expect(numericDraft("03")).toBe("3");expect(numericDraft("-100")).toBe("0");expect(numericDraft("-3")).toBe("0");
    expect(nonnegativeNumber(-3)).toBe(0);expect(nonnegativeNumber(Infinity)).toBe(0);expect(optionalNonnegativeNumber("")).toBeNull();expect(optionalNonnegativeNumber("-5")).toBe(0);
    const s=sanitizeGradeStandard({...DEFAULT_GRADE_STANDARDS.prime_sawlog,minSmallEndDiameterIn:-3,minClearFaces:-2,minClearCuttingLengthFt:-1,minClearCuttingProportion:-.2,
      maxClearCuttings:-2,maxHeartwoodPercent:-1,maxSweepIn:-.5,allowedNominalLengthsFt:[-8,0,12,16]});
    for(const field of ["minSmallEndDiameterIn","minClearFaces","minClearCuttingLengthFt","minClearCuttingProportion","maxClearCuttings","maxHeartwoodPercent","maxSweepIn"] as const)expect(s[field]).toBe(0);
    expect(s.allowedNominalLengthsFt).toEqual([12,16]);
    expect(sanitizeGradeStandard(DEFAULT_GRADE_STANDARDS.prime_sawlog)).toEqual(DEFAULT_GRADE_STANDARDS.prime_sawlog);
  });
  it("renders natural teaching-point wording for all 50 instruction stems",()=>{
    expect(INSTRUCTION_LOGS).toHaveLength(50);
    const lines=INSTRUCTION_LOGS.map(log=>instructionObjective(log.teachingObjective));
    expect(lines.every(t=>!/^Teach\b/.test(t)&&/^[A-Z]/.test(t)&&t.endsWith("."))).toBe(true);
    expect(lines[5]).toBe("Place defects near log ends when market rules allow and this improves clear cuttings.");
    expect(lines[18]).toBe("Retain a small cull section to reach minimum log length if it does not harm the grade.");
  });
});
