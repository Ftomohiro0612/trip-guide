import assert from "node:assert/strict";
import test from "node:test";
import { compareFacts, firstSentence, pickCompareCandidates } from "./compare";

test("compare facts use recorded values and say 公式で確認 instead of guessing", () => {
  assert.deepEqual(compareFacts("event", { date_label: "12月13日(土)", hours: "10:00〜15:00", price: "無料", reservation: null }, ["工作をする。"]), {
    doing: ["工作をする。"], when: "12月13日(土) 10:00〜15:00", price: "無料", reservation: "公式で確認",
  });
  const facility = compareFacts("facility", { price: null, reservation: null }, ["a", "b", "c", "d"]);
  assert.equal(facility.when, "常設の施設（営業日は公式で確認）");
  assert.equal(facility.price, "公式で確認");
  assert.deepEqual(facility.doing, ["a", "b", "c"]);
  assert.equal(compareFacts("external", {}, []).price, "リンク先で確認");
});

test("first sentence keeps the source wording", () => {
  assert.equal(firstSentence(" 親子で工作。持ち物あり。"), "親子で工作。");
  assert.equal(firstSentence("句点なし"), "句点なし");
  assert.equal(firstSentence(""), null);
});

test("the first two non-rejected candidates are compared", () => {
  const rows = [
    { id: "1", kind: "facility" as const, status: "rejected", facility_slug: "a", event_id: null },
    { id: "2", kind: "facility" as const, status: "candidate", facility_slug: "b", event_id: null },
    { id: "3", kind: "event" as const, status: "favorite", facility_slug: null, event_id: "e1" },
    { id: "4", kind: "facility" as const, status: "candidate", facility_slug: "c", event_id: null },
  ];
  assert.deepEqual(pickCompareCandidates(rows).map((r) => r.id), ["2", "3"]);
});
