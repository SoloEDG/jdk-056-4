import type { ShowPlan } from "../../../shared/document";
import { downloadPlan } from "../lib/download";
import type { WindPreviewMode } from "../../wind";

export function PreviewPanel({
  plan,
  top,
  setTop,
  trails,
  setTrails,
  windMode,
  setWindMode,
  showWind,
  setShowWind,
}: {
  plan: ShowPlan;
  top: boolean;
  setTop: (value: boolean) => void;
  trails: boolean;
  setTrails: (value: boolean) => void;
  windMode: WindPreviewMode;
  setWindMode: (mode: WindPreviewMode) => void;
  showWind: boolean;
  setShowWind: (value: boolean) => void;
}) {
  return (
    <div className="preview-toolbar">
      <div className="segmented wind-segmented">
        <button aria-pressed={windMode === "nominal"} onClick={() => setWindMode("nominal")}>
          标称编排
        </button>
        <button
          aria-pressed={windMode === "compensation"}
          onClick={() => setWindMode("compensation")}
        >
          可行补偿
        </button>
        <button aria-pressed={windMode === "witness"} onClick={() => setWindMode("witness")}>
          风险见证
        </button>
      </div>
      <div className="segmented">
        <button aria-pressed={!top} onClick={() => setTop(false)}>
          观众视角
        </button>
        <button aria-pressed={top} onClick={() => setTop(true)}>
          俯视平面
        </button>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={showWind}
          onChange={(event) => setShowWind(event.target.checked)}
        />
        风矢量
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={trails}
          onChange={(event) => setTrails(event.target.checked)}
        />
        显示路径
      </label>
      <button onClick={() => downloadPlan(plan)}>下载编排</button>
    </div>
  );
}
