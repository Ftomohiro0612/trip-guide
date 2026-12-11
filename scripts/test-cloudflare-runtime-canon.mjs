import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";

const { Miniflare, Log, LogLevel, convertV4MiniflareOptions } = createRequire(
  import.meta.resolve("wrangler/package.json"),
)("miniflare");
const workerDirectory = resolve(import.meta.dirname, "../cloudflare");
const manifest = {
  facilitiesMetadataPath: "/facilities-metadata.json",
  facilityChunkPaths: ["/facilities.json"],
  eventsMetadataPath: "/events-metadata.json",
  eventChunkPaths: ["/events.json"],
  datasetPaths: { summerEventsData: "/summer.json" },
};
const assets = new Map([
  ["/facilities-metadata.json", { count: 1 }],
  ["/facilities.json", [{ id: "facility" }]],
  ["/events-metadata.json", { count: 1 }],
  ["/events.json", [{ id: "event" }]],
  ["/summer.json", { events: [] }],
]);
const expectedCanon = {
  facilitiesData: { count: 1, facilities: [{ id: "facility" }] },
  eventsData: { count: 1, events: [{ id: "event" }] },
  summerEventsData: { events: [] },
};

async function startWorker(t, fetchAsset) {
  const workerSource = readFileSync(resolve(workerDirectory, "worker.js"), "utf8");
  const modules = {
    "test-entry.js": `
      import worker from "./worker.js";
      let registeredLoads = 0;
      export default {
        fetch(request, env, ctx) {
          if (new URL(request.url).pathname === "/__wait-until-count") {
            return Response.json(registeredLoads);
          }
          return worker.fetch(request, env, {
            waitUntil(pending) {
              registeredLoads += 1;
              ctx.waitUntil(pending);
            },
          });
        },
      };
    `,
    "worker.js": workerSource.replace(
      '"__MEMORIP_RUNTIME_CANON_MANIFEST__"',
      JSON.stringify(manifest),
    ),
    "cloudflare/images.js": `
      export function handleCdnCgiImageRequest() {}
      export function handleImageRequest() {}
    `,
    "cloudflare/init.js": `
      export function runWithCloudflareRequestContext(_request, _env, _ctx, run) {
        return run();
      }
    `,
    "cloudflare/skew-protection.js": "export function maybeGetSkewProtectionResponse() {}",
    ".build/durable-objects/queue.js": "export class DOQueueHandler {}",
    ".build/durable-objects/sharded-tag-cache.js": "export class DOShardedTagCache {}",
    ".build/durable-objects/bucket-cache-purge.js": "export class BucketCachePurge {}",
    "middleware/handler.mjs": "export const handler = (request) => request;",
    "server-functions/default/handler.mjs":
      "export const handler = () => Response.json(globalThis.__MEMORIP_RUNTIME_CANON__);",
  };
  const worker = new Miniflare(convertV4MiniflareOptions({
    log: new Log(LogLevel.NONE),
    workers: [{
      modulesRoot: workerDirectory,
      modules: Object.entries(modules).map(([name, contents]) => ({
        type: "ESModule",
        path: resolve(workerDirectory, name),
        contents,
      })),
      compatibilityDate: "2026-09-12",
      serviceBindings: { ASSETS: fetchAsset },
      // Send aborts directly to workerd, bypassing Miniflare's HTTP proxy.
      unsafeDirectSockets: [{ host: "127.0.0.1", port: 0, proxy: false }],
    }],
  }));
  t.after(() => worker.dispose());
  return worker.unsafeGetDirectURL();
}

test("canceling the first prefetch preserves the shared canon load for other requests", { timeout: 15000 }, async (t) => {
  const started = Promise.withResolvers();
  const releaseAssets = Promise.withResolvers();
  let reads = 0;
  const origin = await startWorker(t, async (request) => {
    reads += 1;
    started.resolve();
    await releaseAssets.promise;
    return Response.json(assets.get(new URL(request.url).pathname));
  });
  const controller = new AbortController();
  const prefetch = fetch(new URL("/tag/free", origin), {
    headers: { RSC: "1", "Next-Router-Prefetch": "1" },
    signal: controller.signal,
  });
  const canceled = assert.rejects(prefetch, { name: "AbortError" });

  try {
    await started.promise;
    const registrations = await fetch(new URL("/__wait-until-count", origin));
    assert.equal(await registrations.json(), 1);
    controller.abort();
    await canceled;
    const navigation = fetch(new URL("/facilities", origin));
    const anotherPrefetch = fetch(new URL("/tag/rainy-day", origin), {
      headers: { RSC: "1", "Next-Router-Prefetch": "1" },
    });
    // Keep the asset reads in flight while the other HTTP requests arrive.
    await delay(100);
    releaseAssets.resolve();
    const responses = await Promise.all([navigation, anotherPrefetch]);
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), expectedCanon);
    }
    assert.equal(reads, assets.size);

    const warm = await fetch(new URL("/auth/login", origin));
    assert.deepEqual(await warm.json(), expectedCanon);
    assert.equal(reads, assets.size);
  } finally {
    controller.abort();
    releaseAssets.resolve();
    await canceled;
  }
});

test("a failed asset load leaves the next request able to initialize canon", { timeout: 15000 }, async (t) => {
  let fail = true;
  const origin = await startWorker(t, (request) => {
    const path = new URL(request.url).pathname;
    if (path === manifest.facilitiesMetadataPath && fail) {
      fail = false;
      return new Response(null, { status: 503 });
    }
    return Response.json(assets.get(path));
  });
  const failed = await fetch(new URL("/facilities", origin));
  assert.equal(failed.status, 500);
  await failed.text();
  const retry = await fetch(new URL("/auth/login", origin));
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), expectedCanon);
});
