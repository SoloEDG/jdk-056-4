import type { WindAnalysis, WindBasis, WindConfig } from "../model/windTypes";
import { downloadWindReport } from "../lib/downloadWindReport";
import type { ShowPlan } from "../../../shared/document";

function NumberField({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  return (
    <label>
      {label} <output>{value}{unit}</output>
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(clamp(+e.target.value, min, max))}
      />
    </label>
  );
}

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

export function WindPanel({
  config,
  change,
  analysis,
  plan,
  busy,
  seek,
}: {
  config: WindConfig;
  change: (next: WindConfig) => void;
  analysis: WindAnalysis | null;
  plan: ShowPlan;
  busy: boolean;
  seek?: (time: number) => void;
}) {
  function updateBasis(id: string, patch: Partial<WindBasis>) {
    change({
      ...config,
      bases: config.bases.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  }

  return (
    <section className="wind-panel">
      <h2>
        阵风鲁棒性
        <span className={busy ? "" : analysis?.robust.hoverFeasible ? "success" : "warning"}>
          {busy
            ? "重算中…"
            : analysis
              ? analysis.robust.hoverFeasible
                ? "全阵风悬停可行"
                : "存在不可抵阵风"
              : "分析中"}
        </span>
      </h2>

      <div className="wind-grid-2">
        <NumberField
          label="推力上限"
          value={config.thrustLimit}
          min={10}
          max={20}
          step={0.1}
          unit=" m/s²"
          onChange={(v) => change({ ...config, thrustLimit: v })}
        />
        <NumberField
          label="倾角上限"
          value={config.tiltLimitDeg}
          min={10}
          max={45}
          step={1}
          unit="°"
          onChange={(v) => change({ ...config, tiltLimitDeg: v })}
        />
        <NumberField
          label="阵风起点"
          value={config.gustStart}
          min={0}
          max={Math.ceil(plan.total)}
          step={0.5}
          unit=" s"
          onChange={(v) => change({ ...config, gustStart: v })}
        />
        <NumberField
          label="阵风持续"
          value={config.gustDuration}
          min={2}
          max={30}
          step={0.5}
          unit=" s"
          onChange={(v) => change({ ...config, gustDuration: v })}
        />
      </div>

      <h3>时空风场基函数 · 系数允许范围</h3>
      <div className="wind-bases">
        {config.bases.map((basis) => (
          <div key={basis.id} className="wind-basis">
            <div className="wind-basis-head">
              <span>{basis.label}</span>
              <span className="mono">
                [{basis.min}, {basis.max}] m/s
              </span>
            </div>
            <div className="wind-range">
              <label>
                下限
                <input
                  aria-label={basis.label + "下限"}
                  type="number"
                  min={-8}
                  max={0}
                  step={0.1}
                  value={basis.min}
                  onChange={(e) =>
                    updateBasis(basis.id, { min: Math.min(+e.target.value, basis.max) })
                  }
                />
              </label>
              <label>
                上限
                <input
                  aria-label={basis.label + "上限"}
                  type="number"
                  min={0}
                  max={8}
                  step={0.1}
                  value={basis.max}
                  onChange={(e) =>
                    updateBasis(basis.id, { max: Math.max(+e.target.value, basis.min) })
                  }
                />
              </label>
            </div>
          </div>
        ))}
      </div>

      {analysis && (
        <>
          <h3>对全部允许阵风成立的结论</h3>
          <dl className="wind-robust">
            <div>
              <dt>编队区风速峰值界</dt>
              <dd>{analysis.robust.windMagnitude.toFixed(2)} m/s</dd>
            </div>
            <div>
              <dt>风速变化率峰值界</dt>
              <dd>{analysis.robust.windRate.toFixed(2)} m/s²</dd>
            </div>
            <div>
              <dt>跨机最大风差（剪切）</dt>
              <dd>{analysis.robust.crossFleetDelta.toFixed(2)} m/s</dd>
            </div>
            <div>
              <dt>悬停抵风需推力 / 余量</dt>
              <dd>
                {analysis.robust.hoverThrustNeeded.toFixed(2)} /{" "}
                <span className={analysis.robust.hoverThrustMargin >= 0 ? "success" : "warning"}>
                  {analysis.robust.hoverThrustMargin.toFixed(2)}
                </span>{" "}
                m/s²
              </dd>
            </div>
            <div>
              <dt>悬停抵风需倾角 / 余量</dt>
              <dd>
                {analysis.robust.hoverTiltNeeded.toFixed(1)} /{" "}
                <span className={analysis.robust.hoverTiltMargin >= 0 ? "success" : "warning"}>
                  {analysis.robust.hoverTiltMargin.toFixed(1)}
                </span>{" "}
                °
              </dd>
            </div>
          </dl>

          <h3>
            最大风险见证风场（单条可实现实现）
            {seek && (
              <button
                className="subtle"
                onClick={() => seek(analysis.witness.peakTime)}
                title="跳转到该见证风场的风速峰值时刻"
              >
                跳到峰值 {analysis.witness.peakTime.toFixed(1)}s
              </button>
            )}
          </h3>
          <dl className="wind-witness">
            <div>
              <dt>无补偿 · 整组漂移峰值</dt>
              <dd>{analysis.witness.open.maxDrift.toFixed(2)} m</dd>
            </div>
            <div>
              <dt>无补偿 · 图案形变峰值</dt>
              <dd className="warning">{analysis.witness.open.maxDistortion.toFixed(2)} m</dd>
            </div>
            <div>
              <dt>无补偿 · 连续最小间距</dt>
              <dd>{analysis.witness.open.minSpacing.toFixed(2)} m</dd>
            </div>
            <div>
              <dt>补偿后 · 跟踪误差峰值</dt>
              <dd className="success">{analysis.witness.closed.maxTracking.toFixed(2)} m</dd>
            </div>
            <div>
              <dt>补偿后 · 连续最小间距</dt>
              <dd>{analysis.witness.closed.minSpacing.toFixed(2)} m</dd>
            </div>
            <div>
              <dt>补偿后 · 推力 / 倾角余量</dt>
              <dd>
                <span className={analysis.witness.closed.minThrustMargin >= 0 ? "success" : "warning"}>
                  {analysis.witness.closed.minThrustMargin.toFixed(2)}
                </span>{" "}
                /{" "}
                <span className={analysis.witness.closed.minTiltMargin >= 0 ? "success" : "warning"}>
                  {analysis.witness.closed.minTiltMargin.toFixed(1)}°
                </span>
              </dd>
            </div>
            <div>
              <dt>饱和飞机-帧 / 风险分</dt>
              <dd>
                {analysis.witness.closed.saturationFrames} / {analysis.witness.risk.toFixed(2)}
              </dd>
            </div>
          </dl>

          <button className="primary full" onClick={() => downloadWindReport(analysis, plan)}>
            下载风场鲁棒性报告
          </button>
          <p>
            报告区分“对全部允许阵风成立”的解析界与“单条见证实现”的仿真值；调整图形位置后时序与风场取样会一同重算。
          </p>
        </>
      )}
    </section>
  );
}
