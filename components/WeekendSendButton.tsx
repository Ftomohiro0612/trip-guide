"use client";

import Link from "next/link";
import { useState } from "react";
import { startWeekendSoudan } from "@/app/mypage/soudan/actions";
import { SOUDAN_COPY } from "@/lib/soudan/copy";
import { buildLineShareUrl, buildWebShareData } from "@/lib/soudan/share-link";
import { trackSoudan } from "@/lib/soudan-analytics-client";
import { buttonClass, Dialog, Notice, primaryClass, useSoudanAction } from "./soudan/Ui";

type PickRef = { kind: "facility" | "event"; reference: string };

/** 週末提案の2件を、1回押すだけで相談にして家族に送る(LINE / コピー / 端末の共有)。 */
export default function WeekendSendButton({ picks }: { picks: readonly PickRef[] }) {
  const { pending, message, setMessage, run } = useSoudanAction();
  const [sent, setSent] = useState<{ id: string; title: string; url: string } | null>(null);
  const [webShare, setWebShare] = useState(false);
  const label = picks.length > 1 ? "この2件を家族に相談" : "この候補を家族に相談";

  function start() {
    run(async () => {
      const result = await startWeekendSoudan(picks);
      if (!result.ok) { setMessage(result.error); return; }
      trackSoudan({ name: "soudan_share", properties: {} });
      setWebShare(typeof navigator.share === "function");
      setSent({ id: result.id, title: result.title, url: result.url });
    });
  }

  return <div className="space-y-2">
    <p className="text-xs font-bold text-slate-700">{SOUDAN_COPY.visibility}</p>
    <button type="button" disabled={pending} onClick={start} className={`${primaryClass} w-full text-base`}>{pending ? "準備しています…" : label}</button>
    <Notice>{message}</Notice>
    {sent && <Dialog title="家族に送る" onClose={() => setSent(null)}>
      <div className="space-y-4">
        <p className="text-sm font-bold">{SOUDAN_COPY.visibility}</p>
        <div className="grid gap-2">
          <a className={`${primaryClass} w-full`} href={buildLineShareUrl(sent.title, sent.url)} target="_blank" rel="noopener noreferrer nofollow">LINE で送る ↗</a>
          {webShare && <button type="button" className={`${buttonClass} w-full`} onClick={() => run(async () => { try { await navigator.share(buildWebShareData(sent.title, sent.url)); } catch (error) { if (!(error instanceof Error) || error.name !== "AbortError") setMessage("共有できませんでした。URL をコピーしてください。"); } })}>ほかのアプリで送る</button>}
          <button type="button" className={`${buttonClass} w-full`} onClick={() => run(async () => { await navigator.clipboard.writeText(sent.url); setMessage("コピーしました"); })}>URL をコピー</button>
        </div>
        <Notice>{message}</Notice>
        <p className="text-xs leading-relaxed text-slate-500">家族は登録なしで見て、「こっちがいい」と返せます。返事は<Link href={`/mypage/soudan/${sent.id}`} className="font-bold text-brand underline">相談ページ</Link>で見られます。この URL はあとで表示できません(必要なら相談ページで再発行)。</p>
        <button type="button" className={`${buttonClass} w-full`} onClick={() => setSent(null)}>マイページに戻る</button>
      </div>
    </Dialog>}
  </div>;
}
