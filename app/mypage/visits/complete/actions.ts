"use server";

import { facilitiesData as facilitiesJson } from "@memorip/runtime-canon";
import {
  buildCompletionSummary,
  childProgressCopy,
  type CompletionChild,
  type CompletionVisit,
} from "@/lib/visit-completion";
import { createClient } from "@/lib/supabase/server";
import { familyRevisitLabels, visitLabel } from "@/lib/visit-labels";
import { visibleFacilities } from "@/lib/facilities";
import { nextVisitCandidate } from "@/lib/visit-next-candidate";

type FacilitySource = {
  slug: string;
  category: string;
  latitude?: number | null;
  longitude?: number | null;
};

type VisitRow = {
  id: string;
  status: string;
  facility_slug: string;
  facility_name: string;
  visited_on: string | null;
  family_revisit: string | null;
  parent_memo: string | null;
  visit_children: { child_id: string }[] | null;
};

const facilities = (facilitiesJson as { facilities?: FacilitySource[] }).facilities ?? [];
const facilityBySlug = new Map(facilities.map((facility) => [facility.slug, facility]));

export async function loadVisitCompletion(visitId: string, batchIds: string[]) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "unauthenticated" as const };

  const safeBatchIds = Array.from(new Set(batchIds))
    .filter((id) => id !== visitId && /^[0-9a-f-]{36}$/i.test(id))
    .slice(0, 10);
  const [visitResult, childrenResult] = await Promise.all([
    supabase
      .from("visits")
      .select(
        "id, status, facility_slug, facility_name, visited_on, family_revisit, parent_memo, visit_children(child_id)",
      )
      .eq("user_id", user.id),
    supabase
      .from("children")
      .select("id, nickname, sort_order")
      .eq("user_id", user.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);

  if (visitResult.error || childrenResult.error) {
    return { status: "error" as const };
  }

  const allVisitRows = (visitResult.data ?? []) as VisitRow[];
  const visitRows = allVisitRows.filter((visit) => visit.status === "published");
  const visits: CompletionVisit[] = visitRows.map((visit) => ({
      id: visit.id,
      facilitySlug: visit.facility_slug,
      childIds: (visit.visit_children ?? []).map((link) => link.child_id),
    }));
  const currentVisit = visits.find((visit) => visit.id === visitId);
  const currentVisitRow = visitRows.find((visit) => visit.id === visitId);
  if (!currentVisit || !currentVisitRow) return { status: "not_found" as const };

  const visitById = new Map(visitRows.map((visit) => [visit.id, visit]));
  const memoryVisits = [visitId, ...safeBatchIds].flatMap((id) => {
    const visit = visitById.get(id);
    return visit ? [visit] : [];
  });

  const children: CompletionChild[] = (childrenResult.data ?? []).map((child) => ({
    id: child.id,
    nickname: child.nickname,
    sortOrder: child.sort_order ?? 0,
  }));
  const summary = buildCompletionSummary({
    currentVisitId: visitId,
    batchVisitIds: safeBatchIds,
    children,
    visits,
    categoryForSlug: (slug) =>
      slug.startsWith("manual-") ? "その他" : facilityBySlug.get(slug)?.category ?? "その他",
  });
  const displayChild =
    summary.primaryChild ?? (summary.children.length === 1 ? summary.children[0] : null);
  const facility = facilityBySlug.get(currentVisit.facilitySlug);
  const nextFacility = nextVisitCandidate(visibleFacilities, currentVisit.facilitySlug, displayChild?.id ?? null,
    allVisitRows.map((visit) => ({ facilitySlug: visit.facility_slug, childIds: (visit.visit_children ?? []).map((link) => link.child_id) })));
  const remainingDraftIds = safeBatchIds.filter((id) =>
    allVisitRows.some((visit) => visit.id === id && visit.status === "draft"),
  );
  const { data: photoRows } = await supabase
    .from("visit_photos")
    .select("visit_id, storage_path")
    .eq("user_id", user.id)
    .in("visit_id", memoryVisits.map((visit) => visit.id))
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  const photoPaths = (photoRows ?? []).map((photo) => photo.storage_path);
  const { data: signedPhotos } =
    photoPaths.length > 0
      ? await supabase.storage
          .from("visit-photos")
          .createSignedUrls(photoPaths, 60 * 60)
      : { data: [] };
  const signedPhotoUrlByPath = new Map(
    (signedPhotos ?? []).map((photo) => [photo.path, photo.signedUrl]),
  );
  return {
    status: "ok" as const,
    nextFacility,
    familyTotal: summary.familyTotal,
    children: summary.children.map(({ id, nickname, visitCount }) => ({
      id,
      nickname,
      visitCount,
    })),
    displayChildSlot: displayChild
      ? children.findIndex((child) => child.id === displayChild.id) + 1
      : null,
    primaryCopy: displayChild ? childProgressCopy(displayChild) : null,
    hasCoordinates: Boolean(facility?.latitude && facility?.longitude),
    remainingDraftIds,
    memoryPreviews: memoryVisits.map((visit) => {
      const revisit = visit.family_revisit ? visitLabel(familyRevisitLabels, visit.family_revisit) : null;
      return {
        visitId: visit.id,
        facilityName: visit.facility_name,
        visitedOn: visit.visited_on?.replaceAll("-", ".") ?? "日付未設定",
        note: visit.parent_memo?.trim() || null,
        revisit: revisit === "未記録" ? null : revisit,
        photoUrls: (photoRows ?? []).filter((photo) => photo.visit_id === visit.id)
          .map((photo) => signedPhotoUrlByPath.get(photo.storage_path))
          .filter((url): url is string => Boolean(url)),
      };
    }),
  };
}
