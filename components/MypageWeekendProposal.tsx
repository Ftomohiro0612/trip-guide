import Link from "next/link";
import WeekendSendButton from "@/components/WeekendSendButton";
import { getEventById } from "@/lib/events";
import { getFacilityBySlug } from "@/lib/facilities";
import { firstSentence } from "@/lib/soudan/compare";
import type { WeekendPick } from "@/lib/weekend-proposal";

function weekendDay(date: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "numeric", day: "numeric", weekday: "short", timeZone: "Asia/Tokyo",
  }).format(new Date(`${date}T00:00:00+09:00`));
}

/** 何ができるか: イベントは概要の最初の1文、施設は正本の things_to_do 先頭2件(原文のまま) */
function doingOf({ kind, reference }: WeekendPick): string[] {
  if (kind === "event") {
    const sentence = firstSentence(getEventById(reference)?.summary);
    return sentence ? [sentence] : [];
  }
  return (getFacilityBySlug(reference)?.things_to_do ?? []).slice(0, 2);
}

function rowsOf(pick: WeekendPick) {
  const { kind, facts, dates, participation, reservation } = pick;
  return {
    when: kind === "facility" ? "常設の施設（営業日は公式で確認）" : dates.map(weekendDay).join("・"),
    price: facts.price ?? "公式で確認",
    reservation: facts.reservation?.startsWith(reservation) ? facts.reservation : [reservation, facts.reservation].filter(Boolean).join(" · "),
    kids: participation.map(({ nickname, age, fits }) => `${nickname}${age === null ? "" : `（${age}歳）`} ${fits ? "年齢OK" : "公式で確認"}`).join("、"),
  };
}

const rowLabels = [["when", "いつ"], ["price", "いくら"], ["reservation", "予約"], ["kids", "子ども"]] as const;

export default function MypageWeekendProposal({ hasArea, hasChildren, picks = [] }: {
  hasArea: boolean;
  hasChildren: boolean;
  picks?: readonly WeekendPick[];
}) {
  const linkClass = "inline-flex min-h-11 items-center font-bold text-brand underline underline-offset-4 focus-visible:outline-brand";
  const rows = picks.map(rowsOf);
  // 本命と予備で値が違う行は色を付けて、違いがひと目で分かるようにする
  const differs = (key: (typeof rowLabels)[number][0]) => rows.length > 1 && new Set(rows.map((row) => row[key])).size > 1;

  return (
    <section aria-labelledby="family-weekend-heading" data-mypage-section="weekend"
      className="space-y-3 rounded-[1.75rem] bg-sky-50/70 p-3 ring-1 ring-sky-200 sm:p-6 lg:col-span-2 lg:order-1">
      <h2 id="family-weekend-heading" className="px-1 text-xl font-black tracking-tight text-slate-950">わが家の今週末</h2>
      {!hasArea ? (
        <div className="px-1">
          <p className="text-sm text-slate-700">よく遊ぶ地域を選ぶと、週末のおでかけ候補を探せます。</p>
          <Link href="/mypage/settings#recommendation-prefectures" className={linkClass}>地域を設定する</Link>
        </div>
      ) : !hasChildren ? (
        <div className="px-1">
          <p className="text-sm text-slate-700">子どものプロフィールを追加すると、年齢に合う候補を探せます。</p>
          <Link href="/mypage/children" className={linkClass}>子どもを登録する</Link>
        </div>
      ) : picks.length === 0 ? (
        <p className="px-1 text-sm text-slate-700">設定した地域で今週末の候補が見つかりませんでした。</p>
      ) : (
        <>
          <div className={`grid gap-2 sm:gap-3 ${picks.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
            {picks.map((pick, index) => {
              const { kind, reference, facts } = pick;
              const doing = doingOf(pick);
              return (
                <article key={`${kind}:${reference}`} aria-labelledby={`family-weekend-pick-${index}`}
                  className="flex min-w-0 flex-col gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-sky-200 sm:p-4">
                  <div>
                    <p className={`inline-block rounded-full px-2 py-0.5 text-xs font-black ${index === 0 ? "bg-brand text-white" : "bg-sky-100 text-sky-800"}`}>{index === 0 ? "本命" : "予備"}</p>
                    <h3 id={`family-weekend-pick-${index}`} className="mt-1.5 break-words text-base font-bold leading-snug text-slate-950">{facts.title}</h3>
                    <p className="break-words text-xs text-slate-600">
                      {[facts.prefecture_label, kind === "event" ? facts.venue_name : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {doing.length > 0 && <ul className="list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-slate-700">{doing.map((text) => <li key={text} className="break-words">{text}</li>)}</ul>}
                  <dl className="space-y-1.5 text-xs leading-relaxed text-slate-700">
                    {rowLabels.map(([key, label]) => (
                      <div key={key} className={differs(key) ? "-mx-1 rounded-md bg-amber-50 px-1" : undefined}>
                        <dt className="font-bold text-slate-900">{label}</dt>
                        <dd className="break-words">{rows[index][key]}</dd>
                      </div>
                    ))}
                  </dl>
                  {facts.official_url && <a href={facts.official_url} aria-label={`${facts.title}の公式サイト`}
                    target="_blank" rel="noopener noreferrer" className="mt-auto text-xs font-bold text-brand underline">公式サイト ↗</a>}
                </article>
              );
            })}
          </div>
          {picks.length > 1 && <p className="px-1 text-xs text-slate-500"><span className="rounded bg-amber-50 px-1">色の付いた行</span>が本命と予備で違うところです。</p>}
          <WeekendSendButton picks={picks.map(({ kind, reference }) => ({ kind, reference }))} />
        </>
      )}
    </section>
  );
}
