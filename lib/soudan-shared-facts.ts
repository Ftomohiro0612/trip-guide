import { buildEventSnapshot, buildFacilitySnapshot } from "./soudan/snapshot";
import { firstSentence } from "./soudan/compare";
import type { CandidateSnapshot, ConsultationCandidate } from "./soudan/types";

export type SharedFacts = { snapshot: Partial<CandidateSnapshot>; address: string | null; mapUrl: string | null; fromSnapshot: boolean;
  /** 何ができるか: 施設は正本の things_to_do、イベントは概要の最初の1文(どちらも原文のまま) */
  doing: string[] };

/** Only resolve the requested record. Canon remains server-only and externalized. */
export async function getSharedFacts(candidate: ConsultationCandidate): Promise<SharedFacts> {
  let snapshot: Partial<CandidateSnapshot> = candidate.snapshot;
  let address: string | null = null;
  let fromSnapshot = true;
  let doing: string[] = [];
  if (candidate.kind === "facility" && candidate.facility_slug) {
    const { getFacilityBySlug, isFacilityVisible } = await import("./facilities");
    const facility = getFacilityBySlug(candidate.facility_slug);
    if (isFacilityVisible(facility)) { snapshot = buildFacilitySnapshot(facility); address = facility.address || null; fromSnapshot = false; doing = (facility.things_to_do ?? []).slice(0, 3); }
  } else if (candidate.kind === "event" && candidate.event_id) {
    const { getEventById, toEventView, getFacilityForEvent } = await import("./events");
    const event = getEventById(candidate.event_id);
    if (event && event.status !== "draft") {
      snapshot = buildEventSnapshot(toEventView(event));
      address = getFacilityForEvent(event)?.address || null;
      fromSnapshot = false;
      const summary = firstSentence(event.summary);
      doing = summary ? [summary] : [];
    }
  }
  return { snapshot, address, mapUrl: address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null, fromSnapshot, doing };
}
