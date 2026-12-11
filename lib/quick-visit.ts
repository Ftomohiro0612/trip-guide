import { createClient } from "@/lib/supabase/client";
import { childAgeAtVisit } from "@/lib/child-age";
import { hasQuickReactions, type QuickReactions } from "@/lib/quick-visit-validation";
import { encodeInterestOtherNote } from "@/lib/visit-other-note";
import { INTEREST_OTHER, isOtherReaction, sortReactionTags, type ReactionTag, type Satisfaction } from "@/lib/visit-record-fields";
export { hasQuickReactions, type QuickReactions } from "@/lib/quick-visit-validation";

export type QuickChild = { id: string; nickname: string; birth_year: number; birth_month: number | null };
export type VisitChildAnswers = {
  satisfaction?: Satisfaction;
  behaviorIds: string[];
  behaviorNote: string;
  interestNote: string;
};

export async function loadQuickOptions() {
  const supabase = createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error("ログインが必要です。");
  const [children, tags] = await Promise.all([
    supabase.from("children").select("id, nickname, birth_year, birth_month").eq("user_id", user.id).order("sort_order"),
    supabase.from("reaction_tags").select("id, label, tag_type").eq("is_active", true).order("sort_order"),
  ]);
  if (children.error || tags.error) throw new Error("子ども・反応タグを読み込めませんでした。");
  const activeTags = sortReactionTags(tags.data as ReactionTag[]);
  return {
    children: children.data as QuickChild[],
    tags: activeTags.filter((tag) => tag.tag_type === "interest"),
    behaviorTags: activeTags.filter((tag) => tag.tag_type === "behavior"),
  };
}

// Only call for a newly inserted visit; existing records are never merged here.
export async function insertQuickChildren(
  visitId: string, visitedOn: string, reactions: QuickReactions,
  answers?: Record<string, VisitChildAnswers>,
) {
  const options = await loadQuickOptions();
  if (!hasQuickReactions(reactions) || Object.entries(reactions).some(([childId, tags]) =>
    !options.children.some((child) => child.id === childId)
    || tags.some((id) => !(answers && id === INTEREST_OTHER) && !options.tags.some((tag) => tag.id === id)))) {
    throw new Error("参加した子どもごとに反応タグを1〜2個選んでください。");
  }
  if (answers && Object.keys(reactions).some((id) => !answers[id]?.satisfaction ||
    answers[id].behaviorIds.some((tagId) => !options.behaviorTags.some((tag) => tag.id === tagId)))) {
    throw new Error("参加した子どもの満足度と様子を確認してください。");
  }
  const allTags = Object.fromEntries(Object.entries(reactions).map(([id, tags]) => [
    id, [...new Set([...tags.filter((tag) => tag !== INTEREST_OTHER), ...(answers?.[id]?.behaviorIds ?? [])])],
  ]));
  const supabase = createClient();
  const { data, error } = await supabase.from("visit_children").insert(Object.entries(reactions).map(([childId, tags]) => {
    const child = options.children.find((item) => item.id === childId)!;
    const detail = answers?.[childId];
    const behaviorOther = options.behaviorTags.find(isOtherReaction);
    return { visit_id: visitId, child_id: childId, satisfaction: detail?.satisfaction ?? null,
      child_age_at_visit: childAgeAtVisit(visitedOn, child.birth_year, child.birth_month), reaction_tags: allTags[childId],
      ...(detail ? {
        interest_other_note: encodeInterestOtherNote(detail.interestNote, tags.includes(INTEREST_OTHER)),
        behavior_other_note: behaviorOther && detail.behaviorIds.includes(behaviorOther.id)
          ? detail.behaviorNote.trim() || null : null,
      } : {}),
    };
  })).select("id, child_id");
  if (error) throw new Error(error.message);
  const tagLinks = (data ?? []).flatMap((row) =>
    allTags[row.child_id].map((tagId) => ({ visit_child_id: row.id, tag_id: tagId })));
  if (!tagLinks.length) return;
  const { error: tagError } = await supabase.from("visit_child_tags").insert(tagLinks);
  if (tagError) throw new Error(tagError.message);
}
