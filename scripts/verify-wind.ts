import { makePlan } from "../src/features/timeline";
import { initialFormations } from "../src/features/formations";
import {
  analyzeWind,
  buildCandidates,
  defaultWindConfig,
  windAt,
  analyticBounds,
  simulate,
} from "../src/features/wind";
import { shapePoints } from "../src/features/formations";
import { distance } from "../src/shared/vector";
import { sampleNominal } from "../src/features/wind/lib/sampleNominal";

const plan = makePlan(initialFormations, 40, 5, 5, 5);
console.log("plan total =", plan.total.toFixed(1), "s, legs =", plan.legs.length);

const t0 = Date.now();
const analysis = analyzeWind(plan, defaultWindConfig);
const ms = Date.now() - t0;
console.log(`analyzeWind: ${analysis.frameCount} frames, ${buildCandidates(defaultWindConfig).length} candidates, ${ms} ms`);

// 1) 解析界必须包住所有候选实现的实测峰值
let violated = 0;
for (const c of buildCandidates(defaultWindConfig).slice(0, 30)) {
  let peak = 0;
  let delta = 0;
  for (let k = 0; k < analysis.frameCount; k++) {
    const t = analysis.timeGrid[k];
    const winds = analysis.nominal.p[k].map((p) => windAt(p, t, defaultWindConfig, c));
    for (const w of winds) peak = Math.max(peak, Math.hypot(w.x, w.y, w.z));
    for (let i = 0; i < winds.length; i++)
      for (let j = i + 1; j < winds.length; j++) {
        const d = Math.hypot(winds[i].x - winds[j].x, winds[i].y - winds[j].y, winds[i].z - winds[j].z);
        delta = Math.max(delta, d);
      }
  }
  if (peak > analysis.robust.windMagnitude + 1e-9) violated++;
  if (delta > analysis.robust.crossFleetDelta + 1e-9) violated++;
}
console.log("analytic bound violations over 30 candidates:", violated);
console.log("robust:", JSON.stringify(analysis.robust, null, 0));

// 2) 零系数风场：闭环应完美跟踪标称
const zero = Object.fromEntries(defaultWindConfig.bases.map((b) => [b.id, 0]));
const nominal = sampleNominal(plan, 0.1);
const calm = simulate({ config: defaultWindConfig, nominal, coefficients: zero, closedLoop: true });
console.log("calm-air closed-loop tracking err =", calm.metrics.maxTracking.toExponential(2),
  "saturation =", calm.metrics.saturationFrames,
  "thrust margin =", calm.metrics.minThrustMargin.toFixed(2));

// 3) 见证：补偿 vs 无补偿
const w = analysis.witness;
console.log("\nWITNESS coefficients:", JSON.stringify(w.coefficients));
console.log("risk =", w.risk.toFixed(2), " peak wind time =", w.peakTime.toFixed(1));
console.log("open   : drift", w.open.maxDrift.toFixed(2),
  "distortion", w.open.maxDistortion.toFixed(2),
  "minSpacing", w.open.minSpacing.toFixed(2),
  "tracking", w.open.maxTracking.toFixed(2));
console.log("closed : drift", w.closed.maxDrift.toFixed(2),
  "distortion", w.closed.maxDistortion.toFixed(2),
  "minSpacing", w.closed.minSpacing.toFixed(2),
  "tracking", w.closed.maxTracking.toFixed(2),
  "thrustMargin", w.closed.minThrustMargin.toFixed(2),
  "tiltMargin", w.closed.minTiltMargin.toFixed(2),
  "satFrames", w.closed.saturationFrames);

// 4) 收紧推力上限，验证饱和与余量会恶化
const tight = { ...defaultWindConfig, thrustLimit: 11.5, tiltLimitDeg: 15 };
const tightAnalysis = analyzeWind(plan, tight);
console.log("\ntight limits hover feasible:", tightAnalysis.robust.hoverFeasible,
  "witness sat frames:", tightAnalysis.witness.closed.saturationFrames,
  "thrust margin:", tightAnalysis.witness.closed.minThrustMargin.toFixed(2),
  "tilt margin:", tightAnalysis.witness.closed.minTiltMargin.toFixed(2));

// 5) 编队自身标称最小间距（无风），用于对照见证下的收拢量
let nominalMin = Infinity;
for (const f of initialFormations) {
  const pts = shapePoints(f, 40);
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++)
      nominalMin = Math.min(nominalMin, distance(pts[i], pts[j]));
}
console.log("\nnominal formation min spacing =", nominalMin.toFixed(2),
  " witness open min =", w.open.minSpacing.toFixed(2),
  " witness closed min =", w.closed.minSpacing.toFixed(2));

// 6) 数组形状检查
console.log("\nshapes: nominal", analysis.nominal.p.length, "x", analysis.nominal.p[0].length,
  " open", analysis.open.p.length, " closed", analysis.closed.p.length,
  " sat", analysis.closed.saturated.length, "x", analysis.closed.saturated[0].length);
