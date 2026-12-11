import Link from "next/link";
import type { MyPlacesEvent } from "@/lib/my-places-events";

function knownLabel(value: string | null) {
  const label = value?.trim();
  if (!label || /^(?:公式参照|公式で確認|[-—―]+)$|^[^。]*は公式に記載なし[。]?$/u.test(label)) return null;
  return label;
}

export default function MyPlacesEventCard({
  item,
}: {
  item: MyPlacesEvent;
}) {
  const isWishlist = item.origin === "wishlist";
  const { event } = item;
  const booking = event.reservation === "not_required" ? "予約不要"
    : event.reservation === "required" ? "要予約" : null;
  const time = knownLabel(event.time_label);
  const price = knownLabel(event.price_label);
  const bookingDetails = knownLabel(event.reservation_label);
  const bookingLabel = bookingDetails?.startsWith(booking ?? "") ||
    (booking === "予約不要" && /土日[^。]*予約制/u.test(bookingDetails ?? ""))
    ? bookingDetails : [booking, bookingDetails].filter(Boolean).join("・");
  const details = [
    { key: "料金", value: event.is_free === true && !price?.includes("無料") ? "無料" : price },
    { key: "対象", value: knownLabel(event.age_label) },
    { key: "予約", value: bookingLabel },
    { key: "会場", value: event.is_indoor === true ? "屋内" : null },
  ].filter(({ value }) => value?.trim());

  return (
    <article
      className="min-w-0 rounded-[1.75rem] bg-gradient-to-br from-white via-white to-accent/10 p-4 shadow-sm ring-1 ring-accent/20 transition-all hover:-translate-y-0.5 hover:ring-brand/30 sm:p-5"
      data-my-places-event-card
      data-origin={item.origin}
      data-event-id={item.event.id}
      data-facility-slug={item.facility.slug}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-bold ${
            isWishlist
              ? "bg-accent/10 text-slate-700 ring-1 ring-accent/20"
              : "bg-success/10 text-slate-700 ring-1 ring-success/20"
          }`}
        >
          {isWishlist ? "♥ 行きたい場所" : "👣 行った場所"}
        </span>
      </div>
      <h3 className="text-sm font-bold leading-snug text-slate-900">
        {event.title}
      </h3>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs leading-relaxed text-slate-700">
        <span className="font-bold">{item.dateLabel}</span>
        {time && <span>{time}</span>}
      </p>
      {details.length > 0 && (
        <dl className="mt-2 space-y-0.5 text-xs leading-relaxed text-slate-700">
          {details.map(({ key, value }) => (
            <div key={key} className="grid grid-cols-[2em_minmax(0,1fr)] gap-2">
              <dt className="font-bold text-slate-600">{key}</dt>
              <dd className="[overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {event.summary?.trim() && (
        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-600">{event.summary}</p>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-4">
        <Link
          href={`/facilities/${item.facility.slug}`}
          className="inline-flex min-h-11 items-center rounded-lg text-xs font-bold text-brand hover:text-brand-dark hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {item.facility.name}
        </Link>
        <a
          href={event.official_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 w-fit items-center rounded-lg text-xs font-bold text-slate-700 hover:text-slate-900 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          詳しく見る →
        </a>
      </div>
    </article>
  );
}
