import type { SimMetrics, WindConfig } from "../model/windTypes";
import type { Vec3 } from "../../../shared/document";
import { makeWindTable } from "./basis";
import { distance } from "../../../shared/vector";
import { centroid, type NominalFrames } from "./sampleNominal";

const G = 9.81;
/** 阵风估计一阶滞后时间常数（s）：飞机不能瞬时知道阵风，滞后产生跟踪误差 */
const WIND_TAU = 0.8;
/** 控制器增益：位置环 + 临界阻尼的速度阻尼（标称速度前馈已含在阻尼项中） */
const KP = 1.2;
const KD = 2.0;

export type SimInput = {
  config: WindConfig;
  nominal: NominalFrames;
  coefficients: Record<string, number>;
  /** false=开环（无补偿对照）；true=带前馈+反馈的可行补偿 */
  closedLoop: boolean;
};

export type SimOutput = {
  p: Vec3[][];
  saturated: boolean[][];
  metrics: SimMetrics;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * 三维质点模型：x'' = T + w(x,t) - g·ez
 * 推力矢量先满足倾角上限（水平分量 ≤ 竖直分量·tan θmax），再满足总推力上限；
 * 转弯所需的标称加速与抵风前馈共用同一有限推力，饱和帧如实记录。
 * 积分用中点法（Heun），半步与整步均在对应帧取样标称轨迹与风场。
 * 热循环使用标量数组与预计算风表，避免对象分配。
 */
export function simulate({ config, nominal, coefficients, closedLoop }: SimInput): SimOutput {
  const { time, p: pNom, v: vNom, a: aNom } = nominal;
  const frames = time.length;
  const n = pNom[0].length;
  const dt = time[1] - time[0] || 0.1;
  const tanTilt = Math.tan((config.tiltLimitDeg * Math.PI) / 180);

  const wind = makeWindTable(config, time);
  wind.setCoefficients(coefficients);

  // 标量状态数组（SoA）
  const px = new Float64Array(n * frames);
  const py = new Float64Array(n * frames);
  const pz = new Float64Array(n * frames);
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);
  const vz = new Float64Array(n);
  const ex = new Float64Array(n);
  const ey = new Float64Array(n);
  const ezv = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = pNom[0][i].x;
    py[i] = pNom[0][i].y;
    pz[i] = pNom[0][i].z;
    vx[i] = vNom[0][i].x;
    vy[i] = vNom[0][i].y;
    vz[i] = vNom[0][i].z;
  }

  const satOut: boolean[][] = [Array(n).fill(false)];
  const m: SimMetrics = {
    maxDrift: 0,
    maxDistortion: 0,
    maxTracking: 0,
    minSpacing: Infinity,
    minSpacingTime: 0,
    minThrustMargin: Infinity,
    minTiltMargin: Infinity,
    saturationFrames: 0,
    peakWind: 0,
    peakWindTime: 0,
  };

  const sampleWind = (frame: number, half: boolean, x: number, y: number, z: number) =>
    half
      ? wind.sampleMid({ x, y, z }, frame)
      : wind.sample({ x, y, z }, frame);

  /** 计算第 k 帧（或中点）各机加速度，写入传入数组；返回饱和标记。
   *  位置从外部数组传入（半步用当前帧，整步用中点帧） */
  function computeAccel(
    frame: number,
    k: number,
    half: boolean,
    countLimits: boolean,
    posX: Float64Array,
    posY: Float64Array,
    posZ: Float64Array,
    offset: number,
    ax: Float64Array,
    ay: Float64Array,
    az: Float64Array,
    satRow: boolean[],
  ) {
    for (let i = 0; i < n; i++) {
      const x = posX[offset + i];
      const y = posY[offset + i];
      const z = posZ[offset + i];
      const w = sampleWind(frame, half, x, y, z);
      const wMag = Math.hypot(w.x, w.y, w.z);
      if (wMag > m.peakWind) {
        m.peakWind = wMag;
        m.peakWindTime = time[Math.min(frame, frames - 1)];
      }
      let tx: number;
      let ty: number;
      let tz: number;
      let sat = false;
      if (!closedLoop) {
        tx = aNom[k][i].x;
        ty = aNom[k][i].y;
        tz = aNom[k][i].z + G;
      } else {
        // 位置反馈读取当前取样位置（半步=当前帧，整步=中点帧）；
        // 速度反馈用调用方传入的中点速度，避免读到尚未更新的状态
        const velX = half ? vx[i] + (halfAx[i] * dt) / 2 : vx[i];
        const velY = half ? vy[i] + (halfAy[i] * dt) / 2 : vy[i];
        const velZ = half ? vz[i] + (halfAz[i] * dt) / 2 : vz[i];
        const cx =
          aNom[k][i].x - ex[i] + KP * (pNom[k][i].x - x) + KD * (vNom[k][i].x - velX);
        const cy =
          aNom[k][i].y - ey[i] + KP * (pNom[k][i].y - y) + KD * (vNom[k][i].y - velY);
        const cz =
          aNom[k][i].z - ezv[i] + KP * (pNom[k][i].z - z) + KD * (vNom[k][i].z - velZ);
        tz = cz + G;
        const ch = Math.hypot(cx, cy);
        const cap = Math.max(0, tz) * tanTilt;
        let hx = cx;
        let hy = cy;
        if (ch > cap && ch > 0) {
          const f = cap / ch;
          hx *= f;
          hy *= f;
          sat = true;
        }
        tx = hx;
        ty = hy;
        const mag = Math.hypot(tx, ty, tz);
        if (mag > config.thrustLimit) {
          const f = config.thrustLimit / mag;
          tx *= f;
          ty *= f;
          tz *= f;
          sat = true;
        }
        if (countLimits) {
          const tilt = (Math.atan2(Math.hypot(tx, ty), Math.max(0, tz)) * 180) / Math.PI;
          m.minTiltMargin = Math.min(m.minTiltMargin, config.tiltLimitDeg - tilt);
          m.minThrustMargin = Math.min(
            m.minThrustMargin,
            config.thrustLimit - Math.hypot(tx, ty, tz),
          );
          if (sat) m.saturationFrames += 1;
        }
      }
      satRow[i] = sat;
      ax[i] = tx + w.x;
      ay[i] = ty + w.y;
      az[i] = tz + w.z - G;
    }
  }

  const centroidScratch = new Array<Vec3>(n);
  function record(k: number, satRow: boolean[]) {
    // 标量累加实际质心，避免每帧分配对象数组
    let cax = 0;
    let cay = 0;
    let caz = 0;
    for (let i = 0; i < n; i++) {
      cax += px[k * n + i];
      cay += py[k * n + i];
      caz += pz[k * n + i];
    }
    cax /= n;
    cay /= n;
    caz /= n;
    const cNom = nomCentroid[k];
    m.maxDrift = Math.max(
      m.maxDrift,
      Math.hypot(cax - cNom.x, cay - cNom.y, caz - cNom.z),
    );
    for (let i = 0; i < n; i++) {
      const axp = px[k * n + i];
      const ayp = py[k * n + i];
      const azp = pz[k * n + i];
      centroidScratch[i] = { x: axp, y: ayp, z: azp };
      m.maxTracking = Math.max(m.maxTracking, distance(centroidScratch[i], pNom[k][i]));
      const rx = axp - cax - (pNom[k][i].x - cNom.x);
      const ry = ayp - cay - (pNom[k][i].y - cNom.y);
      const rz = azp - caz - (pNom[k][i].z - cNom.z);
      m.maxDistortion = Math.max(m.maxDistortion, Math.hypot(rx, ry, rz));
    }
    // 连续间距：每 0.5s 做一次全机对检查
    if (k % 5 === 0 || k === frames - 1) {
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const d = Math.hypot(
            px[k * n + i] - px[k * n + j],
            py[k * n + i] - py[k * n + j],
            pz[k * n + i] - pz[k * n + j],
          );
          if (d < m.minSpacing) {
            m.minSpacing = d;
            m.minSpacingTime = time[k];
          }
        }
    }
    satOut.push(satRow.slice());
  }

  const halfAx = new Float64Array(n);
  const halfAy = new Float64Array(n);
  const halfAz = new Float64Array(n);
  const fullAx = new Float64Array(n);
  const fullAy = new Float64Array(n);
  const fullAz = new Float64Array(n);
  const midX = new Float64Array(n);
  const midY = new Float64Array(n);
  const midZ = new Float64Array(n);
  const midVx = new Float64Array(n);
  const midVy = new Float64Array(n);
  const midVz = new Float64Array(n);
  const halfSat = new Array<boolean>(n);
  const fullSat = new Array<boolean>(n);
  const estAlpha = dt / (WIND_TAU + dt);
  // 标称质心只依赖参考轨迹，预算一次
  const nomCentroid = pNom.map((frame) => centroid(frame));

  for (let k = 0; k < frames - 1; k++) {
    const base = k * n;
    // 阵风估计一阶滞后
    for (let i = 0; i < n; i++) {
      const w = wind.sample({ x: px[base + i], y: py[base + i], z: pz[base + i] }, k);
      ex[i] += (w.x - ex[i]) * estAlpha;
      ey[i] += (w.y - ey[i]) * estAlpha;
      ezv[i] += (w.z - ezv[i]) * estAlpha;
    }
    computeAccel(
      k, k, true, false,
      px, py, pz, base,
      halfAx, halfAy, halfAz, halfSat,
    );
    // 中点状态（标准 Heun：中点速度 = v0 + a_half·dt/2）
    for (let i = 0; i < n; i++) {
      midVx[i] = vx[i] + (halfAx[i] * dt) / 2;
      midVy[i] = vy[i] + (halfAy[i] * dt) / 2;
      midVz[i] = vz[i] + (halfAz[i] * dt) / 2;
      midX[i] = px[base + i] + midVx[i] * (dt / 2);
      midY[i] = py[base + i] + midVy[i] * (dt / 2);
      midZ[i] = pz[base + i] + midVz[i] * (dt / 2);
    }
    // 整步：把中点位置临时写入下一帧槽位供风表取样
    const nextBase = (k + 1) * n;
    for (let i = 0; i < n; i++) {
      px[nextBase + i] = midX[i];
      py[nextBase + i] = midY[i];
      pz[nextBase + i] = midZ[i];
    }
    computeAccel(
      k + 1, k + 1, false, true,
      px, py, pz, nextBase,
      fullAx, fullAy, fullAz, fullSat,
    );
    for (let i = 0; i < n; i++) {
      const sx = px[base + i];
      const sy = py[base + i];
      const sz = pz[base + i];
      // 用中点加速度推进整步；速度由 v0 + a_full·dt 更新
      px[nextBase + i] = sx + (vx[i] + (fullAx[i] * dt) / 2) * dt;
      py[nextBase + i] = sy + (vy[i] + (fullAy[i] * dt) / 2) * dt;
      pz[nextBase + i] = sz + (vz[i] + (fullAz[i] * dt) / 2) * dt;
      vx[i] += fullAx[i] * dt;
      vy[i] += fullAy[i] * dt;
      vz[i] += fullAz[i] * dt;
    }
    record(k + 1, fullSat);
  }

  // 转回 Vec3 帧数组供预览/下载使用
  const pOut: Vec3[][] = Array.from({ length: frames }, (_, k) =>
    Array.from({ length: n }, (_, i) => ({
      x: px[k * n + i],
      y: py[k * n + i],
      z: pz[k * n + i],
    })),
  );
  if (!isFinite(m.minSpacing)) m.minSpacing = 0;
  if (!isFinite(m.minThrustMargin)) m.minThrustMargin = config.thrustLimit;
  if (!isFinite(m.minTiltMargin)) m.minTiltMargin = config.tiltLimitDeg;
  return { p: pOut, saturated: satOut, metrics: m };
}

/** 悬停抵风的解析需求（对全部允许阵风成立的可行性检查） */
export function hoverRequirements(config: WindConfig, windBound: number) {
  const tilt = (Math.atan2(windBound, G) * 180) / Math.PI;
  const thrust = Math.hypot(G, windBound);
  return {
    hoverThrustNeeded: thrust,
    hoverTiltNeeded: tilt,
    hoverThrustMargin: config.thrustLimit - thrust,
    hoverTiltMargin: config.tiltLimitDeg - tilt,
    hoverFeasible: thrust <= config.thrustLimit && tilt <= config.tiltLimitDeg,
  };
}

export function emptyCoefficients(config: WindConfig): Record<string, number> {
  return Object.fromEntries(config.bases.map((b) => [b.id, 0]));
}

export function clampCoefficients(
  c: Record<string, number>,
  config: WindConfig,
): Record<string, number> {
  return Object.fromEntries(
    config.bases.map((b) => [b.id, clamp(c[b.id] ?? 0, b.min, b.max)]),
  );
}
