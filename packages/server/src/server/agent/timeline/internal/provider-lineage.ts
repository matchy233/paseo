import type { ProjectedTimelineRow } from "../../timeline-projection.js";

/**
 * Where the history of the active provider session begins. A provider switch that resumed the
 * source's own session natively carries the earlier segment along, so its history starts where
 * that segment's session started.
 */
export function providerLineageStartSeq(
  rows: readonly ProjectedTimelineRow[],
  activeSegmentStartSeq: number,
): number {
  const markers = rows.filter(
    (row) => row.item.type === "provider_switch" && row.seqStart <= activeSegmentStartSeq,
  );
  let start = activeSegmentStartSeq;
  for (let index = markers.length - 1; index >= 0; index -= 1) {
    const marker = markers[index];
    if (marker.seqStart !== start) break;
    if (marker.item.type !== "provider_switch" || marker.item.handoffMode !== "native_resume") {
      break;
    }
    start = index > 0 ? markers[index - 1].seqStart : 0;
  }
  return start;
}
