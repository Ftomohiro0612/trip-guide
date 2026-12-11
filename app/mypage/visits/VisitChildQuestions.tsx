"use client";

import {
  INTEREST_OTHER, isOtherReaction, satisfactionOptions, sortReactionTags,
  type ReactionTag, type Satisfaction,
} from "@/lib/visit-record-fields";
import { OptionButtons } from "./VisitRecordFields";

export function VisitChildSatisfaction({ value, onChange }: {
  value: Satisfaction | "";
  onChange: (satisfaction: Satisfaction) => void;
}) {
  return <OptionButtons title="満足度" options={satisfactionOptions} value={value}
    onChange={(choice) => { if (choice) onChange(choice); }} small />;
}

export function VisitReactionQuestion({
  nickname, kind, tags, selectedIds, otherNote, limit, onToggle, onNote,
}: {
  nickname: string;
  kind: ReactionTag["tag_type"];
  tags: ReactionTag[];
  selectedIds: string[];
  otherNote: string;
  limit?: number;
  onToggle: (tagId: string) => void;
  onNote: (note: string) => void;
}) {
  const interest = kind === "interest";
  const chips = interest
    ? [...tags.filter((tag) => !isOtherReaction(tag)), { id: INTEREST_OTHER, label: "その他" }]
    : sortReactionTags(tags);
  if (!chips.length) return null;
  const other = chips.find(isOtherReaction);
  const title = `${nickname}は${interest ? "何を楽しんでいた？" : "どんな様子だった？"}`;
  return <div className="space-y-1.5" role="group" aria-label={title}>
    <p className="text-xs font-bold text-slate-600">{title}</p>
    <div className="flex flex-wrap gap-1.5">
      {chips.map((tag) => {
        const selected = selectedIds.includes(tag.id);
        return <button key={tag.id} type="button" aria-pressed={selected}
          disabled={!selected && limit !== undefined && selectedIds.length >= limit}
          onClick={() => onToggle(tag.id)}
          className={`rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${
            selected ? "border-brand bg-brand text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}>
          {tag.label}
        </button>;
      })}
    </div>
    {other && selectedIds.includes(other.id) && (
      <input type="text" aria-label={`${title} その他のメモ`} value={otherNote}
        onChange={(event) => onNote(event.target.value)} maxLength={100}
        placeholder={interest ? "例: 迷路にハマっていた" : "例: 帰りたがらなかった、お友達に譲れた"}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-brand" />
    )}
  </div>;
}
