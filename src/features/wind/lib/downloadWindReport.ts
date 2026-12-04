import type { WindAnalysis } from "../model/windTypes";
import type { ShowPlan } from "../../../shared/document";

/**
 * 下载阵风鲁棒性报告。结论分两级：
 *  - robustConclusions：解析角点界，线性基函数模型下对【全部】允许阵风成立；
 *  - witnessRealization：单一可实现风场（具体系数留档、可复现）的仿真后果。
 */
export function downloadWindReport(analysis: WindAnalysis, plan: ShowPlan) {
  const { config, robust, witness, worstMargin } = analysis;
  const payload = {
    version: 1,
    units: "meters-seconds",
    generatedAt: new Date().toISOString(),
    configuration: {
      thrustLimit: config.thrustLimit,
      tiltLimitDeg: config.tiltLimitDeg,
      gustStart: config.gustStart,
      gustDuration: config.gustDuration,
      bases: config.bases,
      timeStep: analysis.dt,
      frames: analysis.frameCount,
      aircraft: plan.count,
    },
    conclusionScope: {
      allAllowedGusts:
        "robustConclusions 中的界由系数盒角点的解析枚举得到，在线性基函数风场模型下对全部允许阵风成立，不依赖单条实现。",
      singleRealization:
        "witnessRealization 是一条具体可实现风场（系数已留档、随机种子固定可复现），其数值为该实现的采样仿真结果，不外推为全体阵风结论。",
      samplingNote: "连续间距与跟踪误差基于 0.1s 时间网格的成对采样，工程实施前需另行专业验证。",
    },
    robustConclusions: {
      peakWindMagnitude_mps: round(robust.windMagnitude),
      peakWindRate_mps2: round(robust.windRate),
      crossFleetWindDifference_mps: round(robust.crossFleetDelta),
      hoverThrustNeeded_mps2: round(robust.hoverThrustNeeded),
      hoverTiltNeeded_deg: round(robust.hoverTiltNeeded),
      hoverThrustMargin_mps2: round(robust.hoverThrustMargin),
      hoverTiltMargin_deg: round(robust.hoverTiltMargin),
      hoverFeasibleForEveryAllowedGust: robust.hoverFeasible,
    },
    witnessRealization: {
      coefficients: witness.coefficients,
      compositeRisk: round(witness.risk),
      peakWindTime_s: round(witness.peakTime),
      withoutCompensation: metricsToJson(witness.open),
      withCompensation: metricsToJson(witness.closed),
    },
    worstControlMarginRealization: {
      coefficients: worstMargin.coefficients,
      minThrustMargin_mps2: round(worstMargin.minThrustMargin),
      minTiltMargin_deg: round(worstMargin.minTiltMargin),
    },
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = "wind-robustness-report.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function metricsToJson(m: WindAnalysis["witness"]["open"]) {
  return {
    maxGroupDrift_m: round(m.maxDrift),
    maxPatternDistortion_m: round(m.maxDistortion),
    maxTrackingError_m: round(m.maxTracking),
    minContinuousSpacing_m: round(m.minSpacing),
    minSpacingTime_s: round(m.minSpacingTime),
    minThrustMargin_mps2: round(m.minThrustMargin),
    minTiltMargin_deg: round(m.minTiltMargin),
    saturationAircraftFrames: m.saturationFrames,
    peakEncounteredWind_mps: round(m.peakWind),
  };
}

const round = (v: number) => Math.round(v * 1000) / 1000;
