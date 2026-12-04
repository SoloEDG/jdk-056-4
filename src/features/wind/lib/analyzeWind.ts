import type { Box3, SimMetrics, WindAnalysis, WindConfig } from "../model/windTypes";
import type { ShowPlan } from "../../../shared/document";
import { shapePoints } from "../../formations";
import { analyticBounds } from "./basis";
import { clampCoefficients, emptyCoefficients, hoverRequirements, simulate } from "./simulate";
import { sampleNominal, type NominalFrames } from "./sampleNominal";

export const WIND_DT = 0.1;

/** 确定性 PRNG（mulberry32）：见证可复现 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 见证搜索候选：
 * 1) 系数盒全部顶点——线性基函数组合的风速极值在顶点取得；
 * 2) 拉丁超立方内点——捕捉需要多基相位配合才出现的间距收拢/推力饱和；
 * 3) 顶点局部细化——沿最坏顶点的每条棱做半步。
 */
export function buildCandidates(config: WindConfig): Record<string, number>[] {
  const bases = config.bases;
  const rand = rng(20261204);
  const out: Record<string, number>[] = [];
  const corners: Record<string, number>[] = [{}];
  for (const b of bases) {
    const n = corners.length;
    for (let i = 0; i < n; i++) {
      corners[i] = { ...corners[i], [b.id]: b.min };
      corners.push({ ...corners[i], [b.id]: b.max });
    }
  }
  out.push(...corners);

  // 拉丁超立方：每个基的区间切成 16 层后乱序配对
  const layers = 16;
  for (let s = 0; s < layers; s++) {
    const c = emptyCoefficients(config);
    for (const b of bases) {
      const stratum = (s + Math.floor(rand() * layers)) % layers;
      const u = (stratum + rand()) / layers;
      c[b.id] = b.min + u * (b.max - b.min);
    }
    out.push(clampCoefficients(c, config));
  }

  // 局部细化：前 8 个顶点沿各棱走半步
  for (const corner of corners.slice(0, 8)) {
    for (const b of bases) {
      const mid = { ...corner, [b.id]: (b.min + b.max) / 2 };
      out.push(mid);
    }
  }
  return out;
}

/**
 * 风险标量（同一可实现风场内的复合后果，权重随下载报告一并留档）：
 *  - 无补偿形变（图案保持程度，对开环漂移封顶以免发散量主导）
 *  - 无补偿漂移（整组平移，封顶 30 m）
 *  - 补偿后间距收缩（连续间距的收拢量）
 *  - 补偿后饱和帧（推力/倾角共用导致的失控风险）
 *  - 推力余量被吃掉的程度
 */
export function riskScore(open: SimMetrics, closed: SimMetrics): number {
  return (
    Math.min(open.maxDistortion, 30) * 1.0 +
    Math.min(open.maxDrift, 30) * 0.4 +
    Math.max(0, 3 - closed.minSpacing) * 2.0 +
    closed.saturationFrames * 0.15 +
    Math.max(0, -closed.minThrustMargin) * 3.0
  );
}

function fleetBox(plan: ShowPlan): Box3 {
  const box: Box3 = {
    min: { x: Infinity, y: Infinity, z: Infinity },
    max: { x: -Infinity, y: -Infinity, z: -Infinity },
  };
  for (const formation of plan.formations) {
    for (const p of shapePoints(formation, plan.count)) {
      box.min.x = Math.min(box.min.x, p.x);
      box.min.y = Math.min(box.min.y, p.y);
      box.min.z = Math.min(box.min.z, p.z);
      box.max.x = Math.max(box.max.x, p.x);
      box.max.y = Math.max(box.max.y, p.y);
      box.max.z = Math.max(box.max.z, p.z);
    }
  }
  return box;
}

/** 主分析：在同一可实现风场上评估图案误差、连续间距与控制余量 */
export function analyzeWind(plan: ShowPlan, config: WindConfig): WindAnalysis {
  const nominal: NominalFrames = sampleNominal(plan, WIND_DT);
  const bbox = fleetBox(plan);
  const bounds = analyticBounds(config, bbox);
  const hover = hoverRequirements(config, bounds.windMagnitude);

  const candidates = buildCandidates(config);
  let best: {
    c: Record<string, number>;
    risk: number;
    open: SimMetrics;
    closed: SimMetrics;
    openP: ReturnType<typeof simulate>["p"];
    closedP: ReturnType<typeof simulate>["p"];
    closedSat: boolean[][];
  } | null = null;
  let worstMargin = {
    c: emptyCoefficients(config),
    minThrustMargin: Infinity,
    minTiltMargin: Infinity,
  };

  for (const c of candidates) {
    const openSim = simulate({ config, nominal, coefficients: c, closedLoop: false });
    const closedSim = simulate({ config, nominal, coefficients: c, closedLoop: true });
    const risk = riskScore(openSim.metrics, closedSim.metrics);
    if (!best || risk > best.risk) {
      best = {
        c,
        risk,
        open: openSim.metrics,
        closed: closedSim.metrics,
        openP: openSim.p,
        closedP: closedSim.p,
        closedSat: closedSim.saturated,
      };
    }
    if (
      Math.min(closedSim.metrics.minThrustMargin, closedSim.metrics.minTiltMargin) <
      Math.min(worstMargin.minThrustMargin, worstMargin.minTiltMargin)
    ) {
      worstMargin = {
        c,
        minThrustMargin: closedSim.metrics.minThrustMargin,
        minTiltMargin: closedSim.metrics.minTiltMargin,
      };
    }
  }

  return {
    config,
    dt: WIND_DT,
    frameCount: nominal.time.length,
    timeGrid: nominal.time,
    bbox,
    robust: { ...bounds, ...hover },
    witness: {
      coefficients: best!.c,
      risk: best!.risk,
      peakTime: best!.open.peakWindTime,
      open: best!.open,
      closed: best!.closed,
    },
    worstMargin: {
      coefficients: worstMargin.c,
      minThrustMargin: worstMargin.minThrustMargin,
      minTiltMargin: worstMargin.minTiltMargin,
    },
    nominal: { p: nominal.p, v: nominal.v, a: nominal.a },
    open: { p: best!.openP },
    closed: { p: best!.closedP, saturated: best!.closedSat },
  };
}
