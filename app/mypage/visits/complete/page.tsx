"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import FacilityCard from "@/components/FacilityCard";
import {
  TrackedAnotherVisitLink,
  VisitCompletionViewEvent,
} from "@/components/VisitCompletionAnalytics";
import {
  readVisitCompletion,
  storeVisitEdit,
  storeVisitPresetChildren,
  type VisitCompletionSession,
} from "@/lib/visit-flow-session";
import { loadVisitCompletion } from "./actions";

type LoadedCompletion = Extract<
  Awaited<ReturnType<typeof loadVisitCompletion>>,
  { status: "ok" }
>;

export default function VisitCompletePage() {
  const router = useRouter();
  const [context, setContext] = useState<VisitCompletionSession | null>(null);
  const [data, setData] = useState<LoadedCompletion | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const stored = readVisitCompletion();
    if (!stored) {
      queueMicrotask(() => setFailed(true));
      return;
    }
    queueMicrotask(() => setContext(stored));
    loadVisitCompletion(stored.visitId, stored.batchIds ?? []).then((result) => {
      if (result.status === "unauthenticated") {
        router.replace(`/auth/login?redirectTo=${encodeURIComponent("/mypage/visits/complete")}`);
      } else if (result.status === "ok") {
        setData(result);
      } else {
        setFailed(true);
      }
    }).catch(() => setFailed(true));
  }, [router]);

  if (failed) {
    return (
      <main data-visit-memory-screen className="mx-auto max-w-lg px-4 py-16 text-center">
        <p className="text-sm text-slate-600">完了した記録を確認できませんでした。</p>
        <Link href="/mypage/visits" className="mt-6 inline-flex font-bold text-brand underline">
          おでかけ履歴を見る
        </Link>
      </main>
    );
  }
  if (!context || !data) {
    return <main data-visit-memory-screen className="mx-auto max-w-lg px-4 py-16 text-center text-sm text-slate-500">記録を確認しています...</main>;
  }

  const visitsHref = data.children.length === 0 ? "/mypage/visits?no_child=1" : "/mypage/visits";
  const nextDraftId = data.remainingDraftIds[0];
  const createdCount = context.createdCount ?? data.memoryPreviews.length;
  const progress = data.children.map((child) => (
    <li key={child.id}>{child.nickname}の記録が{child.visitCount}件になりました。</li>
  ));

  return (
    <main data-visit-memory-screen className="fixed inset-0 z-[60] overflow-y-auto bg-[#fffaf3] px-4 py-5 text-center">
      <div className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center gap-5">
      <VisitCompletionViewEvent visitId={context.visitId} entryMethod={context.entryMethod} />
      <div>
        <p className="text-xs font-black tracking-[0.18em] text-amber-600">MEMORY COMPLETE</p>
        <h1 className="mt-1 text-2xl font-black text-slate-950">
          {createdCount === 0 ? "思い出に写真を追加しました" : createdCount === 1 ? "思い出が1枚できました" : `思い出が${createdCount}件できました`}
        </h1>
        <p className="mt-1 text-sm text-slate-500">家族でいつでも見返せます。</p>
      </div>

      {data.memoryPreviews.map((memory) => <MemoryCard key={memory.visitId} memory={memory} />)}

      <div className="space-y-1 text-sm text-slate-600">
        <p>これで家族{data.familyTotal}回目のおでかけです。</p>
        {progress.length > 0 && <ul>{progress}</ul>}
        {data.primaryCopy?.hint && <p className="text-xs">{data.primaryCopy.hint}</p>}
      </div>
      {data.nextFacility && <section className="w-full space-y-3 text-left">
        <h2 className="font-bold text-slate-800">次のおでかけ候補</h2>
        <FacilityCard facility={data.nextFacility} />
      </section>}

      <div className="w-full space-y-3">
        <Link
          href={`/mypage/memories?focus=${encodeURIComponent(context.visitId)}`}
          className="block w-full rounded-xl bg-slate-950 py-3.5 text-sm font-black text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950 focus-visible:ring-offset-2"
        >
          家族の思い出を縦送りで見る
        </Link>
        {nextDraftId ? (
          <Link
            href="/mypage/visits/edit"
            onClick={() => storeVisitEdit({ visitId: nextDraftId, batchIds: data.remainingDraftIds })}
            className="block w-full rounded-xl bg-brand py-3 text-sm font-bold text-white transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            次の下書きを仕上げる（残り{data.remainingDraftIds.length}件）
          </Link>
        ) : (
          <TrackedAnotherVisitLink
            href="/mypage/visits/new"
            visitId={context.visitId}
            entryMethod={context.entryMethod}
            onNavigate={() => storeVisitPresetChildren(data.children.map((child) => child.id))}
            className="block w-full rounded-xl bg-brand py-3 text-sm font-bold text-white transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          >
            もう1件記録する
          </TrackedAnotherVisitLink>
        )}
        <Link href={visitsHref} className="block w-full py-2 text-sm font-bold text-slate-500 underline underline-offset-4">
          地図・件数・記録データを見る
        </Link>
        {context.returnFacility && (
          <Link href={`/facilities/${context.returnFacility}`} className="block w-full rounded-xl border border-slate-200 bg-white py-3 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">
            施設ページへ戻る
          </Link>
        )}
      </div>

      <details className="w-full rounded-xl bg-slate-50 px-4 py-3 text-left text-sm text-slate-600">
        <summary className="cursor-pointer font-bold">今回の記録データ</summary>
        <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
          <p>これで家族{data.familyTotal}回目のおでかけです。</p>
          {progress.length > 0 && <ul>{progress}</ul>}
          {data.primaryCopy?.hint && <p className="text-xs leading-relaxed">{data.primaryCopy.hint}</p>}
        </div>
      </details>
      </div>
    </main>
  );
}

function MemoryCard({ memory }: { memory: LoadedCompletion["memoryPreviews"][number] }) {
  const strip = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const didSwipe = useRef(false);
  const [index, setIndex] = useState(0);
  const detailHref = `/mypage/visits/${memory.visitId}?from=complete`;
  const count = memory.photoUrls.length;
  function goTo(next: number) {
    const gallery = strip.current;
    const slide = Math.max(0, Math.min(next, count - 1));
    if (gallery) gallery.scrollTo({ left: gallery.clientWidth * slide, behavior: "smooth" });
  }
  return <article className="w-full overflow-hidden rounded-3xl bg-slate-900 text-left text-white shadow-lg">
    {count ? <>
      <div ref={strip} onScroll={(event) => {
        const gallery = event.currentTarget;
        if (gallery.clientWidth) setIndex(Math.round(gallery.scrollLeft / gallery.clientWidth));
      }} onPointerDown={() => { didSwipe.current = false; }}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          touchStart.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchCancel={() => { touchStart.current = null; }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          const end = event.changedTouches[0];
          touchStart.current = null;
          if (!start || !end || count < 2) return;
          const x = end.clientX - start.x;
          const y = end.clientY - start.y;
          if (Math.abs(x) < 48 || Math.abs(x) <= Math.abs(y)) return;
          didSwipe.current = true;
          goTo(index + (x < 0 ? 1 : -1));
        }}
        onClickCapture={(event) => {
          if (didSwipe.current && event.detail > 0) event.preventDefault();
        }}
        aria-label="思い出の写真" className="flex touch-pan-y touch-pinch-zoom snap-x snap-mandatory overflow-x-auto overscroll-x-contain bg-black [scrollbar-width:none]">
        {memory.photoUrls.map((url, photoIndex) => (
          <Link key={url} href={detailHref} prefetch={false}
            aria-label={`写真${photoIndex + 1}から${memory.facilityName}の記録を開く`}
            className="block h-[min(58dvh,28rem)] w-full shrink-0 snap-start overflow-hidden">
            {/* Signed private photos use the existing private delivery path. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`${memory.facilityName}の思い出 ${photoIndex + 1}`}
              draggable={false} className="block h-full w-full object-contain" />
          </Link>
        ))}
      </div>
      {count > 1 && <div className="flex items-center justify-between gap-3 px-4 py-2 text-xs">
        <button type="button" onClick={() => goTo(index - 1)} disabled={index === 0} className="rounded-lg px-3 py-2 disabled:opacity-40">前の写真</button>
        <p aria-live="polite">{index + 1} / {count}</p>
        <button type="button" onClick={() => goTo(index + 1)} disabled={index >= count - 1} className="rounded-lg px-3 py-2 disabled:opacity-40">次の写真</button>
      </div>}
    </> : <div className="h-28 bg-[radial-gradient(circle_at_20%_15%,#fed7aa_0%,transparent_42%),radial-gradient(circle_at_80%_30%,#bae6fd_0%,transparent_45%),linear-gradient(145deg,#0f172a_0%,#334155_48%,#14532d_100%)]" aria-hidden="true" />}
    <div className="space-y-2 px-5 pb-5 pt-3">
      <p className="text-xs font-bold text-slate-300">{memory.visitedOn}</p>
      <h2 className="text-xl font-black [overflow-wrap:anywhere]">
        <Link prefetch={false} href={detailHref}>{memory.facilityName}</Link>
      </h2>
      {memory.note && <blockquote className="border-l-2 border-amber-300 pl-3 text-sm leading-relaxed [overflow-wrap:anywhere]">「{memory.note}」</blockquote>}
      {memory.revisit && <p className="text-sm font-bold text-amber-200">♡ {memory.revisit}</p>}
    </div>
  </article>;
}
