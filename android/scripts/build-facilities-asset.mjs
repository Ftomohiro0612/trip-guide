// Builds the compact on-device facility list used for offline place matching.
// Same visibility rule as the web app's `visibleFacilities` (lib/facilities.ts).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, "../../data/facilities_data.json");
const target = resolve(here, "../app/src/main/assets/facilities.json");

const data = JSON.parse(readFileSync(source, "utf8"));
const rows = data.facilities
  .filter((f) => f.data_quality_status !== "exclude_candidate")
  .filter(
    (f) =>
      typeof f.latitude === "number" &&
      Number.isFinite(f.latitude) &&
      typeof f.longitude === "number" &&
      Number.isFinite(f.longitude) &&
      f.slug &&
      f.name,
  )
  .map((f) => [
    f.slug,
    f.name,
    f.category ?? "",
    f.prefecture ?? "",
    Math.round(f.latitude * 1e6) / 1e6,
    Math.round(f.longitude * 1e6) / 1e6,
  ]);

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(rows));
console.log(`facilities asset: ${rows.length} rows -> ${target}`);
