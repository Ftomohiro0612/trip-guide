import ChildAvatar from "@/components/ChildAvatar";
import { childAgeAtVisitInMonths } from "@/lib/child-age";
import { isInterestOtherSelected } from "@/lib/visit-other-note";
import { satisfactionLabels } from "@/lib/visit-labels";

export type ChildProfile = {
  nickname: string;
  birth_year: number;
  birth_month: number | null;
  avatar_url: string | null;
};

export type VisitChildCardData = {
  id: string;
  child_id: string;
  child_age_at_visit: number | null;
  satisfaction: string | null;
  interest_other_note: string | null;
  behavior_other_note: string | null;
  child_diary: string | null;
  children: ChildProfile | ChildProfile[] | null;
  visit_child_tags: VisitChildTagData[] | null;
};

type ReactionTagDetails = { label: string; tag_type?: string };

export type VisitChildTagData = {
  tag_id: string;
  reaction_tags: ReactionTagDetails | ReactionTagDetails[] | null;
};

export type VisitChildReactionTag = {
  id: string;
  label: string;
  icon: string;
  kind?: string;
};

const satisfactionMeta: Record<string, { label: string; stars: string }> = {
  loved: { label: "大満足", stars: "★★★★★" },
  enjoyed: { label: "楽しんだ", stars: "★★★★☆" },
  neutral: { label: "普通", stars: "★★★☆☆" },
  not_fit: { label: "合わなかった", stars: "★★☆☆☆" },
  could_not_join: { label: "参加できず", stars: "☆☆☆☆☆" },
};

const reactionTagIcons: Record<string, string> = {
  animal: "🐾",
  animal_contact: "🤲",
  animal_feed: "🥕",
  water_play: "💧",
  pool: "🏊",
  playground: "🛝",
  athletic: "🧗",
  slide: "🛝",
  running: "🏃",
  wide_space: "🌿",
  vehicle: "🚂",
  craft: "✂️",
  experience: "🌾",
  exhibition: "🔭",
  science: "🔬",
  space: "🌌",
  games_shopping: "🎮",
  railway: "🚆",
  snow_play: "❄️",
  attraction: "🎢",
  dinosaur: "🦕",
  character: "⭐",
  nature: "🌲",
  food: "🍓",
  played_with_friends: "👫",
  played_with_siblings: "👦",
  first_time: "✨",
  did_alone: "🙌",
  brave_challenge: "💪",
  other: "✍️",
};

export function getVisitChildProfile(child: VisitChildCardData["children"]) {
  if (Array.isArray(child)) return child[0] ?? null;
  return child;
}

function ageAtVisit(
  visitedOn: string | null,
  child: ChildProfile,
  childAgeAtVisit: number | null,
): string {
  const months = childAgeAtVisitInMonths(
    visitedOn,
    child.birth_year,
    child.birth_month,
  );
  if (months !== null) {
    const ageYears = Math.floor(months / 12);
    const ageMonths = months % 12;
    if (ageYears === 0) return `${ageMonths}か月`;
    if (ageMonths === 0) return `${ageYears}歳`;
    return `${ageYears}歳${ageMonths}か月`;
  }

  if (typeof childAgeAtVisit === "number") {
    return `${childAgeAtVisit}歳ごろ`;
  }

  return "訪問日未設定";
}

export function visitChildAgeLabel(
  row: VisitChildCardData,
  visitedOn: string | null,
): string {
  const child = getVisitChildProfile(row.children);
  if (!child) return "未記録";
  return ageAtVisit(visitedOn, child, row.child_age_at_visit);
}

export function getVisitChildReactionTags(
  row: VisitChildCardData,
): VisitChildReactionTag[] {
  return (row.visit_child_tags ?? [])
    .flatMap(({ tag_id, reaction_tags }) => {
      const tag = Array.isArray(reaction_tags) ? reaction_tags[0] : reaction_tags;
      return tag?.label ? [{
        id: tag_id,
        label: tag.label,
        kind: tag.tag_type,
        icon: reactionTagIcons[tag_id] ?? "🏷️",
      }] : [];
    });
}

export function VisitChildCard({
  row,
  visitedOn,
  avatarUrl,
  approximateHeightCm = null,
}: {
  row: VisitChildCardData;
  visitedOn: string | null;
  avatarUrl: string | null;
  approximateHeightCm?: number | null;
}) {
  const child = getVisitChildProfile(row.children);
  if (!child) return null;

  const satisfaction = row.satisfaction
    ? satisfactionMeta[row.satisfaction] ?? {
        label: satisfactionLabels[row.satisfaction] ?? "未記録",
        stars: "★★★☆☆",
      }
    : null;
  const tags = getVisitChildReactionTags(row);
  const interestOtherSelected = isInterestOtherSelected(
    row.interest_other_note,
  );
  const interestTags = tags.filter((tag) => tag.kind !== "behavior");
  if (interestOtherSelected) interestTags.push({ id: "interest-other", label: "その他", icon: "✍️" });
  const groups = [
    { title: "楽しんでいたこと", tags: interestTags, note: row.interest_other_note?.trim() },
    { title: "そのときの様子", tags: tags.filter((tag) => tag.kind === "behavior"), note: row.behavior_other_note?.trim() },
  ].filter((group) => group.tags.length > 0 || group.note);
  const ageLabel = visitChildAgeLabel(row, visitedOn);

  return (
    <article className="min-w-0 space-y-4 rounded-2xl bg-white/75 px-4 py-4 shadow-sm ring-1 ring-amber-900/10">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <ChildAvatar
            childId={row.child_id}
            nickname={child.nickname}
            avatarUrl={avatarUrl}
            size="md"
          />
          <div className="min-w-0">
            <h3 className="break-words font-black text-stone-900">{child.nickname}</h3>
            {(ageLabel !== "訪問日未設定" || approximateHeightCm !== null) && (
              <p className="text-xs text-stone-600">
                {[
                  ageLabel === "訪問日未設定" ? null : ageLabel,
                  approximateHeightCm === null ? null : `約${approximateHeightCm.toFixed(1)}cm`,
                ].filter(Boolean).join("・")}
              </p>
            )}
          </div>
        </div>
        {satisfaction && satisfaction.label !== "未記録" && (
          <div className="text-right shrink-0">
            <p aria-hidden="true" className="text-xs tracking-wide text-amber-600">
              {satisfaction.stars}
            </p>
            <p className="text-xs font-bold text-stone-700">
              {satisfaction.label}
            </p>
          </div>
        )}
      </div>

      {groups.map(({ title, tags, note }) => (
        <div key={title} className="space-y-2">
          <p className="text-xs font-bold text-stone-600">{title}</p>
          {tags.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <li key={tag.id} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 ring-1 ring-amber-900/10">
                  <span aria-hidden>{tag.icon}</span>
                  {tag.label}
                </li>
              ))}
            </ul>
          )}
          {note && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-stone-700">{note}</p>}
        </div>
      ))}

      {row.child_diary?.trim() && (
        <blockquote className="border-l-2 border-sky-300 pl-3">
          <p className="text-xs font-bold text-sky-800">{child.nickname}の日記</p>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-stone-700">
            {row.child_diary.trim()}
          </p>
        </blockquote>
      )}

    </article>
  );
}
