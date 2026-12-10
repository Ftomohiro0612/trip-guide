import Link from "next/link";
import { addWeekendPicks } from "@/app/mypage/soudan/actions";
import SoudanAddButton from "@/components/SoudanAddButton";
import type { WeekendPick } from "@/lib/weekend-proposal";

function weekendDay(date: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "numeric", day: "numeric", weekday: "short", timeZone: "Asia/Tokyo",
  }).format(new Date(`${date}T00:00:00+09:00`));
}

export default function MypageWeekendProposal({ hasArea, hasChildren, picks = [] }: {
  hasArea: boolean;
  hasChildren: boolean;
  picks?: readonly WeekendPick[];
}) {
  const addPicks = addWeekendPicks.bind(null, picks.map(({ kind, reference }) => ({ kind, reference })));
  const linkClass = "inline-flex min-h-11 items-center font-bold text-brand underline underline-offset-4 focus-visible:outline-brand";

  return (
    <section aria-labelledby="family-weekend-heading" data-mypage-section="weekend"
      className="space-y-4 rounded-[1.75rem] bg-sky-50/70 p-4 ring-1 ring-sky-200 sm:p-6 lg:col-span-2 lg:order-1">
      <h2 id="family-weekend-heading" className="text-xl font-black tracking-tight text-slate-950">わが家の今週末</h2>
      {!hasArea ? (
        <div>
          <p className="text-sm text-slate-700">よく遊ぶ地域を選ぶと、週末のおでかけ候補を探せます。</p>
          <Link href="/mypage/settings#recommendation-prefectures" className={linkClass}>地域を設定する</Link>
        </div>
      ) : !hasChildren ? (
        <div>
          <p className="text-sm text-slate-700">子どものプロフィールを追加すると、年齢に合う候補を探せます。</p>
          <Link href="/mypage/children" className={linkClass}>子どもを登録する</Link>
        </div>
      ) : picks.length === 0 ? (
        <p className="text-sm text-slate-700">設定した地域で今週末の候補が見つかりませんでした。</p>
      ) : (
        <>
          <p className="text-sm text-slate-700">
            {picks.length === 2 ? "どちらのボタンからでも、2つの候補をまとめて相談に入れられます。" : "今週末の候補は1件です。"}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {picks.map(({ kind, reference, facts, dates, participation, reservation }, index) => (
              <article key={`${kind}:${reference}`} aria-labelledby={`family-weekend-pick-${index}`}
                className="flex min-w-0 flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-200">
                <div>
                  <p className="text-sm font-bold text-sky-800">{index === 0 ? "本命" : "予備"}</p>
                  <h3 id={`family-weekend-pick-${index}`} className="mt-1 break-words text-lg font-bold text-slate-950">{facts.title}</h3>
                  <p className="text-sm text-slate-700">
                    {[facts.prefecture_label, kind === "event" ? facts.venue_name : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm text-slate-700">
                  <dt className="font-bold">日程</dt>
                  <dd>{kind === "facility" ? "常設の施設（営業日は公式で確認）" : dates.map(weekendDay).join("・")}</dd>
                  <dt className="font-bold">予約</dt>
                  <dd>{facts.reservation?.startsWith(reservation) ? facts.reservation
                    : [reservation, facts.reservation].filter(Boolean).join(" · ")}</dd>
                  <dt className="font-bold">料金</dt>
                  <dd>{facts.price ?? "公式で確認"}</dd>
                </dl>
                <div className="border-t border-slate-200 pt-3 text-sm text-slate-700">
                  <p className="font-bold">子どもごとの参加条件</p>
                  {facts.age && <p className="mt-1 break-words">公式の案内 · {facts.age}</p>}
                  <ul className="mt-2 space-y-1">
                    {participation.map(({ nickname, age, fits }, childIndex) => (
                      <li key={childIndex} className="break-words">
                        <strong>{nickname}{age === null ? "" : `（${age}歳）`}</strong> · {fits ? "年齢の条件に合っています" : "参加条件は公式で確認"}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-auto flex flex-wrap items-start gap-x-3">
                  <SoudanAddButton kind={kind} reference={reference} addWeekendAction={addPicks} comparePair />
                  {facts.official_url && <a href={facts.official_url} aria-label={`${facts.title}の公式サイト`}
                    target="_blank" rel="noopener noreferrer" className={linkClass}>公式サイト ↗</a>}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
