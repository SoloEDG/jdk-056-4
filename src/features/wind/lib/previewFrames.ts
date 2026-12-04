import type { Vec3 } from "../../../shared/document";
import type { WindAnalysis } from "../model/windTypes";
import { add, scale, subtract } from "../../../shared/vector";

export type WindPreviewMode = "nominal" | "compensation" | "witness";

/** 沿分析时间网格取任意时刻的仿真位置（线性插值），位置调整后网格随新分析重建 */
export function windPositionsAt(
  analysis: WindAnalysis,
  mode: WindPreviewMode,
  time: number,
): Vec3[] {
  const frames =
    mode === "witness"
      ? analysis.open.p
      : mode === "compensation"
        ? analysis.closed.p
        : analysis.nominal.p;
  if (time <= 0) return frames[0];
  const last = frames.length - 1;
  if (time >= analysis.timeGrid[last]) return frames[last];
  const k = Math.min(last - 1, Math.floor(time / analysis.dt));
  const f = (time - analysis.timeGrid[k]) / analysis.dt;
  return frames[k].map((p, i) => add(p, scale(subtract(frames[k + 1][i], p), f)));
}

export function saturatedAt(analysis: WindAnalysis, time: number): boolean[] {
  const frames = analysis.closed.saturated;
  const last = frames.length - 1;
  const k = Math.min(last, Math.max(0, Math.round(time / analysis.dt)));
  return frames[k];
}
