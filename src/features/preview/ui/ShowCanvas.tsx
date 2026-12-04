import { useEffect, useRef } from "react";
import type { ShowPlan, Vec3 } from "../../../shared/document";
import { bezier } from "../../paths";
import { positionsAt } from "../model/positions";
import { project } from "../lib/projection";
import { distance } from "../../../shared/vector";
import {
  saturatedAt,
  windAt,
  windPositionsAt,
  type WindAnalysis,
  type WindPreviewMode,
} from "../../wind";

const MODE_LABEL: Record<WindPreviewMode, string> = {
  nominal: "标称编排 · 无风参考",
  compensation: "可行补偿 · 同一见证阵风下的闭环轨迹",
  witness: "风险见证 · 无补偿开环，暴露剪切收拢与漂移",
};

export function ShowCanvas({
  plan,
  time,
  top,
  trails,
  wind,
  windMode,
  showWind,
}: {
  plan: ShowPlan;
  time: number;
  top: boolean;
  trails: boolean;
  wind: WindAnalysis | null;
  windMode: WindPreviewMode;
  showWind: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    canvas.width = 900;
    canvas.height = 600;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#0e162c";
    context.fillRect(0, 0, 900, 600);
    for (let star = 0; star < 100; star++) {
      context.fillStyle = "rgba(199,214,255,.3)";
      context.fillRect((star * 127.7) % 900, (star * 79.3) % 450, 1, 1);
    }
    context.strokeStyle = "#293453";
    context.lineWidth = 1;
    for (let value = -80; value <= 80; value += 10) {
      const a = project({ x: value, y: -35, z: 0 }, top);
      const b = project({ x: value, y: 35, z: 0 }, top);
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.stroke();
    }
    if (trails)
      for (const leg of plan.legs)
        for (const path of leg.paths) {
          context.strokeStyle = "rgba(130,166,236,.10)";
          context.beginPath();
          for (let i = 0; i <= 20; i++) {
            const point = project(bezier(path, i / 20), top);
            if (i === 0) context.moveTo(point.x, point.y);
            else context.lineTo(point.x, point.y);
          }
          context.stroke();
        }

    const nominal = positionsAt(plan, time);
    const positions = wind ? windPositionsAt(wind, windMode, time) : nominal;
    const saturated =
      wind && windMode === "compensation" ? saturatedAt(wind, time) : positions.map(() => false);
    const showGhost = wind !== null && windMode !== "nominal";

    // 风矢量网格：在见证系数定义的同一可实现风场上取样
    if (showWind && wind) {
      const zMid = (wind.bbox.min.z + wind.bbox.max.z) / 2;
      const samples: Vec3[] = [];
      if (top) {
        for (let x = wind.bbox.min.x; x <= wind.bbox.max.x + 1; x += 12)
          for (let y = wind.bbox.min.y; y <= wind.bbox.max.y + 1; y += 12)
            samples.push({ x, y, z: zMid });
      } else {
        for (let x = wind.bbox.min.x; x <= wind.bbox.max.x + 1; x += 12)
          samples.push({ x, y: 0, z: zMid });
      }
      context.strokeStyle = "rgba(120,210,230,.55)";
      context.fillStyle = "rgba(120,210,230,.8)";
      context.lineWidth = 1.2;
      for (const s of samples) {
        const w = windAt(s, time, wind.config, wind.witness.coefficients);
        const from = project(s, top);
        const tip = project(
          top
            ? { x: s.x + w.x * 2.2, y: s.y + w.y * 2.2, z: s.z }
            : { x: s.x + w.x * 2.2, y: s.y, z: s.z + w.z * 2.2 },
          top,
        );
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(tip.x, tip.y);
        context.stroke();
        context.beginPath();
        context.arc(tip.x, tip.y, 1.6, 0, Math.PI * 2);
        context.fill();
      }
    }

    // 标称虚影：与受风轨迹同一帧对照，直观看出整组平移与剪切形变
    if (showGhost)
      nominal.forEach((point) => {
        const p = project(point, top);
        context.strokeStyle = "rgba(200,210,240,.45)";
        context.setLineDash([3, 4]);
        context.beginPath();
        context.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
        context.stroke();
        context.setLineDash([]);
      });

    // 见证模式下标注当前帧最近机对（跨风切变收拢的可视化）
    if (wind && windMode === "witness") {
      let best = Infinity;
      let pair: [number, number] = [0, 1];
      for (let i = 0; i < positions.length; i++)
        for (let j = i + 1; j < positions.length; j++) {
          const d = distance(positions[i], positions[j]);
          if (d < best) {
            best = d;
            pair = [i, j];
          }
        }
      const a = project(positions[pair[0]], top);
      const b = project(positions[pair[1]], top);
      context.strokeStyle = "rgba(255,120,100,.9)";
      context.lineWidth = 1.6;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.stroke();
    }

    // 误差连线：补偿模式下标出与标称位置的偏差
    if (wind && windMode === "compensation")
      positions.forEach((point, i) => {
        if (distance(point, nominal[i]) < 0.35) return;
        const a = project(point, top);
        const b = project(nominal[i], top);
        context.strokeStyle = "rgba(180,255,200,.35)";
        context.setLineDash([2, 3]);
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
        context.setLineDash([]);
      });

    positions.forEach((position, drone) => {
      const point = project(position, top);
      const hue = 190 + (drone / plan.count) * 125;
      const halo = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, 10);
      const isSat = saturated[drone];
      halo.addColorStop(0, isSat ? "hsla(10,100%,70%,.9)" : `hsla(${hue},100%,80%,.8)`);
      halo.addColorStop(1, isSat ? "hsla(10,100%,70%,0)" : `hsla(${hue},100%,80%,0)`);
      context.fillStyle = halo;
      context.fillRect(point.x - 10, point.y - 10, 20, 20);
      context.fillStyle = isSat ? "#ffb4a6" : "#e3efff";
      context.beginPath();
      context.arc(point.x, point.y, 2.7, 0, Math.PI * 2);
      context.fill();
    });

    // 模式图例
    context.font = "11px 'IBM Plex Mono', monospace";
    context.fillStyle = "rgba(190,205,240,.85)";
    context.fillText(MODE_LABEL[windMode], 16, 584);
  }, [plan, time, top, trails, wind, windMode, showWind]);
  return <canvas ref={ref} aria-label="无人机演出预览" />;
}
