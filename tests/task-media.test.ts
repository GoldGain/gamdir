import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
import { loadTaskImage, TaskImageError, taskMediaPoint } from "@/lib/task-media";
import { parseTaskMediaReport, redactTaskMediaUrl } from "@/lib/task-media-errors";
import * as taskWork from "@/lib/task-work";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Outcome = "ready" | "error" | "timeout" | "decode_error" | "decode_timeout";
function imageFactory(outcomes: Outcome[]) {
  const images: { crossOrigin: string; onload: (() => void) | null; onerror: (() => void) | null; removed: boolean; naturalWidth: number; naturalHeight: number; decode: () => Promise<void>; src: string }[] = [];
  return { images, createImage: () => {
    const outcome = outcomes[images.length] ?? outcomes.at(-1)!;
    let src = "";
    const image = {
      crossOrigin: "", onload: null as (() => void) | null, onerror: null as (() => void) | null,
      naturalWidth: 2816, naturalHeight: 1584, removed: false,
      decode: () => outcome === "decode_timeout" ? new Promise<void>(() => undefined) : outcome === "decode_error" ? Promise.reject(new Error("private URL must not leak")) : Promise.resolve(),
      get src() { return src; },
      set src(value: string) {
        assert.equal(image.crossOrigin, "anonymous", "CORS must be configured before src");
        src = value;
        if (outcome !== "timeout") queueMicrotask(() => outcome === "error" ? image.onerror?.() : image.onload?.());
      },
      removeAttribute(name: string) { if (name === "src") { src = ""; image.removed = true; } },
    };
    images.push(image);
    return image as unknown as HTMLImageElement;
  } };
}

test("image source is loaded anonymously at its natural dimensions", async () => {
  const fake = imageFactory(["ready"]);
  const image = await loadTaskImage("https://example.test/source.jpg", { signal: new AbortController().signal, createImage: fake.createImage });
  assert.equal(image.naturalWidth, 2816); assert.equal(image.naturalHeight, 1584);
  assert.equal(fake.images[0].onload, null); assert.equal(fake.images[0].onerror, null);
});

test("transient CORS/network errors retry exactly within the bounded budget", async () => {
  const fake = imageFactory(["error", "error", "ready"]); const attempts: number[] = [];
  await loadTaskImage("https://example.test/image", { signal: new AbortController().signal, createImage: fake.createImage, retryDelaysMs: [1, 1], onAttempt: (value) => attempts.push(value) });
  assert.deepEqual(attempts, [1, 2, 3]); assert.equal(fake.images.length, 3);
  assert.ok(fake.images[0].removed && fake.images[1].removed);
});

test("exhausted image loading returns a clean failure, never a raw source error", async () => {
  const fake = imageFactory(["error"]);
  await assert.rejects(loadTaskImage("https://example.test/private?token=secret", { signal: new AbortController().signal, createImage: fake.createImage, retryDelaysMs: [0, 0] }), (error: unknown) => {
    assert.ok(error instanceof TaskImageError); assert.equal(error.code, "load_failed"); assert.equal(error.attempts, 3);
    assert.doesNotMatch(error.message, /secret|example/); return true;
  });
  assert.equal(fake.images.length, 3); assert.ok(fake.images.every((image) => image.removed && image.onload === null && image.onerror === null));
});

for (const outcome of ["timeout", "decode_timeout", "decode_error"] as const) {
  test(`image ${outcome} stays within its timed retry budget`, async () => {
    const fake = imageFactory([outcome]);
    await assert.rejects(loadTaskImage("https://example.test/image", { signal: new AbortController().signal, createImage: fake.createImage, timeoutMs: 5, retryDelaysMs: [0, 0] }), (error: unknown) => {
      assert.ok(error instanceof TaskImageError); assert.equal(error.attempts, 3);
      assert.equal(error.code, outcome === "decode_error" ? "decode_failed" : "load_timeout"); return true;
    });
    assert.equal(fake.images.length, 3); assert.ok(fake.images.every((image) => image.removed));
  });
}

test("abort releases an in-flight image and cannot publish a stale load", async () => {
  const fake = imageFactory(["timeout"]); const controller = new AbortController();
  const loading = loadTaskImage("https://example.test/old", { signal: controller.signal, createImage: fake.createImage });
  const staleLoad = fake.images[0].onload!; controller.abort(); staleLoad();
  await assert.rejects(loading, { name: "AbortError" });
  assert.equal(fake.images.length, 1); assert.equal(fake.images[0].onload, null); assert.ok(fake.images[0].removed);
});

test("abort during backoff prevents any next attempt", async () => {
  const fake = imageFactory(["error"]); const controller = new AbortController();
  const loading = loadTaskImage("https://example.test/image", { signal: controller.signal, createImage: fake.createImage, retryDelaysMs: [100, 100] });
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(loading, { name: "AbortError" }); assert.equal(fake.images.length, 1);
});

test("missing and already-cancelled sources do not initiate network loading", async () => {
  const fake = imageFactory(["ready"]); const controller = new AbortController();
  await assert.rejects(loadTaskImage(null, { signal: controller.signal, createImage: fake.createImage }), { code: "missing_source", attempts: 0 });
  controller.abort(); await assert.rejects(loadTaskImage("https://example.test/image", { signal: controller.signal, createImage: fake.createImage }), { name: "AbortError" });
  assert.equal(fake.images.length, 0);
});

test("responsive image coordinates reverse actual content zoom and pan", () => {
  assert.deepEqual(taskMediaPoint({ x: 800, y: 400 }, { zoom: 2, pan: { x: 100, y: 50 } }, 2816, 1584), { x: 350, y: 175 });
  assert.deepEqual(taskMediaPoint({ x: -5, y: 9000 }, { zoom: 1, pan: { x: 0, y: 0 } }, 2816, 1584), { x: 0, y: 1584 });
});

test("diagnostic input is bounded, typed and never trusts client identity or URLs", () => {
  const body = { assignmentId: randomUUID(), mediaKind: "image", errorCode: "load_failed", attempts: 3, userId: "forged", mediaUrl: "https://evil.test" };
  assert.deepEqual(parseTaskMediaReport(body), { assignmentId: body.assignmentId, mediaKind: "image", errorCode: "load_failed", attempts: 3 });
  for (const patch of [{ assignmentId: "bad" }, { mediaKind: "html" }, { errorCode: "raw stack" }, { attempts: 4 }, { attempts: -1 }, { attempts: 1.5 }, { attempts: "3" }]) assert.equal(parseTaskMediaReport({ ...body, ...patch }), null);
  assert.equal(parseTaskMediaReport(null), null); assert.equal(parseTaskMediaReport([]), null);
  assert.equal(redactTaskMediaUrl("https://name:password@example.test/image?token=secret#private"), "https://example.test/image");
  assert.equal(redactTaskMediaUrl("javascript:alert(1)"), null); assert.equal(redactTaskMediaUrl(null), null);
});

// Shallow handler execution with deterministic hooks: deliberately invoke disabled controls,
// proving callback guards work independently of the browser's disabled attribute.
type Node = { type: unknown; props: Record<string, any> };
function renderWorker(path: string, props: Record<string, unknown>, selectExisting = false) {
  const changes: unknown[] = [];
  const updates: { index: number; initial: unknown; next: unknown }[] = [];
  let stateIndex = 0;
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  const react = {
    useRef: (value: unknown) => ({ current: value }),
    useState: (initial: unknown) => { const index = stateIndex++; return [selectExisting && index === 3 ? "existing" : typeof initial === "function" ? (initial as () => unknown)() : initial, (next: unknown) => updates.push({ index, initial, next })]; },
    useMemo: (fn: () => unknown) => fn(), useCallback: (fn: unknown) => fn, useEffect: () => undefined,
  };
  const ready = { image: { naturalWidth: 2816, naturalHeight: 1584, src: "https://example.test/source" }, status: "ready", retry: () => undefined, reportStatus: "unavailable" };
  const module = { exports: {} as { default?: (props: Record<string, unknown>) => Node } };
  const require = (name: string) => {
    if (name === "react") return react;
    if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "fragment" };
    if (name === "react-konva") return Object.fromEntries(["Image", "Layer", "Rect", "Stage", "Text", "Transformer"].map((key) => [key, key]));
    if (name === "@/lib/task-media-client") return { useTaskImage: () => ready, useTaskSvgPixelScale: () => 1, useTaskPlayback: () => ({ ...ready, playbackFailed: () => undefined }) };
    if (name === "@/lib/task-media") return { isTaskMediaEditingTarget: () => false, taskMediaPoint };
    if (name === "@/components/worker/task-media-status") return { TaskMediaStatus: "MediaStatus" };
    if (name === "@/lib/task-work") return taskWork;
    throw new Error(`Unexpected runtime import: ${name}`);
  };
  const compiled = ts.transpileModule(source(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(compiled, { require, module, exports: module.exports, crypto: { randomUUID }, console });
  const tree = module.exports.default!({ ...props, onChange: (next: unknown) => changes.push(next), onTranscriptChange: (next: unknown) => changes.push(next) });
  const nodes: Node[] = [];
  const visit = (node: unknown) => { if (Array.isArray(node)) node.forEach(visit); else if (node && typeof node === "object" && "props" in node) { nodes.push(node as Node); visit((node as Node).props.children); } };
  visit(tree);
  return { tree, nodes, changes, updates };
}
const event = (key = "Delete") => ({ key, target: {}, preventDefault() {}, metaKey: false, ctrlKey: false, shiftKey: false });
const existing = { id: "existing", label: "Object", x: 10, y: 10 };

for (const kind of ["polygon", "keypoint", "image", "lidar", "text", "media"] as const) {
  test(`${kind} read-only handlers cannot modify submitted/rejected annotations`, () => {
    const props: Record<string, unknown> = { disabled: true, mediaUrl: "https://example.test/source", imageUrl: "https://example.test/source", labels: ["Object"],
      polygons: [{ ...existing, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }],
      keypoints: [{ ...existing, visibility: "visible" }], boxes: [{ ...existing, z: 0, width: 4, depth: 2, height: 2 }], points: [],
      text: "hello world", spans: [{ ...existing, start: 0, end: 5, text: "hello" }],
      kind: "audio", segments: [{ ...existing, start: 0, end: 1 }], transcript: "existing" };
    const { tree, nodes, changes } = renderWorker(`components/worker/${kind === "lidar" ? "lidar-viewer" : `${kind}-annotator`}.tsx`, props, kind === "image");
    tree.props.onKeyDown?.(event()); tree.props.onKeyDown?.(event("ArrowRight"));
    for (const node of nodes) {
      if (node.type === "svg") node.props.onKeyDown?.(event());
      if (node.type === "button" && ["Remove", "Add 3D box", "Undo", "Redo", "Finish polygon", "+ Add segment"].includes(node.props.children)) node.props.onClick?.();
      if (node.type === "input" || node.type === "select" || node.type === "textarea") node.props.onChange?.({ target: { value: "changed" } });
    }
    assert.deepEqual(changes, []);
    if (kind === "image") assert.equal(nodes.some((node) => node.type === "Transformer"), false, "read-only boxes have no resize handles");
    if (kind === "polygon" || kind === "keypoint") {
      const image = nodes.find((node) => node.type === "image" && node.props.href === "https://example.test/source")!;
      assert.ok(image);
      assert.equal(image.props.width, 1000); assert.equal(image.props.height, 620);
      assert.equal(image.props.preserveAspectRatio, "xMidYMid meet");
      assert.equal(nodes.find((node) => node.type === "svg")!.props.viewBox, "0 0 1000 620", "HD source dimensions must not reinterpret historical coordinates");
    }
  });
}

test("LiDAR creation is available and produces a labelled editable 3D box", () => {
  const { nodes, changes } = renderWorker("components/worker/lidar-viewer.tsx", { disabled: false, boxes: [], points: [], labels: ["Vehicle"] });
  nodes.find((node) => node.type === "button" && node.props.children === "Add 3D box")!.props.onClick();
  assert.equal(changes.length, 1);
  const [box] = changes[0] as taskWork.LidarBoxAnnotation[];
  assert.equal(box.label, "Vehicle"); assert.ok(box.width > 0 && box.depth > 0 && box.height > 0);
});

test("polygon, keypoint and LiDAR history captures the old value before deferred React updates", () => {
  const polygons = [{ ...existing, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }];
  const polygon = renderWorker("components/worker/polygon-annotator.tsx", { disabled: false, mediaUrl: "https://example.test/source", polygons, labels: ["Object"] });
  polygon.nodes.find((node) => node.type === "svg")!.props.onKeyDown(event());
  const polygonHistory = polygon.updates.find((update) => update.index === 8)!;
  assert.equal((polygonHistory.next as (value: unknown) => unknown[][])(polygonHistory.initial)[0], polygons);
  assert.equal((polygon.changes[0] as unknown[]).length, 0);

  const keypoints = [{ ...existing, visibility: "visible" }];
  const keypoint = renderWorker("components/worker/keypoint-annotator.tsx", { disabled: false, mediaUrl: "https://example.test/source", keypoints });
  keypoint.nodes.find((node) => node.type === "input")!.props.onChange({ target: { value: "edited" } });
  const keypointHistory = keypoint.updates.find((update) => update.index === 3)!;
  assert.equal((keypointHistory.next as (value: unknown) => unknown[][])(keypointHistory.initial)[0], keypoints);

  const boxes: taskWork.LidarBoxAnnotation[] = [];
  const lidar = renderWorker("components/worker/lidar-viewer.tsx", { disabled: false, boxes, points: [], labels: ["Vehicle"] });
  lidar.nodes.find((node) => node.type === "button" && node.props.children === "Add 3D box")!.props.onClick();
  const lidarHistory = lidar.updates.find((update) => update.index === 5)!;
  assert.equal((lidarHistory.next as (value: unknown) => unknown[][])(lidarHistory.initial)[0], boxes);
});

test("worker workspace passes real media URLs and retains permanent rejection UI", () => {
  const workspace = source("components/worker/task-workspace.tsx");
  assert.match(workspace, /<PolygonAnnotator mediaUrl=\{task\.mediaUrl\} assignmentId=\{task\.assignmentId\}/);
  assert.match(workspace, /<KeypointAnnotator mediaUrl=\{task\.mediaUrl\} assignmentId=\{task\.assignmentId\}/);
  assert.match(workspace, /<LidarViewer mediaUrl=\{task\.mediaUrl\} assignmentId=\{task\.assignmentId\}/);
  const lidar = source("components/worker/lidar-viewer.tsx");
  assert.match(lidar, /useTaskImage\(mediaUrl, assignmentId\)/);
  assert.match(lidar, /LiDAR source image reference/);
  assert.match(lidar, /<img src=\{media\.image\.src\} crossOrigin="anonymous"/);
  assert.match(lidar, /const locked = disabled \|\| media\.status !== "ready"/);
  assert.match(workspace, /if \(readOnly \|\| submitting\) return/);
  assert.match(workspace, /if \(readOnly \|\| started\.current/);
  assert.match(workspace, /border-red-400\/40 bg-red-500/);
  assert.match(workspace, /This rejection is permanent/);
  assert.match(workspace, /Segmentation studio/);
});

test("diagnostics route authenticates, validates ownership and restricts log reads to admins", () => {
  const route = source("app/api/task-media-errors/route.ts");
  assert.match(route, /await currentUserId\(\)/); assert.match(route, /status: 401/);
  assert.match(route, /\.eq\("id", report\.assignmentId\)\.eq\("user_id", userId\)/);
  assert.match(route, /task\.work_type !== report\.mediaKind/);
  assert.match(route, /media_url: redactTaskMediaUrl\(task\.media_url\)/);
  assert.match(route, /profile\?\.role !== "admin"/); assert.match(route, /status: 403/);
  assert.match(route, /onConflict: "assignment_id,media_kind,error_code"/);
  assert.doesNotMatch(route, /body\.userId|report\.mediaUrl/);
  const sql = source("supabase/migrations/202612150002_task_media_errors.sql");
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/); assert.match(sql, /REVOKE ALL.*anon, authenticated/);
  assert.doesNotMatch(sql, /UPDATE public\.gamdir_tasks|DELETE FROM|CREATE.*FUNCTION/i);
});
