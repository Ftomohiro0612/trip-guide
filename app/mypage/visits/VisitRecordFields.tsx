"use client";

import {
  crowdingOptions, durationOptions, expectationOptions, familyRevisitOptions, fatigueOptions,
  foodRatingOptions, parkingOptions, timeWasEnoughOptions, weatherOptions,
  type VisitDetailColumns,
} from "@/lib/visit-record-fields";

export function OptionButtons<T extends string>({
  title,
  options,
  value,
  onChange,
  allowClear = false,
  small = false,
}: {
  title: string;
  options: { value: T; label: string }[];
  value: T | "";
  onChange: (value: T | "") => void;
  allowClear?: boolean;
  small?: boolean;
}) {
  return (
    <section className="space-y-2">
      <p className={small ? "text-xs font-bold text-slate-600" : "text-sm font-bold text-slate-800"}>
        {title}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() =>
              onChange(allowClear && value === option.value ? "" : option.value)
            }
            className={`rounded-xl px-2 py-2 font-medium ring-1 transition-colors ${
              value === option.value
                ? "bg-brand text-white ring-brand"
                : "bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100"
            } ${small ? "text-xs" : "text-sm"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
}

export function VisitDetailQuestions({ fields, onChange, includeFamily = false }: {
  fields: Partial<VisitDetailColumns>;
  onChange: (fields: Partial<VisitDetailColumns>) => void;
  includeFamily?: boolean;
}) {
  return <div className="space-y-3">
    <OptionButtons title="滞在時間" options={durationOptions} value={String(fields.stay_duration_min ?? "")}
      onChange={(value) => onChange({ stay_duration_min: value ? Number(value) : null })} allowClear small />
    <OptionButtons title="時間は足りたか" options={timeWasEnoughOptions} value={fields.time_was_enough ?? ""}
      onChange={(value) => onChange({ time_was_enough: value || null })} allowClear small />
    <OptionButtons title="ごはん・食事" options={foodRatingOptions} value={fields.food_rating ?? ""}
      onChange={(value) => onChange({ food_rating: value || null })} allowClear small />
    <OptionButtons title="天気" options={weatherOptions} value={fields.weather ?? ""}
      onChange={(value) => onChange({ weather: value || null })} allowClear small />
    <OptionButtons title="混雑" options={crowdingOptions} value={fields.crowding ?? ""}
      onChange={(value) => onChange({ crowding: value || null })} allowClear small />
    <OptionButtons title="アクセス・移動" options={parkingOptions} value={fields.parking ?? ""}
      onChange={(value) => onChange({ parking: value || null })} allowClear small />
    <OptionButtons title="期待との比較" options={expectationOptions} value={fields.expectation_vs_reality ?? ""}
      onChange={(value) => onChange({ expectation_vs_reality: value || null })} allowClear small />
    {includeFamily && <>
      <OptionButtons title="親の疲れ度" options={fatigueOptions} value={fields.parent_fatigue ?? ""}
        onChange={(value) => onChange({ parent_fatigue: value || null })} allowClear small />
      <OptionButtons title="また行きたいか" options={familyRevisitOptions} value={fields.family_revisit ?? ""}
        onChange={(value) => onChange({ family_revisit: value || null })} allowClear small />
    </>}
  </div>;
}
