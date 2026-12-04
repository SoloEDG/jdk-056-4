import type { Vec3 } from "../../../shared/document";

export type WindAxis = "x" | "y" | "z";
export type BasisKind = "uniform" | "streamwise" | "crossstream" | "veer" | "vertical";

/** 一个时空风场基函数：空间轮廓 phi(p)，阵风包线 E(t) 在 lib/basis 中统一给出 */
export type WindBasis = {
  id: string;
  kind: BasisKind;
  label: string;
  /** 系数允许范围（m/s，该基对风速的峰值贡献） */
  min: number;
  max: number;
};

export type WindConfig = {
  /** 总推力上限（按加速度计，m/s²，含悬停重力） */
  thrustLimit: number;
  /** 机体倾角上限（度） */
  tiltLimitDeg: number;
  /** 阵风包线起点（s） */
  gustStart: number;
  /** 阵风包线持续时间（s） */
  gustDuration: number;
  bases: WindBasis[];
};

export type Box3 = { min: Vec3; max: Vec3 };

export type SimMetrics = {
  /** 整组质心漂移峰值 m */
  maxDrift: number;
  /** 去平移后的图案形变峰值 m */
  maxDistortion: number;
  /** 单机跟踪误差峰值 m */
  maxTracking: number;
  /** 时间网格上的连续最小间距 m */
  minSpacing: number;
  minSpacingTime: number;
  /** 推力余量峰值占用后剩余 m/s²（负即超限） */
  minThrustMargin: number;
  /** 倾角余量（度，负即超限） */
  minTiltMargin: number;
  /** 推力或倾角饱和的飞机-帧计数 */
  saturationFrames: number;
  /** 编队区实测风速峰值 m/s */
  peakWind: number;
  peakWindTime: number;
};

export type WindAnalysis = {
  config: WindConfig;
  dt: number;
  frameCount: number;
  timeGrid: number[];
  bbox: Box3;
  /** 解析界：对全部允许阵风成立（线性基函数模型下为精确界） */
  robust: {
    windMagnitude: number;
    windRate: number;
    crossFleetDelta: number;
    hoverThrustNeeded: number;
    hoverTiltNeeded: number;
    hoverThrustMargin: number;
    hoverTiltMargin: number;
    hoverFeasible: boolean;
  };
  witness: {
    coefficients: Record<string, number>;
    risk: number;
    peakTime: number;
    open: SimMetrics;
    closed: SimMetrics;
  };
  worstMargin: {
    coefficients: Record<string, number>;
    minThrustMargin: number;
    minTiltMargin: number;
  };
  /** 预览用逐帧轨迹 */
  nominal: { p: Vec3[][]; v: Vec3[][]; a: Vec3[][] };
  open: { p: Vec3[][] };
  closed: { p: Vec3[][]; saturated: boolean[][] };
};
