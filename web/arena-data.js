// Dec 14 study. Baseline credit and spend from experiments-pages.csv, joined to
// the recorded latency by page, model and reply digest. No raw replies in this fixture.
import replay from "./arena-replay.json" with { type: "json" };

// Each page and the final weighted scores follow the same four-model order.
// The explorer's URL uses index + 2 for each pane to preserve old links.
export const archive = {
  models: replay.models,
  overall: replay.overall,
  pages: replay.pages.map(({ id, rows }) => ({
    id,
    rows: rows.map(([score, latency_ms, estimated_usd, status]) => ({
      score, latency_ms, estimated_usd, status,
    })),
  })),
};
