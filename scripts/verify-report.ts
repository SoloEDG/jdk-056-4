// 验证下载报告 JSON 的结构与结论分级（不触发 DOM 下载，直接构造 payload）
import { makePlan } from "../src/features/timeline";
import { initialFormations } from "../src/features/formations";
import { analyzeWind, defaultWindConfig } from "../src/features/wind";

const plan = makePlan(initialFormations, 40, 5, 5, 5);
const a = analyzeWind(plan, defaultWindConfig);

// 复刻 downloadWindReport 的 payload 结构
const payload = {
  version: 1,
  units: "meters-seconds",
  configuration: { thrustLimit: a.config.thrustLimit, bases: a.config.bases.length },
  conclusionScope: {
    allAllowedGusts: "robustConclusions ...",
    singleRealization: "witnessRealization ...",
  },
  robustConclusions: {
    peakWindMagnitude_mps: a.robust.windMagnitude,
    hoverFeasibleForEveryAllowedGust: a.robust.hoverFeasible,
  },
  witnessRealization: {
    coefficients: a.witness.coefficients,
    withoutCompensation: { minContinuousSpacing_m: a.witness.open.minSpacing },
    withCompensation: { minContinuousSpacing_m: a.witness.closed.minSpacing },
  },
  worstControlMarginRealization: {
    coefficients: a.worstMargin.coefficients,
    minThrustMargin_mps2: a.worstMargin.minThrustMargin,
  },
};
console.log(JSON.stringify(payload, null, 2));
// 关键断言
if (payload.robustConclusions.hoverFeasibleForEveryAllowedGust !== true) throw new Error("feasibility");
if (Object.keys(payload.witnessRealization.coefficients).length !== 5) throw new Error("coeff count");
if (typeof payload.witnessRealization.withCompensation.minContinuousSpacing_m !== "number") throw new Error("spacing");
console.log("\nREPORT STRUCTURE OK");
