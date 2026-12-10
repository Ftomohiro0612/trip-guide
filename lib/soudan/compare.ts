import type { CandidateKind, CandidateSnapshot } from "./types";

/** 2件を見比べるときの4項目。記録・正本にない値は「公式で確認」と書き、推測しない。 */
export type CompareFacts = { doing: string[]; when: string; price: string; reservation: string };

const UNKNOWN = "公式で確認";

export function firstSentence(text: string | null | undefined): string | null {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  const end = trimmed.indexOf("。");
  return end >= 0 ? trimmed.slice(0, end + 1) : trimmed;
}

export function compareFacts(kind: CandidateKind, snapshot: Partial<CandidateSnapshot>, doing: readonly string[]): CompareFacts {
  if (kind === "external") return { doing: [], when: "リンク先で確認", price: "リンク先で確認", reservation: "リンク先で確認" };
  const when = kind === "facility"
    ? "常設の施設（営業日は公式で確認）"
    : [snapshot.date_label, snapshot.hours].filter(Boolean).join(" ") || UNKNOWN;
  return {
    doing: doing.map((item) => item.trim()).filter(Boolean).slice(0, 3),
    when,
    price: snapshot.price?.trim() || UNKNOWN,
    reservation: snapshot.reservation?.trim() || UNKNOWN,
  };
}

type Comparable = { status: string };

/**
 * 見送り以外の先頭2件を比べる。週末提案の2件は相談の先頭に入るので、
 * 週末提案から開くとその2件が並ぶ(URL に候補を載せない)。
 */
export function pickCompareCandidates<T extends Comparable>(candidates: readonly T[]): T[] {
  return candidates.filter((candidate) => candidate.status !== "rejected").slice(0, 2);
}
