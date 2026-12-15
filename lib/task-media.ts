export type TaskMediaKind = "image" | "audio" | "video";
export type TaskMediaErrorCode = "missing_source" | "load_failed" | "load_timeout" | "decode_failed" | "playback_failed";
export type TaskMediaFailure = { code: TaskMediaErrorCode; attempts: number };
export type TaskMediaContext = { assignmentId?: string };

export class TaskImageError extends Error {
  constructor(public readonly code: TaskMediaErrorCode, public readonly attempts: number) {
    super("The task image could not be loaded.");
    this.name = "TaskImageError";
  }
}

const abortError = () => new DOMException("Media loading cancelled.", "AbortError");

/** One owned request at a time; all handlers, timers and in-flight loads are released on cancellation. */
export async function loadTaskImage(url: string | null, options: {
  signal: AbortSignal;
  timeoutMs?: number;
  retryDelaysMs?: readonly number[];
  createImage?: () => HTMLImageElement;
  onAttempt?: (attempt: number) => void;
}): Promise<HTMLImageElement> {
  const { signal, timeoutMs = 10_000, retryDelaysMs = [500, 1500], createImage = () => new Image(), onAttempt } = options;
  if (signal.aborted) throw abortError();
  if (!url?.trim()) throw new TaskImageError("missing_source", 0);
  let failure: TaskMediaErrorCode = "load_failed";
  for (let attempt = 1; attempt <= retryDelaysMs.length + 1; attempt++) {
    if (signal.aborted) throw abortError();
    onAttempt?.(attempt);
    try {
      return await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = createImage();
        let settled = false;
        let decoding = false;
        let timer: ReturnType<typeof setTimeout>;
        const cleanup = () => {
          clearTimeout(timer);
          image.onload = null;
          image.onerror = null;
          signal.removeEventListener("abort", cancel);
        };
        const finish = (error?: TaskImageError | DOMException) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (error) { image.removeAttribute("src"); reject(error); }
          else resolve(image);
        };
        const cancel = () => finish(abortError());
        signal.addEventListener("abort", cancel, { once: true });
        timer = setTimeout(() => finish(new TaskImageError("load_timeout", attempt)), timeoutMs);
        image.crossOrigin = "anonymous";
        image.onload = () => {
          if (decoding || settled) return;
          if (!image.naturalWidth || !image.naturalHeight) { finish(new TaskImageError("decode_failed", attempt)); return; }
          decoding = true;
          // decode remains under the same timeout; stale resolutions cannot publish a cancelled image.
          if (typeof image.decode === "function") {
            void image.decode().then(() => finish(), () => finish(new TaskImageError("decode_failed", attempt)));
          } else finish();
        };
        image.onerror = () => finish(new TaskImageError("load_failed", attempt));
        try { image.src = url; } catch { finish(new TaskImageError("load_failed", attempt)); }
      });
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) throw abortError();
      failure = error instanceof TaskImageError ? error.code : "load_failed";
      if (attempt > retryDelaysMs.length) throw new TaskImageError(failure, attempt);
      await new Promise<void>((resolve, reject) => {
        const cancel = () => { clearTimeout(timer); reject(abortError()); };
        const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, retryDelaysMs[attempt - 1]);
        signal.addEventListener("abort", cancel, { once: true });
        if (signal.aborted) { signal.removeEventListener("abort", cancel); cancel(); }
      });
    }
  }
  throw new TaskImageError(failure, retryDelaysMs.length + 1);
}

/** SVG CTM handles responsive resizing and letterboxing; undo the content group's transform afterwards. */
export function taskMediaPoint(point: { x: number; y: number }, view: { zoom: number; pan: { x: number; y: number } }, width: number, height: number) {
  return {
    x: Math.max(0, Math.min(width, (point.x - view.pan.x) / view.zoom)),
    y: Math.max(0, Math.min(height, (point.y - view.pan.y) / view.zoom)),
  };
}

export function isTaskMediaEditingTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest("input,textarea,select,[contenteditable]:not([contenteditable='false'])"));
}
