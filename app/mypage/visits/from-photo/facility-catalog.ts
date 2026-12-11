"use server";

import { visibleFacilities } from "@/lib/facilities";

export async function loadPhotoFacilityCatalog() {
  return visibleFacilities.flatMap(({ slug, name, category, prefecture, latitude, longitude }) =>
    typeof latitude === "number" && Number.isFinite(latitude) &&
    typeof longitude === "number" && Number.isFinite(longitude)
      ? [{ slug, name, category, prefecture, latitude, longitude }]
      : [],
  );
}
