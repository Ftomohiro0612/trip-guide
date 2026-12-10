"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AlbumChildReaction,
  AlbumLikesRow,
  AlbumMoment,
  AlbumPage,
  AlbumScene,
  AlbumStats,
  FamilyAlbum,
} from "@/lib/family-album";

// 写真は既存の署名付きURL(非公開バケット)/サイト内のサンプル画像をそのまま使う。
/* eslint-disable @next/next/no-img-element */

const PAPER = "bg-[#fbf6ee]";

function Photo({
  urls,
  alt,
  eager,
  className = "",
}: {
  urls: string[];
  alt: string;
  eager: boolean;
  className?: string;
}) {
  const [active, setActive] = useState(0);
  if (urls.length === 0) return null;
  return (
    <figure className={`relative rounded-[1.25rem] bg-white p-2 shadow-[0_10px_30px_-12px_rgba(120,72,20,0.45)] ${className}`}>
      <img
        src={urls[active]}
        alt={alt}
        className="aspect-[4/3] w-full rounded-2xl object-cover"
        loading={eager ? "eager" : "lazy"}
      />
      {urls.length > 1 && (
        <div className="mt-2 flex gap-2" role="group" aria-label="写真を選ぶ">
          {urls.map((url, index) => (
            <button
              key={`${url}-${index}`}
              type="button"
              onClick={() => setActive(index)}
              aria-label={`${index + 1}枚目の写真`}
              aria-pressed={active === index}
              className={`h-12 w-12 overflow-hidden rounded-lg transition ${
                active === index ? "ring-2 ring-amber-500" : "opacity-60"
              }`}
            >
              <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </figure>
  );
}

/** 写真の無い日のための紙面(場所の名前を大きく) */
function NoPhotoCard({ moment }: { moment: AlbumMoment }) {
  return (
    <div className="rounded-[1.25rem] border-2 border-dashed border-amber-300/80 bg-white/70 px-5 py-12 text-center">
      <p className="text-base font-black tracking-widest text-amber-700">
        {moment.dateLabel}
      </p>
      <h2 className="mt-2 text-[1.7rem] font-black leading-snug text-stone-800 [overflow-wrap:anywhere]">
        {moment.facilityName}
      </h2>
      {moment.placeLabel && (
        <p className="mt-1 text-sm text-stone-500">{moment.placeLabel}</p>
      )}
    </div>
  );
}

function ReactionList({ reactions }: { reactions: AlbumChildReaction[] }) {
  const rows = reactions.filter((row) => row.satisfaction || row.tags.length > 0);
  if (rows.length === 0) return null;
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.nickname} className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="font-black text-stone-800">{row.nickname}</span>
          {row.satisfaction && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
              {row.satisfaction}
            </span>
          )}
          {row.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-stone-600 ring-1 ring-stone-200"
            >
              #{tag}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

function Quotes({ moment }: { moment: AlbumMoment }) {
  return (
    <>
      {moment.parentMemo && (
        <blockquote className="rounded-2xl bg-white/80 px-4 py-3 text-[15px] leading-relaxed text-stone-800 [overflow-wrap:anywhere]">
          <p className="mb-1 text-[11px] font-bold text-stone-400">メモ</p>
          「{moment.parentMemo}」
        </blockquote>
      )}
      {moment.diaries.map((diary) => (
        <blockquote
          key={diary.nickname}
          className="rounded-2xl bg-sky-50 px-4 py-3 text-[15px] leading-relaxed text-stone-800 [overflow-wrap:anywhere]"
        >
          <p className="mb-1 text-[11px] font-bold text-sky-600">{diary.nickname}の日記</p>
          「{diary.text}」
        </blockquote>
      ))}
    </>
  );
}

function SceneView({
  scene,
  eager,
  demo,
  pageNumber,
}: {
  scene: AlbumScene;
  eager: boolean;
  demo: boolean;
  pageNumber: number;
}) {
  const moment = scene.moment;
  return (
    <div className="space-y-4">
      <div>
        <p className="inline-block rounded-full bg-amber-500 px-3 py-1 text-xs font-black text-white">
          {scene.title}
        </p>
      </div>
      {moment.photoUrls.length > 0 ? (
        <>
          <Photo urls={moment.photoUrls} alt={`${moment.facilityName}の写真`} eager={eager} />
          <div>
            <p className="text-sm font-bold text-amber-700">{moment.dateLabel}</p>
            <h2 className="mt-0.5 text-2xl font-black leading-tight text-stone-900 [overflow-wrap:anywhere]">
              {moment.facilityName}
            </h2>
            {moment.placeLabel && <p className="mt-0.5 text-sm text-stone-500">{moment.placeLabel}</p>}
          </div>
        </>
      ) : (
        <NoPhotoCard moment={moment} />
      )}
      {scene.fact && (
        <p className="border-l-4 border-amber-400 pl-3 text-base font-bold leading-relaxed text-stone-800">
          {scene.fact}
        </p>
      )}
      {scene.revisitDates && (
        <ol className="flex flex-wrap gap-2">
          {scene.revisitDates.map((date, index) => (
            <li
              key={`${date}-${index}`}
              className="rounded-full bg-white px-3 py-1 text-xs font-bold text-stone-700 ring-1 ring-amber-200"
            >
              {index + 1}回目 {date}
            </li>
          ))}
        </ol>
      )}
      {moment.eventTitle && scene.kind !== "event" && (
        <p className="text-sm text-stone-600">イベント: {moment.eventTitle}</p>
      )}
      <ReactionList reactions={moment.reactions} />
      <Quotes moment={moment} />
      {!demo && (
        <Link
          href={`/mypage/visits/${moment.visitId}?from=album&p=${pageNumber}`}
          className="inline-block text-xs font-bold text-stone-500 underline underline-offset-4"
        >
          この日の記録を見る
        </Link>
      )}
    </div>
  );
}

function MonthView({
  month,
  moments,
  onOpen,
}: {
  month: number;
  moments: AlbumMoment[];
  onOpen: (moment: AlbumMoment) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-bold tracking-widest text-amber-700/80">ほかのおでかけ</p>
        <h2 className="mt-1 text-3xl font-black text-stone-900">{month > 0 ? `${month}月` : "日付なし"}</h2>
      </div>
      <ul className="space-y-3">
        {moments.map((moment) => {
          const body = (
            <div className="flex gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-amber-100">
              {moment.photoUrls[0] ? (
                <img
                  src={moment.photoUrls[0]}
                  alt=""
                  className="h-20 w-20 shrink-0 rounded-xl object-cover"
                  loading="lazy"
                />
              ) : (
                <div
                  className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-2xl"
                  aria-hidden="true"
                >
                  📍
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-amber-700">{moment.dateLabel}</p>
                <p className="font-black leading-snug text-stone-900 [overflow-wrap:anywhere]">
                  {moment.facilityName}
                </p>
                {moment.placeLabel && <p className="text-xs text-stone-500">{moment.placeLabel}</p>}
                <div className="mt-1 flex flex-wrap gap-1">
                  {moment.reactions
                    .filter((row) => row.satisfaction)
                    .map((row) => (
                      <span key={row.nickname} className="text-[11px] font-bold text-stone-600">
                        {row.nickname}:{row.satisfaction}
                      </span>
                    ))}
                </div>
                {moment.parentMemo && (
                  <p className="mt-1 line-clamp-2 text-xs text-stone-600">「{moment.parentMemo}」</p>
                )}
              </div>
            </div>
          );
          return (
            <li key={moment.visitId}>
              <button
                type="button"
                onClick={() => onOpen(moment)}
                className="block w-full text-left"
                aria-label={`${moment.dateLabel} ${moment.facilityName}をひらく`}
              >
                {body}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LikesView({ rows }: { rows: AlbumLikesRow[] }) {
  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-bold tracking-widest text-amber-700/80">記録に残ったこと</p>
        <h2 className="mt-1 text-2xl font-black text-stone-900">よくつけたタグ</h2>
      </div>
      {rows.map((row) => (
        <div key={row.nickname} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-amber-100">
          <h3 className="text-xl font-black text-stone-900">{row.nickname}</h3>
          <p className="mt-1 text-sm text-stone-600">
            おでかけ {row.outings}回
            {row.lovedCount > 0 && <> ・「大満足」{row.lovedCount}回</>}
          </p>
          {row.topTags.length > 0 && (
            <ol className="mt-3 space-y-2">
              {row.topTags.map((tag, index) => (
                <li key={tag.label} className="flex items-center gap-3">
                  <span className="w-5 text-center text-sm font-black text-amber-600">{index + 1}</span>
                  <span className="flex-1 font-bold text-stone-800">#{tag.label}</span>
                  <span className="text-sm tabular-nums text-stone-500">{tag.count}回</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
    </div>
  );
}

function StatsGrid({ stats }: { stats: AlbumStats }) {
  const items = [
    { label: "おでかけ", value: `${stats.outings}回` },
    { label: "場所", value: `${stats.places}か所` },
    ...(stats.photos > 0 ? [{ label: "写真", value: `${stats.photos}枚` }] : []),
  ];
  return (
    <dl className="grid grid-cols-3 gap-2">
      {items.map((item) => (
        <div key={item.label} className="rounded-2xl bg-white/85 px-2 py-3 text-center">
          <dt className="text-[11px] font-bold text-stone-500">{item.label}</dt>
          <dd className="mt-0.5 text-xl font-black tabular-nums text-stone-900">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CoverView({ page }: { page: Extract<AlbumPage, { kind: "cover" }> }) {
  return (
    <div className="flex min-h-full flex-col">
      {page.coverPhotoUrl ? (
        <div className="relative -mx-5 -mt-2 overflow-hidden rounded-b-[2rem]">
          <img src={page.coverPhotoUrl} alt="" className="h-[46dvh] w-full object-cover" loading="eager" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#fbf6ee] via-transparent to-transparent" />
        </div>
      ) : (
        <div className="-mx-5 -mt-2 h-[22dvh] rounded-b-[2rem] bg-[radial-gradient(circle_at_25%_30%,#fde68a_0%,transparent_45%),radial-gradient(circle_at_80%_60%,#fecaca_0%,transparent_40%),#fef3c7]" />
      )}
      <div className="mt-4 space-y-4">
        <p className="text-sm font-black tracking-[0.3em] text-amber-700">{page.year}</p>
        <h1 className="text-[clamp(1.75rem,8vw,2.4rem)] font-black leading-tight text-stone-900">
          わが家の
          <br />
          おでかけアルバム
        </h1>
        {page.childNames.length > 0 && (
          <p className="text-base font-bold text-stone-700">{page.childNames.join("・")}と</p>
        )}
        <StatsGrid stats={page.stats} />
        <p className="pt-2 text-center text-sm font-bold text-stone-500">
          左へスワイプしてめくる →
        </p>
      </div>
    </div>
  );
}

function ClosingView({ page, demo }: { page: Extract<AlbumPage, { kind: "closing" }>; demo: boolean }) {
  const { stats } = page;
  return (
    <div className="flex min-h-full flex-col justify-center space-y-5 py-6">
      <p className="text-sm font-black tracking-[0.3em] text-amber-700">{page.year}</p>
      <h2 className="text-3xl font-black leading-tight text-stone-900">この一年の記録</h2>
      <StatsGrid stats={stats} />
      <ul className="space-y-2 text-[15px] leading-relaxed text-stone-700">
        {stats.firstDateLabel && stats.lastDateLabel && stats.outings > 1 && (
          <li>
            最初の記録は{stats.firstDateLabel}、いちばん新しい記録は{stats.lastDateLabel}。
          </li>
        )}
        {stats.activeMonths > 1 && <li>{stats.activeMonths}か月に、おでかけの記録があります。</li>}
        {stats.busiestMonth && (
          <li>
            いちばん多かったのは{stats.busiestMonth.month}月({stats.busiestMonth.count}回)。
          </li>
        )}
      </ul>
      <div className="flex flex-col gap-3 pt-4">
        <Link
          href="/mypage/visits/new"
          className="rounded-full bg-amber-500 px-6 py-3 text-center text-sm font-black text-white"
        >
          おでかけを記録する
        </Link>
        <Link
          href={demo ? "/mypage/album" : "/mypage"}
          className="rounded-full bg-white px-6 py-3 text-center text-sm font-bold text-stone-700 ring-1 ring-stone-200"
        >
          {demo ? "わが家のアルバムを見る" : "マイページへ戻る"}
        </Link>
      </div>
    </div>
  );
}

function PageBody({
  page,
  index,
  demo,
  onOpen,
}: {
  page: AlbumPage;
  index: number;
  demo: boolean;
  onOpen: (moment: AlbumMoment) => void;
}) {
  switch (page.kind) {
    case "cover":
      return <CoverView page={page} />;
    case "scene":
      return <SceneView scene={page.scene} eager={index <= 1} demo={demo} pageNumber={index + 1} />;
    case "month":
      return <MonthView month={page.month} moments={page.moments} onOpen={onOpen} />;
    case "likes":
      return <LikesView rows={page.rows} />;
    case "closing":
      return <ClosingView page={page} demo={demo} />;
  }
}

export default function AlbumBook({ album, demo = false }: { album: FamilyAlbum; demo?: boolean }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [openMoment, setOpenMoment] = useState<AlbumMoment | null>(null);
  const total = album.pages.length;

  // 記録の詳細から戻ったときに同じページを開けるよう、ページ番号だけを URL の # に残す
  const restoredRef = useRef(false);
  useEffect(() => {
    // 開発時の二重実行でも、最初に読んだページ番号だけを使う
    if (restoredRef.current) return;
    const match = /^#p=(\d+)$/.exec(window.location.hash);
    if (!match || total === 0) {
      restoredRef.current = true;
      return;
    }
    const index = Math.max(0, Math.min(total - 1, Number(match[1]) - 1));
    // 画像や文字の読み込みで幅が決まるまで、少しずつ待ってから合わせる
    let tries = 0;
    let frame = 0;
    const apply = () => {
      const scroller = scrollerRef.current;
      if (scroller && scroller.clientWidth > 0) {
        scroller.scrollTo({ left: index * scroller.clientWidth, behavior: "instant" as ScrollBehavior });
        if (Math.round(scroller.scrollLeft / scroller.clientWidth) === index || tries > 30) {
          restoredRef.current = true;
          setActive(index);
          return;
        }
      }
      tries += 1;
      frame = window.setTimeout(apply, 50);
    };
    frame = window.setTimeout(apply, 0);
    return () => window.clearTimeout(frame);
  }, [total]);

  useEffect(() => {
    if (total === 0 || !restoredRef.current) return;
    window.history.replaceState(window.history.state, "", `#p=${active + 1}`);
  }, [active, total]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const goTo = useCallback(
    (index: number) => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const next = Math.max(0, Math.min(total - 1, index));
      scroller.scrollTo({ left: next * scroller.clientWidth, behavior: "smooth" });
    },
    [total],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (openMoment) {
        if (event.key === "Escape") setOpenMoment(null);
        return;
      }
      if (event.key === "ArrowRight") goTo(active + 1);
      if (event.key === "ArrowLeft") goTo(active - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, goTo, openMoment]);

  if (total === 0) {
    return (
      <main className={`mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-6 text-center ${PAPER}`}>
        <p className="text-sm font-black tracking-[0.3em] text-amber-700">{album.year}</p>
        <h1 className="mt-3 text-xl font-black text-stone-900">
          {album.year}年のおでかけ記録は、まだありません
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-500">
          おでかけを1件記録すると、その日からアルバムが始まります。
        </p>
        <Link
          href="/mypage/visits/new"
          className="mt-6 rounded-full bg-amber-500 px-6 py-3 text-sm font-black text-white"
        >
          おでかけを記録する
        </Link>
        <Link href="/mypage/album?demo=1" className="mt-4 text-xs font-bold text-stone-500 underline underline-offset-4">
          サンプルのアルバムを見る
        </Link>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 z-[60] h-[100dvh] bg-stone-200">
      <div className={`relative mx-auto flex h-full max-w-lg flex-col overflow-hidden ${PAPER} shadow-2xl`}>
        <header className="z-20 flex h-14 shrink-0 items-center justify-between px-4">
          <Link
            href="/mypage"
            className="rounded-full bg-white/80 px-3 py-1.5 text-sm font-bold text-stone-700 shadow-sm"
          >
            ← 閉じる
          </Link>
          {demo && (
            <span className="rounded-full bg-rose-100 px-2 py-1 text-[11px] font-black text-rose-700">
              サンプル(架空の家族)
            </span>
          )}
          <span className="min-w-12 text-right text-xs font-bold tabular-nums text-stone-500">
            {active + 1} / {total}
          </span>
        </header>
        <div className="mx-4 h-1 shrink-0 overflow-hidden rounded-full bg-amber-100" aria-hidden="true">
          <div
            className="h-full rounded-full bg-amber-500 transition-all"
            style={{ width: `${((active + 1) / total) * 100}%` }}
          />
        </div>

        <div
          ref={scrollerRef}
          onScroll={(event) => {
            const scroller = event.currentTarget;
            if (scroller.clientWidth === 0) return;
            const next = Math.round(scroller.scrollLeft / scroller.clientWidth);
            setActive(Math.max(0, Math.min(total - 1, next)));
          }}
          className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label={`${album.year}年 わが家のおでかけアルバム`}
        >
          {album.pages.map((page, index) => (
            <section
              key={page.key}
              className="h-full w-full shrink-0 snap-start snap-always overflow-y-auto overscroll-y-contain px-5 pb-24 pt-2"
              aria-label={`${index + 1}ページ目`}
            >
              <PageBody page={page} index={index} demo={demo} onOpen={setOpenMoment} />
            </section>
          ))}
        </div>

        {openMoment && (
          <div
            className={`absolute inset-0 z-40 flex flex-col ${PAPER}`}
            role="dialog"
            aria-modal="true"
            aria-label={`${openMoment.dateLabel} ${openMoment.facilityName}`}
          >
            <div className="flex h-14 shrink-0 items-center px-4">
              <button
                type="button"
                onClick={() => setOpenMoment(null)}
                className="rounded-full bg-white/80 px-3 py-1.5 text-sm font-bold text-stone-700 shadow-sm"
                autoFocus
              >
                ← アルバムに戻る
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-5 pb-10 pt-2">
              <SceneView
                scene={{ kind: "memo", title: "ほかのおでかけ", fact: "", moment: openMoment }}
                eager
                demo={demo}
                pageNumber={active + 1}
              />
            </div>
          </div>
        )}

        <nav
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-between px-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          aria-label="ページ送り"
        >
          <button
            type="button"
            onClick={() => goTo(active - 1)}
            disabled={active === 0}
            className="pointer-events-auto h-11 rounded-full bg-white/90 px-4 text-sm font-bold text-stone-700 shadow-md disabled:opacity-0"
          >
            ← まえ
          </button>
          <button
            type="button"
            onClick={() => goTo(active + 1)}
            disabled={active === total - 1}
            className="pointer-events-auto h-11 rounded-full bg-amber-500 px-5 text-sm font-black text-white shadow-md disabled:opacity-0"
          >
            つぎ →
          </button>
        </nav>
      </div>
    </main>
  );
}
