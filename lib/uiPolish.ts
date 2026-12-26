import { PRODUCT_CLASSES, PRODUCT_LABELS, type GradeStandard, type ProductClass, type Species } from "./types";

export function buckingRunKey(run: number, logSet: "practice" | "instruction", species: Species, stemId: string) {
  return JSON.stringify([run, logSet, species, stemId]);
}

export function gradingExerciseKey(species: Species, exerciseId: string) {
  return JSON.stringify([species, exerciseId]);
}

/** Rescoring the same attempt updates it; distinct attempts retain their history. */
export function upsertLatest<T>(entries: T[], entry: T, key: (item: T) => string): T[] {
  const id = key(entry);
  return [...entries.filter(item => key(item) !== id), entry];
}

export function nonnegativeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0,n) : 0;
}

export function optionalNonnegativeNumber(value: unknown): number | null {
  return value === null || value === undefined || (typeof value === "string" && value.trim() === "") ? null : nonnegativeNumber(value);
}

export function numericDraft(value: string): string {
  if (value === "") return "";
  if (!Number.isFinite(Number(value)) || Number(value) < 0) return "0";
  return value.replace(/^0+(?=\d)/,"");
}

export function sanitizeGradeStandard(standard: GradeStandard): GradeStandard {
  return {
    ...standard,
    minSmallEndDiameterIn: nonnegativeNumber(standard.minSmallEndDiameterIn),
    minClearFaces: nonnegativeNumber(standard.minClearFaces),
    minClearCuttingLengthFt: nonnegativeNumber(standard.minClearCuttingLengthFt),
    minClearCuttingProportion: nonnegativeNumber(standard.minClearCuttingProportion),
    maxClearCuttings: optionalNonnegativeNumber(standard.maxClearCuttings),
    maxHeartwoodPercent: optionalNonnegativeNumber(standard.maxHeartwoodPercent),
    maxSweepIn: optionalNonnegativeNumber(standard.maxSweepIn),
    allowedNominalLengthsFt: Array.isArray(standard.allowedNominalLengthsFt)
      ? standard.allowedNominalLengthsFt.map(Number).filter(n=>Number.isFinite(n) && n>0) : []
  };
}

const labelAliases = new Map<string,ProductClass>();
for (const product of PRODUCT_CLASSES) {
  labelAliases.set(product, product);
  labelAliases.set(product.replaceAll("_"," "),product);
  labelAliases.set(PRODUCT_LABELS[product],product);
}
const labelPattern = new RegExp("(?<![\\w])(?:" + [...labelAliases.keys()].sort((a,b)=>b.length-a.length)
  .map(key=>key.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join("|") + ")(?![\\w])","gi");
export function formatEligibilityNote(note: string, labels: Record<ProductClass,string>): string {
  return note.replace(labelPattern, match => labels[labelAliases.get(match.toLowerCase())!] ?? match);
}

const coaching: Record<string,string> = {
  "rule 1: minimize sweep and crook": "Rule 1: Minimize sweep and crook.",
  "rule 2: find the best log in the stem section and work around it": "Rule 2: Find the best log in the stem section and work around it.",
  "diameter break: preserve product where top diameter barely meets the threshold": "Preserve the product grade when the small-end diameter barely meets its threshold.",
  "obligatory buck point: work around a fixed defect": "Work around a fixed defect that requires a buck point.",
  "rule 3: longest log possible without lowering grade": "Rule 3: Cut the longest log possible without lowering its grade.",
  "place defects near log ends to improve clear cuttings where market rules allow": "Place defects near log ends when market rules allow and this improves clear cuttings.",
  "understand when a hole can remain in an otherwise valuable sawlog": "Determine when a hole can remain in an otherwise valuable sawlog.",
  "remove a cull section when it raises the value of neighboring logs": "Remove a cull section when doing so raises the value of neighboring logs.",
  "retain small cull to reach minimum log length when grade is not harmed": "Retain a small cull section to reach minimum log length if it does not harm the grade.",
  "know markets: trim, minimum lengths, buyer tolerance, presentation": "Know your market’s trim rules, minimum lengths, buyer tolerances, and presentation requirements."
};
export function instructionObjective(text: string) {
  if (!/^Teach\s+/i.test(text)) return text;
  const prompt = text.replace(/^Teach\s+/i,"").replace(/ using a realistic stem with multiple faces, taper, and defect-placement tradeoffs\.$/,"");
  return coaching[prompt] ?? (prompt.charAt(0).toUpperCase()+prompt.slice(1).replace(/\.?$/,"."));
}
