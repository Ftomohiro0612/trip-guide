"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { addWeekendPicks } from "@/app/mypage/soudan/actions";
import { listWeekendPlaces, reselectWeekend, type WeekendFamilyInput } from "@/app/mypage/weekend-actions";
import SoudanAddButton from "@/components/SoudanAddButton";
import {
  DEFAULT_WEEKEND_CONDITIONS, WEEKEND_RADII_KM, isDefaultWeekendConditions, parseWeekendConditions,
  type WeekendConditions,
} from "@/lib/weekend-conditions";
import type { WeekendProposal } from "@/lib/weekend-proposal";

// This week's conditions stay on this device and are dropped when the weekend changes.
const STORAGE_KEY = "memorips:weekend-conditions";

function weekendDay(date: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "numeric", day: "numeric", weekday: "short", timeZone: "Asia/Tokyo",
  }).format(new Date(`${date}T00:00:00+09:00`));
}

function forget() {
  try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* storage is optional */ }
}

type Prefecture = { id: string; name: string };

export default function MypageWeekendProposal({ hasArea, hasChildren, initial, family, nicknames = [], prefectures = [] }: {
  hasArea: boolean;
  hasChildren: boolean;
  initial?: WeekendProposal;
  family?: WeekendFamilyInput;
  nicknames?: readonly string[];
  prefectures?: readonly Prefecture[];
}) {
  const [proposal, setProposal] = useState(initial);
  const [conditions, setConditions] = useState(DEFAULT_WEEKEND_CONDITIONS);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [placeOpen, setPlaceOpen] = useState(false);
  const [draft, setDraft] = useState({ prefecture: family?.areas[0] ?? "", municipality: "" });
  const [towns, setTowns] = useState<{ prefecture: string; names: string[] } | null>(null);
  const request = useRef(0);
  const weekendKey = initial?.weekend[0] ?? "";
  const prefectureIds = new Set(prefectures.map(({ id }) => id));
  const prefectureName = (id: string) => prefectures.find((item) => item.id === id)?.name ?? "";
  const named = (text: string) => text.replace(/\{\{c(\d+)\}\}/g, (_, index) => nicknames[Number(index)] ?? "");

  function apply(next: WeekendConditions) {
    if (!family) return;
    const previous = conditions;
    const id = ++request.current;
    setConditions(next);
    setError("");
    startTransition(async () => {
      let result: WeekendProposal | null = null;
      try { result = await reselectWeekend(family, next); } catch { /* reported below */ }
      if (id !== request.current) return;
      if (!result) {
        setConditions(previous);
        setError("候補を選び直せませんでした。通信状況を確認して、もう一度お試しください。");
        return;
      }
      if (!result.placeFound) { forget(); setConditions(DEFAULT_WEEKEND_CONDITIONS); setProposal(initial); return; }
      setProposal(result);
      try {
        if (isDefaultWeekendConditions(next)) forget();
        else window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ weekend: weekendKey, conditions: next }));
      } catch { /* the conditions still apply until the page is closed */ }
    });
  }

  // Restore this weekend's conditions once; an older weekend's are discarded.
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    window.setTimeout(() => {
      try {
        const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
        const parsed = saved?.weekend === weekendKey ? parseWeekendConditions(saved.conditions, prefectureIds) : null;
        if (parsed && !isDefaultWeekendConditions(parsed)) apply(parsed);
        else if (saved) forget();
      } catch { forget(); }
    }, 0);
  });

  useEffect(() => {
    if (!placeOpen || !draft.prefecture || towns?.prefecture === draft.prefecture) return;
    let current = true;
    listWeekendPlaces(draft.prefecture).then((names) => {
      if (current) setTowns({ prefecture: draft.prefecture, names });
    }).catch(() => { if (current) setTowns({ prefecture: draft.prefecture, names: [] }); });
    return () => { current = false; };
  }, [placeOpen, draft.prefecture, towns?.prefecture]);

  const linkClass = "inline-flex min-h-11 items-center font-bold text-brand underline underline-offset-4 focus-visible:outline-brand";
  const chip = (on: boolean) => `inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:opacity-40 ${
    on ? "border-sky-700 bg-sky-700 text-white" : "border-slate-300 bg-white text-slate-700"}`;
  const selectClass = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900";

  const picks = proposal?.picks ?? [];
  const openDays = proposal?.openDays ?? [];
  const weekend = proposal?.weekend ?? [];
  const { place } = conditions;
  const custom = !isDefaultWeekendConditions(conditions);
  const refs = picks.map(({ kind, reference }) => ({ kind, reference }));
  const townNames = towns?.prefecture === draft.prefecture ? towns.names : null;

  return (
    <section aria-labelledby="family-weekend-heading" data-mypage-section="weekend"
      className="space-y-4 rounded-[1.75rem] bg-sky-50/70 p-4 ring-1 ring-sky-200 sm:p-6 lg:col-span-2 lg:order-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="family-weekend-heading" className="text-xl font-black tracking-tight text-slate-950">わが家の今週末</h2>
        {weekend.length === 2 && <p className="text-sm font-bold text-slate-600">{weekend.map(weekendDay).join("・")}</p>}
      </div>
      {!hasChildren ? (
        <div>
          <p className="text-sm text-slate-700">子どものプロフィールを追加すると、年齢に合う候補を探せます。</p>
          <Link href="/mypage/children" className={linkClass}>子どもを登録する</Link>
        </div>
      ) : (
        <>
          <div className="space-y-3" data-weekend-conditions>
            <p className="text-sm text-slate-700">
              <span className="font-bold">探す場所</span>{" · "}
              {place ? `${place.municipality}（${prefectureName(place.prefecture)}）${place.radiusKm === null ? "のある県全体" : `から約${place.radiusKm}km`}`
                : hasArea ? "登録した地域" : "未設定"}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="今週の条件">
              <button type="button" className={chip(Boolean(place) || placeOpen)} aria-expanded={placeOpen}
                onClick={() => setPlaceOpen((open) => !open)}>今週はこの近く</button>
              {(["sat", "sun"] as const).map((day, index) => (
                <button key={day} type="button" className={chip(conditions.days === day)} aria-pressed={conditions.days === day}
                  disabled={pending || !openDays.includes(weekend[index])}
                  onClick={() => apply({ ...conditions, days: conditions.days === day ? "both" : day })}>
                  {index === 0 ? "土曜だけ" : "日曜だけ"}
                </button>
              ))}
              <button type="button" className={chip(conditions.indoor)} aria-pressed={conditions.indoor} disabled={pending}
                onClick={() => apply({ ...conditions, indoor: !conditions.indoor })}>室内で</button>
              <button type="button" className={chip(conditions.noReservation)} aria-pressed={conditions.noReservation} disabled={pending}
                onClick={() => apply({ ...conditions, noReservation: !conditions.noReservation })}>予約なし</button>
            </div>
            {placeOpen && (
              <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-sky-200">
                <p className="text-sm text-slate-700">今週過ごす市区町村を選ぶと、その近くから探します。この端末だけに、今週末まで保存します。</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-800">都道府県
                    <select className={selectClass} value={draft.prefecture}
                      onChange={(event) => setDraft({ prefecture: event.target.value, municipality: "" })}>
                      <option value="">選んでください</option>
                      {prefectures.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                    </select>
                  </label>
                  <label className="text-sm font-bold text-slate-800">市区町村
                    <select className={selectClass} value={draft.municipality} disabled={!townNames}
                      onChange={(event) => setDraft({ ...draft, municipality: event.target.value })}>
                      <option value="">{!draft.prefecture ? "先に都道府県を選んでください" : townNames ? "選んでください" : "読み込み中…"}</option>
                      {townNames?.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[...WEEKEND_RADII_KM, null].map((radiusKm) => (
                    <button key={String(radiusKm)} type="button" disabled={pending || !draft.municipality}
                      className={chip(Boolean(place) && place?.municipality === draft.municipality && place.prefecture === draft.prefecture && place.radiusKm === radiusKm)}
                      onClick={() => { apply({ ...conditions, place: { ...draft, radiusKm } }); setPlaceOpen(false); }}>
                      {radiusKm === null ? "県全体から" : radiusKm === 15 ? "近く（約15km）" : "少し遠くまで（約40km）"}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-600">距離は、その市区町村にある掲載施設の位置から測った直線距離の目安です。</p>
                {place && (
                  <button type="button" className={linkClass} disabled={pending}
                    onClick={() => { apply({ ...conditions, place: null }); setPlaceOpen(false); }}>登録した地域に戻す</button>
                )}
              </div>
            )}
            {custom && !placeOpen && (
              <button type="button" className={linkClass} disabled={pending}
                onClick={() => apply(DEFAULT_WEEKEND_CONDITIONS)}>条件をすべて戻す</button>
            )}
          </div>

          {error && <p role="alert" className="rounded-lg bg-white p-3 text-sm text-rose-800 ring-1 ring-rose-200">{error}</p>}

          <div aria-live="polite" aria-busy={pending} className={`space-y-4 ${pending ? "opacity-60" : ""}`}>
            {!hasArea && !place ? (
              <div>
                <p className="text-sm text-slate-700">よく遊ぶ地域を選ぶか、「今週はこの近く」で場所を選ぶと、週末のおでかけ候補を探せます。</p>
                <Link href="/mypage/settings#recommendation-prefectures" className={linkClass}>地域を設定する</Link>
              </div>
            ) : picks.length === 0 ? (
              <p className="text-sm text-slate-700">
                {custom ? "この条件に合う今週末の候補は見つかりませんでした。" : "設定した地域で今週末の候補が見つかりませんでした。"}
              </p>
            ) : (
              <>
                <p className="text-sm text-slate-700">
                  条件に合う{proposal!.eligible}件から選びました。
                  {picks.length === 2 ? "どちらのボタンからでも、2つの候補をまとめて相談に入れられます。" : "今週末の候補は1件です。"}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {picks.map(({ kind, reference, facts, dates, participation, reservation, reasons, role }, index) => (
                    <article key={`${kind}:${reference}`} aria-labelledby={`family-weekend-pick-${index}`}
                      className="flex min-w-0 flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-sky-200">
                      <div>
                        <p className="text-sm font-bold text-sky-800">{index === 0 ? "本命" : "予備"}</p>
                        <h3 id={`family-weekend-pick-${index}`} className="mt-1 break-words text-lg font-bold text-slate-950">{facts.title}</h3>
                        <p className="text-sm text-slate-700">
                          {[facts.prefecture_label, kind === "event" ? facts.venue_name : null].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {role && (
                        <p data-weekend-role className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900 ring-1 ring-amber-200">
                          持っておく理由 · {role}
                        </p>
                      )}
                      {reasons.length > 0 && (
                        <p data-weekend-reasons className="break-words text-sm font-bold leading-relaxed text-slate-900">
                          {reasons.map(named).join("・")}
                        </p>
                      )}
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm text-slate-700">
                        <dt className="font-bold">日程</dt>
                        <dd>{kind === "facility" ? "常設の施設（営業日は公式で確認）" : dates.map(weekendDay).join("・")}</dd>
                        {facts.hours && <><dt className="font-bold">時間</dt><dd className="break-words">{facts.hours}</dd></>}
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
                              <strong>{named(nickname)}{age === null ? "" : `（${age}歳）`}</strong> · {fits ? "年齢の条件に合っています" : "参加条件は公式で確認"}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="mt-auto flex flex-wrap items-start gap-x-3">
                        <SoudanAddButton kind={kind} reference={reference} addWeekendAction={(destination) => addWeekendPicks(refs, destination)} comparePair={picks.length === 2} />
                        {facts.official_url && <a href={facts.official_url} aria-label={`${facts.title}の公式サイト`}
                          target="_blank" rel="noopener noreferrer" className={linkClass}>公式サイト ↗</a>}
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}

            {proposal && proposal.hints.length > 0 && (
              <div data-weekend-hints className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-sky-200">
                <p className="text-sm font-bold text-slate-900">
                  {picks.length === 0 ? "条件を1つ広げると見つかります" : "予備まで見つけるには、条件を1つ広げてください"}
                </p>
                <p className="text-sm text-slate-700">条件を勝手に外して選ぶことはしていません。広げるものを選んでください。</p>
                <ul className="space-y-2">
                  {proposal.hints.map((hint) => (
                    <li key={hint.id}>
                      <button type="button" disabled={pending} onClick={() => apply(hint.conditions)}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-left text-sm font-bold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-40">
                        <span>{hint.label}</span><span className="shrink-0 text-sky-800">{hint.count}件</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {conditions.noReservation && (
              <p data-weekend-facility-note className="text-xs text-slate-600">
                常設の施設は予約の情報がないため、「予約なし」の条件では出していません。
              </p>
            )}
            {place && place.radiusKm !== null && proposal && proposal.unlocated > 0 && (
              <p className="text-xs text-slate-600">
                {prefectureName(place.prefecture)}の催しのうち、会場の位置をデータで確かめられない{proposal.unlocated}件は、「近く」の候補に入れていません。「県全体から」を選ぶと対象になります。
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
