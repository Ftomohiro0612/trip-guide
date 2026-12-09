"use client";

import { useEffect, useMemo, useState } from "react";
import CompactEventCard from "@/components/CompactEventCard";
import { useWishlist } from "@/components/WishlistProvider";
import { createClient } from "@/lib/supabase/client";
import { CURRENT_LOCATION_EVENT_NAME, readMapLocation, requestCurrentLocation } from "@/lib/current-location-session";
import { nearestPrefecture, selectAreaEventPicks, type PrefectureCenter } from "@/lib/event-area-recommendations";
import type { EventDisplayView } from "@/lib/event-view-payload";

export default function AreaEventRecommendations({ views, today, centers }: {
  views: readonly EventDisplayView[];
  today: string;
  centers: readonly PrefectureCenter[];
}) {
  const { userId, loadState } = useWishlist();
  const [settings, setSettings] = useState<{ userId: string; areas: string[] } | null>(null);
  const [locationArea, setLocationArea] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!userId || loadState !== "ready") return;
    const controller = new AbortController();
    async function loadAreas(id: string) {
      const { data } = await createClient().from("mypage_recommendation_settings")
        .select("prefecture_ids").eq("user_id", id).abortSignal(controller.signal).maybeSingle();
      if (!controller.signal.aborted) {
        setSettings({ userId: id, areas: Array.isArray(data?.prefecture_ids) ? data.prefecture_ids : [] });
      }
    }
    void loadAreas(userId);
    return () => controller.abort();
  }, [userId, loadState]);

  useEffect(() => {
    function updateSharedArea() {
      const point = readMapLocation();
      if (point) setLocationArea(nearestPrefecture(point, centers));
    }
    updateSharedArea();
    window.addEventListener(CURRENT_LOCATION_EVENT_NAME, updateSharedArea);
    return () => window.removeEventListener(CURRENT_LOCATION_EVENT_NAME, updateSharedArea);
  }, [centers]);

  function locate() {
    if (!navigator.geolocation) {
      setNotice("このブラウザでは現在地を利用できません。");
      return;
    }
    setLocating(true);
    setNotice("");
    requestCurrentLocation(({ coords }) => {
      setLocationArea(nearestPrefecture([coords.latitude, coords.longitude], centers));
      setLocating(false);
    }, () => {
      setLocating(false);
      setNotice("現在地を取得できませんでした。");
    });
  }

  const selection = useMemo(() => {
    const profileAreas = loadState === "ready" && settings && settings.userId === userId ? settings.areas : [];
    return selectAreaEventPicks(views, today, locationArea ? [locationArea] : profileAreas);
  }, [views, today, locationArea, settings, userId, loadState]);

  if (!selection.picks.length) return null;
  const label = selection.localCount === 0 ? "全国のおすすめ"
    : selection.localCount === selection.picks.length ? "あなたの地域のおすすめ" : "あなたの地域と全国のおすすめ";

  return (
    <section aria-labelledby="child-events-heading-events" data-seasonal-panel="child-events" className="mb-6">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p aria-live="polite" className="text-xs font-bold leading-5 text-brand">{label}</p>
          <h2 id="child-events-heading-events" className="text-lg font-bold text-slate-900">
            子どもが喜ぶおすすめイベント
          </h2>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" onClick={locate} disabled={locating}
            className="min-h-11 rounded-full border border-slate-300 bg-white px-3 text-sm font-bold text-brand focus-visible:outline-brand">
            {locating ? "取得中…" : "現在地からえらぶ"}
          </button>
          <a href="#event-list-heading" className="text-sm font-bold text-brand hover:underline">すべて見る →</a>
        </div>
      </div>
      <p role="status" className="text-xs text-slate-600">{notice}</p>
      <div className="grid auto-cols-[min(85%,21rem)] grid-flow-col auto-rows-[13rem] snap-x gap-3 overflow-x-auto pb-2 sm:grid-flow-row sm:grid-cols-3 [&>a]:min-w-0 [&>a]:snap-start [&>a]:overflow-y-auto">
        {selection.picks.map(({ view, matchedTags }) => (
          <CompactEventCard key={view.event.id} view={view} appealTags={matchedTags} />
        ))}
      </div>
    </section>
  );
}
