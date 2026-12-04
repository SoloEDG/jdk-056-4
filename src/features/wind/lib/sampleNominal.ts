import type { ShowPlan, Vec3 } from "../../../shared/document";
import { positionsAt } from "../../preview/model/positions";
import { bezier } from "../../paths";
import { locationAt } from "../../timeline";
import { scale, subtract } from "../../../shared/vector";

export type NominalFrames = {
  time: number[];
  p: Vec3[][];
  v: Vec3[][];
  a: Vec3[][];
};

/** quintic 时间翘曲 s(u)：端点速度、加速度均为零（C²），路径形状不变 */
function warp(u: number): number {
  return u ** 3 * (6 * u ** 2 - 15 * u + 10);
}

/**
 * 可实现的标称参考轨迹。
 * 原始 Bézier 转场的参数速率在两端不为零（瞬时起步/停车，物理不可飞）。
 * 这里保持路径形状不变，仅对曲线参数做 quintic 时间翘曲：u=warp(t/duration)，
 * 使参考速度与加速度在每个转场两端平滑过零；停留段保持静止。
 */
export function sampleNominal(plan: ShowPlan, dt: number): NominalFrames {
  const frameCount = Math.max(2, Math.ceil(plan.total / dt) + 1);
  const time = Array.from({ length: frameCount }, (_, k) => Math.min(k * dt, plan.total));
  const n = plan.count;
  const zero = () => ({ x: 0, y: 0, z: 0 });
  const p: Vec3[][] = Array.from({ length: frameCount }, () => new Array<Vec3>(n));

  for (let k = 0; k < frameCount; k++) {
    const t = time[k];
    const loc = locationAt(plan, t);
    if (!loc.leg) {
      p[k] = positionsAt(plan, t);
      continue;
    }
    const leg = loc.leg;
    const u = warp(loc.progress); // 翘曲后的曲线参数
    p[k] = leg.paths.map((path) => bezier(path, u));
  }

  const v: Vec3[][] = Array.from({ length: frameCount }, () => new Array<Vec3>(n));
  const a: Vec3[][] = Array.from({ length: frameCount }, () => new Array<Vec3>(n));
  for (let k = 0; k < frameCount; k++) {
    const l = Math.max(0, k - 1);
    const r = Math.min(frameCount - 1, k + 1);
    const span = time[r] - time[l] || dt;
    for (let i = 0; i < n; i++)
      v[k][i] = scale(subtract(p[r][i], p[l][i]), 1 / span);
  }
  for (let k = 0; k < frameCount; k++) {
    const l = Math.max(0, k - 1);
    const r = Math.min(frameCount - 1, k + 1);
    const span = time[r] - time[l] || dt;
    for (let i = 0; i < n; i++)
      a[k][i] = scale(subtract(v[r][i], v[l][i]), 1 / span);
  }
  // 停留段（含首个停留段）速度/加速度显式置零
  for (let k = 0; k < frameCount; k++) {
    if (locationAt(plan, time[k]).leg === null)
      for (let i = 0; i < n; i++) {
        v[k][i] = zero();
        a[k][i] = zero();
      }
  }
  return { time, p, v, a };
}

export function centroid(points: Vec3[]): Vec3 {
  const sum = points.reduce((acc, q) => ({ x: acc.x + q.x, y: acc.y + q.y, z: acc.z + q.z }), {
    x: 0,
    y: 0,
    z: 0,
  });
  return scale(sum, 1 / points.length);
}
