import { analyzeWind } from "../lib/analyzeWind";
import type { WindConfig } from "../model/windTypes";
import type { ShowPlan } from "../../../shared/document";

export type WindRequest = { plan: ShowPlan; config: WindConfig; nonce: number };
export type WindResponse = { nonce: number; analysis: ReturnType<typeof analyzeWind> };

self.onmessage = (event: MessageEvent<WindRequest>) => {
  const { plan, config, nonce } = event.data;
  const analysis = analyzeWind(plan, config);
  const response: WindResponse = { nonce, analysis };
  (self as unknown as Worker).postMessage(response);
};
