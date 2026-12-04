import type { Vec3 } from "../../../shared/document";
import type { BasisKind, Box3, WindAxis, WindBasis, WindConfig } from "../model/windTypes";

/** 编队区空间尺度（m），与图形尺度滑块同量级 */
export const SHEAR_L = 25;

export const defaultWindConfig: WindConfig = {
  // 多旋翼常用量级：推力余量约 1.5g，倾角封顶 25°
  thrustLimit: 14.5,
  tiltLimitDeg: 25,
  gustStart: 4,
  gustDuration: 12,
  // 量级按 25° 倾角可悬停抵风（≈4.6 m/s）设定，并保留一定剪切分量
  bases: [
    { id: "uniformX", kind: "uniform", label: "均匀横风 X", min: -1.6, max: 1.6 },
    { id: "uniformY", kind: "uniform", label: "均匀纵深风 Y", min: -0.7, max: 0.7 },
    { id: "streamwise", kind: "streamwise", label: "沿程剪切 X", min: -0.8, max: 0.8 },
    { id: "crossstream", kind: "crossstream", label: "横流梯度 Y", min: -0.8, max: 0.8 },
    { id: "veer", kind: "veer", label: "风向转向", min: -0.5, max: 0.5 },
  ],
};

const KIND_TO_BASIS: Record<BasisKind, { axis: WindAxis }> = {
  uniform: { axis: "x" },
  streamwise: { axis: "x" },
  crossstream: { axis: "y" },
  veer: { axis: "y" },
  vertical: { axis: "z" },
};

/** 阵风包线：时间上凸起的 C² 脉冲，t∈[start,start+duration] 时峰值为 1 */
export function envelope(t: number, config: WindConfig): number {
  const { gustStart: s, gustDuration: d } = config;
  if (t <= s || t >= s + d || d <= 0) return 0;
  return Math.sin(Math.PI * ((t - s) / d)) ** 2;
}

/** 包线时间导数峰值 |dE/dt|max = π/d */
export function envelopeRate(config: WindConfig): number {
  return config.gustDuration > 0 ? Math.PI / config.gustDuration : 0;
}

/** 基函数空间轮廓 φ(p)，设计上 |φ|≤1（在编队区内） */
export function phi(kind: BasisKind, p: Vec3): number {
  switch (kind) {
    case "uniform":
      return 1;
    case "streamwise":
      return p.x / SHEAR_L;
    case "crossstream":
      return p.y / SHEAR_L;
    case "veer":
      // 风向随高度转向：不同高度的飞机遭遇不同横向风，即跨风切变
      return p.z / 50;
    case "vertical":
      return (p.x ** 2 + p.y ** 2) / (2 * SHEAR_L ** 2);
  }
}

export function basisContribution(basis: WindBasis, p: Vec3, t: number, config: WindConfig): Vec3 {
  const axis = KIND_TO_BASIS[basis.kind].axis;
  const value = envelope(t, config) * phi(basis.kind, p);
  return { x: 0, y: 0, z: 0, [axis]: value } as Vec3;
}

/** 同一可实现风场：全部飞机、全部时刻共用同一组系数 c */
export function windAt(p: Vec3, t: number, config: WindConfig, c: Record<string, number>): Vec3 {
  const total = { x: 0, y: 0, z: 0 };
  for (const basis of config.bases) {
    const value = (c[basis.id] ?? 0) * envelope(t, config) * phi(basis.kind, p);
    total[KIND_TO_BASIS[basis.kind].axis] += value;
  }
  return total;
}

/**
 * 快速风场求值器：把包线与各基的空间轮廓预算成表，
 * 仿真中每帧每机只做一次加权求和，避免重复三角函数。
 */
export function makeWindTable(config: WindConfig, time: number[]) {
  const env = time.map((t) => envelope(t, config));
  const parts = config.bases.map((b) => ({
    id: b.id,
    axis: KIND_TO_BASIS[b.kind].axis,
    kind: b.kind,
    coefficient: 0,
  }));
  return {
    setCoefficients(c: Record<string, number>) {
      for (const part of parts) part.coefficient = c[part.id] ?? 0;
    },
    sample(p: Vec3, frame: number): Vec3 {
      const e = env[frame] ?? 0;
      const out = { x: 0, y: 0, z: 0 };
      for (const part of parts)
        out[part.axis] += part.coefficient * e * phi(part.kind, p);
      return out;
    },
    /** 中点时刻（帧间半步）的包线，用相邻帧线性插值 */
    sampleMid(p: Vec3, frame: number): Vec3 {
      const e = ((env[frame] ?? 0) + (env[frame + 1] ?? 0)) / 2;
      const out = { x: 0, y: 0, z: 0 };
      for (const part of parts)
        out[part.axis] += part.coefficient * e * phi(part.kind, p);
      return out;
    },
  };
}

function boxVertices(box: Box3): Vec3[] {
  const out: Vec3[] = [];
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) out.push({ x, y, z });
  return out;
}

/** 单轴最大风速界：包线峰值 1 处，对盒内任意点成立 */
export function analyticBounds(config: WindConfig, box: Box3) {
  let windMagnitude = 0;
  let crossFleetDelta = 0;
  for (const basis of config.bases) {
    const span = Math.max(Math.abs(basis.min), Math.abs(basis.max));
    let phiMax = 0;
    let phiMin = 0;
    for (const vertex of boxVertices(box)) {
      const value = phi(basis.kind, vertex);
      phiMax = Math.max(phiMax, value);
      phiMin = Math.min(phiMin, value);
    }
    windMagnitude += span * Math.max(Math.abs(phiMax), Math.abs(phiMin));
    crossFleetDelta += span * (phiMax - phiMin);
  }
  const windRate = windMagnitude * envelopeRate(config);
  return { windMagnitude, windRate, crossFleetDelta };
}
