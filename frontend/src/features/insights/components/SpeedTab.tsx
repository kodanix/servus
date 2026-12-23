import { useAdvancedFeatures } from "../../../shared/lib/advancedFeatures";
import { BenchmarkPanel } from "../../workspace/BenchmarkPanel";
import { HardwareBenchmark } from "../HardwareBenchmark";
import type { InsightsPageController } from "../useInsightsController";

/** The plain speed test. Expert options add the comparison and the raw computer score. */
export function SpeedTab({
  hardware,
  refresh,
}: Pick<InsightsPageController, "hardware" | "refresh">) {
  const advanced = useAdvancedFeatures();
  return (
    <>
      <BenchmarkPanel />
      {advanced && hardware && (
        <HardwareBenchmark hardware={hardware} onRefresh={refresh} />
      )}
    </>
  );
}
