import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getFacilityBySlug } from "@/lib/facilities";
import {
  buildFamilyAlbum,
  visitSortKey,
  type AlbumHistoryInput,
  type AlbumVisitInput,
} from "@/lib/family-album";
import AlbumBook from "./AlbumBook";
import { demoAlbumInput } from "./demo";

export const metadata: Metadata = {
  title: "わが家のおでかけアルバム",
  robots: {
    index: false,
    follow: false,
    googleBot: { index: false, follow: false },
  },
  openGraph: null,
  twitter: null,
};

const DEFAULT_YEAR = 2026;
const PHOTOS_PER_VISIT = 3;
const ID_CHUNK = 100;

type VisitRow = {
  id: string;
  facility_slug: string | null;
  facility_name: string;
  visited_on: string | null;
  visited_year: number | null;
  visited_month: number | null;
  created_at: string | null;
  parent_memo: string | null;
  family_revisit: string | null;
  event_title_snapshot: string | null;
};

type HistoryRow = {
  id: string;
  facility_slug: string | null;
  visited_on: string | null;
  visited_year: number | null;
  visited_month: number | null;
};

type PhotoRow = {
  visit_id: string;
  storage_path: string | null;
  sort_order: number | null;
};

type TagRow = {
  reaction_tags: { label: string } | { label: string }[] | null;
};

type VisitChildRow = {
  visit_id: string;
  child_id: string;
  satisfaction: string | null;
  child_diary: string | null;
  children: { nickname: string } | { nickname: string }[] | null;
  visit_child_tags: TagRow[] | null;
};

function one<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

/** 施設データから「県＋市区町村」を出す(手入力の場所は null) */
function placeLabelOf(slug: string | null): string | null {
  if (!slug) return null;
  const facility = getFacilityBySlug(slug);
  if (!facility) return null;
  const prefecture = facility.prefecture ?? "";
  const address = facility.address ?? "";
  const rest = prefecture && address.startsWith(prefecture)
    ? address.slice(prefecture.length)
    : address;
  const municipality = /^(.+?[市区町村])/.exec(rest)?.[1] ?? "";
  // 住所の書き方が想定外(長すぎる)なら県だけにする
  if (municipality && municipality.length <= 10) return `${prefecture}${municipality}`;
  return prefecture || null;
}

function parseYear(value: string | undefined): number {
  const year = Number(value);
  if (Number.isInteger(year) && year >= 2015 && year <= 2100) return year;
  return DEFAULT_YEAR;
}

export default async function AlbumPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string; year?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/auth/login?redirectTo=${encodeURIComponent("/mypage/album")}`);
  }

  if (params.demo === "1") {
    const album = buildFamilyAlbum(demoAlbumInput());
    return <AlbumBook album={album} demo />;
  }

  const year = parseYear(params.year);

  const [{ data: childData }, { data: visitData }, { data: historyData }] =
    await Promise.all([
      supabase
        .from("children")
        .select("id, sort_order, created_at")
        .eq("user_id", user.id)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      supabase
        .from("visits")
        .select(
          "id, facility_slug, facility_name, visited_on, visited_year, visited_month, created_at, parent_memo, family_revisit, event_title_snapshot",
        )
        .eq("user_id", user.id)
        .eq("status", "published")
        .or(
          `and(visited_on.gte.${year}-01-01,visited_on.lte.${year}-12-31),and(visited_on.is.null,visited_year.eq.${year})`,
        )
        .order("visited_on", { ascending: true, nullsFirst: false })
        .limit(500),
      supabase
        .from("visits")
        .select("id, facility_slug, visited_on, visited_year, visited_month")
        .eq("user_id", user.id)
        .eq("status", "published")
        .limit(3000),
    ]);

  const visits = (visitData ?? []) as VisitRow[];
  const visitIds = visits.map((visit) => visit.id);

  const photoRows: PhotoRow[] = [];
  const childRows: VisitChildRow[] = [];
  for (const ids of chunk(visitIds, ID_CHUNK)) {
    const [{ data: photos }, { data: kids }] = await Promise.all([
      supabase
        .from("visit_photos")
        .select("visit_id, storage_path, sort_order")
        .in("visit_id", ids)
        .order("sort_order", { ascending: true }),
      supabase
        .from("visit_children")
        .select(
          "visit_id, child_id, satisfaction, child_diary, children(nickname), visit_child_tags(reaction_tags(label))",
        )
        .in("visit_id", ids),
    ]);
    photoRows.push(...((photos ?? []) as PhotoRow[]));
    childRows.push(...((kids ?? []) as VisitChildRow[]));
  }

  const photoPathsByVisit = new Map<string, string[]>();
  for (const photo of photoRows) {
    if (!photo.storage_path) continue;
    const current = photoPathsByVisit.get(photo.visit_id) ?? [];
    if (current.length >= PHOTOS_PER_VISIT) continue;
    current.push(photo.storage_path);
    photoPathsByVisit.set(photo.visit_id, current);
  }
  const photoPaths = Array.from(new Set(Array.from(photoPathsByVisit.values()).flat()));
  const photoUrlByPath = new Map<string, string>();
  for (const paths of chunk(photoPaths, 200)) {
    const { data: signed } = await supabase.storage
      .from("visit-photos")
      .createSignedUrls(paths, 60 * 60);
    for (const row of signed ?? []) {
      if (row.path && row.signedUrl) photoUrlByPath.set(row.path, row.signedUrl);
    }
  }

  const childrenByVisit = new Map<string, VisitChildRow[]>();
  for (const row of childRows) {
    childrenByVisit.set(row.visit_id, [...(childrenByVisit.get(row.visit_id) ?? []), row]);
  }
  const childOrder = ((childData ?? []) as { id: string }[]).map((child) => child.id);
  const orderOf = (id: string) => {
    const index = childOrder.indexOf(id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };

  const albumVisits: AlbumVisitInput[] = visits.map((visit) => ({
    id: visit.id,
    facilitySlug: visit.facility_slug ?? "",
    facilityName: visit.facility_name,
    placeLabel: placeLabelOf(visit.facility_slug),
    visitedOn: visit.visited_on,
    visitedYear: visit.visited_year,
    visitedMonth: visit.visited_month,
    createdAt: visit.created_at,
    parentMemo: visit.parent_memo,
    familyRevisit: visit.family_revisit,
    eventTitle: visit.event_title_snapshot,
    photoUrls: (photoPathsByVisit.get(visit.id) ?? [])
      .map((path) => photoUrlByPath.get(path))
      .filter((url): url is string => Boolean(url)),
    children: (childrenByVisit.get(visit.id) ?? [])
      .sort((a, b) => orderOf(a.child_id) - orderOf(b.child_id))
      .map((row) => ({
        childId: row.child_id,
        nickname: one(row.children)?.nickname ?? "子ども",
        satisfaction: row.satisfaction,
        diary: row.child_diary,
        tags: (row.visit_child_tags ?? [])
          .map((tag) => one(tag.reaction_tags)?.label ?? null)
          .filter((label): label is string => Boolean(label)),
      })),
  }));

  const history: AlbumHistoryInput[] = ((historyData ?? []) as HistoryRow[]).map((row) => ({
    id: row.id,
    facilitySlug: row.facility_slug ?? "",
    sortKey: visitSortKey({
      visitedOn: row.visited_on,
      visitedYear: row.visited_year,
      visitedMonth: row.visited_month,
    }),
  }));

  const album = buildFamilyAlbum({ year, visits: albumVisits, history, childOrder });
  return <AlbumBook album={album} />;
}
