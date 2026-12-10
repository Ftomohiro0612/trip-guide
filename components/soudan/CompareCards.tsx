import type { CompareFacts } from "@/lib/soudan/compare";
import type { ConsultationResponse } from "@/lib/soudan/types";
import { isHttpUrl } from "@/lib/soudan/validation";

export type CompareItem = {
  id: string;
  kindLabel: string;
  title: string;
  facts: CompareFacts;
  officialUrl?: string | null;
  /** カードの下に置くもの(作成者: 家族のひと言、家族: 返信欄) */
  footer?: React.ReactNode;
};

const rows = [["when", "いつ"], ["price", "いくら"], ["reservation", "予約"]] as const;

/** 2件を横に並べ、「何ができるか・いつ・いくら・予約」を同じ順で見比べる。 */
export default function CompareCards({ items }: { items: CompareItem[] }) {
  return <div className={`grid gap-2 sm:gap-3 ${items.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
    {items.map((item, index) => <article key={item.id} aria-labelledby={`compare-${item.id}`} className="flex min-w-0 flex-col gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-sky-200 sm:p-4">
      <p className="text-xs font-bold text-sky-800">{items.length > 1 ? `${index + 1}件目` : "候補"} · {item.kindLabel}</p>
      <h3 id={`compare-${item.id}`} className="break-words text-base font-bold leading-snug text-slate-950">{item.title}</h3>
      <dl className="space-y-2 text-xs leading-relaxed text-slate-700 sm:text-sm">
        <div><dt className="font-bold text-slate-900">何ができる</dt><dd>{item.facts.doing.length > 0
          ? <ul className="list-disc space-y-0.5 pl-4">{item.facts.doing.map((text) => <li key={text} className="break-words">{text}</li>)}</ul>
          : "公式で確認"}</dd></div>
        {rows.map(([key, label]) => <div key={key}><dt className="font-bold text-slate-900">{label}</dt><dd className="break-words">{item.facts[key]}</dd></div>)}
      </dl>
      {isHttpUrl(item.officialUrl) && <a href={item.officialUrl!} target="_blank" rel="noopener noreferrer nofollow" className="text-xs font-bold text-brand underline">公式サイト ↗</a>}
      {item.footer && <div className="mt-auto border-t border-slate-100 pt-2">{item.footer}</div>}
    </article>)}
  </div>;
}

/** 家族の「いいね・気になる」と、ひと言(新しい順に2件)。作成者の画面で使う。 */
export function FamilyVoices({ responses, choose = false }: { responses: ConsultationResponse[]; choose?: boolean }) {
  const family = responses.filter((r) => r.source === "link");
  const likes = family.filter((r) => r.reaction === "like").length;
  const concerns = family.filter((r) => r.reaction === "concern").length;
  const notes = family.filter((r) => !r.reaction && r.body).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 2);
  if (!likes && !concerns && notes.length === 0) return <p className="text-xs text-slate-500">まだ返事はありません</p>;
  return <div className="space-y-1 text-xs text-slate-700">
    {(likes > 0 || concerns > 0) && <p className="font-bold">{[likes && `${choose ? "こっちがいい" : "いいね"} ${likes}`, concerns && `気になる ${concerns}`].filter(Boolean).join(" · ")}</p>}
    {notes.map((r) => <p key={r.id} className="break-words"><span className="font-bold">{r.author_label}</span>「{r.body}」</p>)}
  </div>;
}
