// 模拟 worker 消息往返：验证 plan/config 可结构化克隆、分析结果可被 UI 消费
import { makePlan } from "../src/features/timeline";
import { initialFormations } from "../src/features/formations";
import { analyzeWind, defaultWindConfig } from "../src/features/wind";

const plan = makePlan(initialFormations, 40, 5, 5, 5);
const nonce = 7;
// 结构化克隆（postMessage 的等价语义）
const clonedPlan = structuredClone(plan);
const clonedConfig = structuredClone(defaultWindConfig);
const analysis = analyzeWind(clonedPlan, clonedConfig);
const response = structuredClone({ nonce, analysis });
if (response.nonce !== nonce) throw new Error("nonce mismatch");
const a = response.analysis;
console.log("cloned analysis keys:", Object.keys(a).join(","));
console.log("frames:", a.frameCount, "witness coeffs keys:", Object.keys(a.witness.coefficients).length);
console.log("closed frames match count:", a.closed.p.length === a.frameCount);
console.log("nominal frame drone count:", a.nominal.p[0].length);
// 下载报告需要的字段完整性
const required = ["config", "robust", "witness", "worstMargin", "timeGrid"];
for (const key of required)
  if (!(key in a)) throw new Error("missing " + key);
console.log("ALL WORKER PAYLOAD CHECKS PASS");
