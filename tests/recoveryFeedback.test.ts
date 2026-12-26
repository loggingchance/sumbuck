import {describe,it,expect} from "vitest";
import { recoveryFeedback, recoveryPercent, formatRecoveryPercent, visibleBuckingScoreboard } from "../lib/recoveryFeedback";
import { buckingRunKey, upsertLatest } from "../lib/uiPolish";
import { PRACTICE_LOGS } from "../data/practiceLogs";
import { NORTHERN_HARDWOODS_MARKET } from "../lib/markets";
import { scoreSolution } from "../lib/calculations";
import { optimizeCuts } from "../lib/optimizer";

describe("bucking recovery feedback bands",()=>{
  it.each([
    [0,"red","😬","Major value left — try a new cut plan"],[69.9,"red","😬","Major value left — try a new cut plan"],
    [70,"amber","🤔","Room to improve — try again"],[84.9,"amber","🤔","Room to improve — try again"],
    [85,"light-green","🙂","Close — try a small tweak"],[94.9,"light-green","🙂","Close — try a small tweak"],
    [95,"solid-green","😄","On / near optimal"],[100,"solid-green","😄","On / near optimal"],
    [105,"solid-green","😄","On / near optimal"]
  ] as const)("maps unrounded percent %s to %s and accessible label",(user,band,emoji,label)=>{
    expect(recoveryFeedback(user,100)).toEqual({band,emoji,label});
  });
  it("uses neutral feedback and never divides by zero or represents nonfinite results",()=>{
    for(const [u,o] of [[0,0],[10,0],[10,-10],[NaN,100],[10,Infinity]]) {
      expect(recoveryPercent(u,o)).toBeNull();
      expect(recoveryFeedback(u,o)).toEqual({band:"neutral",emoji:"",label:"No positive optimal value for comparison"});
    }
    expect(formatRecoveryPercent(null)).toBe("—");
  });
  it("does not round across band boundaries when reporting a revealed exact percentage",()=>{
    for(const [u,band] of [[69.999,"red"],[84.999,"amber"],[94.999,"light-green"]] as const) {
      expect(recoveryFeedback(u,100).band).toBe(band);
      const shown=formatRecoveryPercent(recoveryPercent(u,100));
      expect(recoveryFeedback(Number(shown.replace("%","")),100).band).toBe(band);
    }
    expect(formatRecoveryPercent(recoveryPercent(199.58,349.63))).toBe("57.1%");
  });
  it("score-only projection never exposes optimal dollars or exact recovery through pending rows and totals",()=>{
    const score={userValue:199.58,optimalValue:349.63,compared:false};
    const v=visibleBuckingScoreboard([score]);
    expect(v.scoredCount).toBe(1);
    expect(v.latest).toEqual({compared:false,band:recoveryFeedback(199.58,349.63),recovery:null});
    expect(v.overall).toEqual({count:0,userValue:0,optimalValue:0,recovery:null});
    expect(v.recent).toEqual(v.overall);
    expect(JSON.stringify(v)).not.toContain("349.63");
    expect(JSON.stringify(v)).not.toContain("57.1");
  });
  it("retains exact compared totals without letting pending rows leak via aggregate subtraction",()=>{
    const a={userValue:80,optimalValue:100,compared:true};
    const b={userValue:199.58,optimalValue:349.63,compared:false};
    const c={userValue:90,optimalValue:123.45,compared:true};
    const v=visibleBuckingScoreboard([a,c,b]);
    expect(v.scoredCount).toBe(3);
    expect(v.overall).toEqual({count:2,userValue:170,optimalValue:223.45,recovery:170/223.45*100});
    expect(v.recent).toEqual(v.overall);
    expect(v.latest?.recovery).toBeNull();
    expect(JSON.stringify(v)).not.toContain("349.63");
    const later=visibleBuckingScoreboard([a,b,c]);
    expect(later.overall).toEqual(v.overall);
    expect(later.latest?.recovery).toBeCloseTo(90/123.45*100);
  });
  it("same-run retries update badge in place, compare reveals that row, then a new Score hides exact again",()=>{
    const id=buckingRunKey(1,"practice","hard maple","practice-001");
    let scores=[{id,userValue:199.58,optimalValue:349.63,compared:false}];
    expect(visibleBuckingScoreboard(scores).latest?.band.band).toBe("red");
    scores=upsertLatest(scores,{id,userValue:330,optimalValue:349.63,compared:false},s=>s.id);
    expect(scores).toHaveLength(1);
    expect(visibleBuckingScoreboard(scores).latest).toEqual({compared:false,band:recoveryFeedback(330,349.63),recovery:null});
    expect(visibleBuckingScoreboard(scores).latest?.band.band).toBe("light-green");
    scores=upsertLatest(scores,{id,userValue:349,optimalValue:349.63,compared:false},s=>s.id);
    expect(visibleBuckingScoreboard(scores).latest?.band.band).toBe("solid-green");
    scores=upsertLatest(scores,{...scores[0],compared:true},s=>s.id);
    expect(visibleBuckingScoreboard(scores).overall.optimalValue).toBe(349.63);
    expect(visibleBuckingScoreboard(scores).latest?.recovery).toBeCloseTo(349/349.63*100);
    scores=upsertLatest(scores,{...scores[0],compared:false,userValue:245},s=>s.id);
    expect(visibleBuckingScoreboard(scores).latest?.recovery).toBeNull();
    expect(visibleBuckingScoreboard(scores).overall.optimalValue).toBe(0);
    expect(scores).toHaveLength(1);
  });
  it("preserves all three benchmark values and red initial feedback from actual engine",()=>{
    const log={...PRACTICE_LOGS[0],species:"hard maple" as const};
    const market=NORTHERN_HARDWOODS_MARKET;
    for(const [rule,expected] of [["international_1_4",199.58],["doyle",150.93],["scribner",181.43]] as const) {
      const prices=market.pricesBySpecies["hard maple"],standards=market.standardsBySpecies["hard maple"];
      const user=scoreSolution(log,[16.5,33,45.5],prices,rule,standards);
      const opt=optimizeCuts(log,prices,rule,standards);
      expect(user.totalValue).toBe(expected);
      expect(recoveryFeedback(user.totalValue,opt.totalValue).band).toBe("red");
      if(rule==="international_1_4") {
        expect(opt.totalValue).toBe(349.63);
        expect(recoveryFeedback(opt.totalValue,opt.totalValue).band).toBe("solid-green");
        for(const [lengths,value,band] of [
          [[8,8,8],284.55,"amber"],
          [[8,8,8,8],324.43,"light-green"],
          [[8,11,10,8],332.50,"solid-green"]
        ] as const) {
          let x=0; const cuts=lengths.map(n=>x+=(n+.5));
          const scored=scoreSolution(log,cuts,prices,rule,standards);
          expect(scored.totalValue).toBe(value);
          expect(recoveryFeedback(scored.totalValue,opt.totalValue).band).toBe(band);
        }
      }
    }
  });
});
