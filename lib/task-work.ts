export type WorkType = "image" | "text" | "audio" | "video" | "response";
export type AnnotationTool = "box" | "polygon" | "keypoint" | "lidar" | "video_scrub" | "text";

export const WORK_TYPES: WorkType[] = ["image", "text", "audio", "video", "response"];

export const WORK_TYPE_META: Record<WorkType, { label: string; tool: string; short: string; accent: string; tint: string }> = {
  image: { label: "Image annotation", tool: "Bounding-box studio", short: "Image", accent: "#7db4ff", tint: "border-[#7db4ff]/30 bg-[#7db4ff]/[.08] text-[#b8d6ff]" },
  text: { label: "Text & NLP", tool: "Entity highlighting workbench", short: "Text", accent: "#5be0cd", tint: "border-[#2ee6c8]/30 bg-[#2ee6c8]/[.08] text-[#8bf1e2]" },
  audio: { label: "Audio annotation", tool: "Timeline & transcript studio", short: "Audio", accent: "#f0c36b", tint: "border-amber-300/30 bg-amber-300/[.08] text-amber-100" },
  video: { label: "Video annotation", tool: "Segment review studio", short: "Video", accent: "#c4a7ff", tint: "border-[#c4a7ff]/30 bg-[#c4a7ff]/[.08] text-[#e2d4ff]" },
  response: { label: "Response evaluation", tool: "Rubric review workbench", short: "Evaluation", accent: "#ff9db5", tint: "border-rose-300/30 bg-rose-300/[.08] text-rose-100" },
};

export function isWorkType(value: string | null | undefined): value is WorkType {
  return typeof value === "string" && (WORK_TYPES as string[]).includes(value);
}

export type TicketStatus = "pending" | "in_progress" | "submitted" | "approved" | "revision" | "rejected" | "cancelled";

export const REJECTED_TASK_MESSAGE = "Task Rejected - You cannot retry this task.";

export const TICKET_STATUS_META: Record<TicketStatus, { label: string; tone: string; dot: string }> = {
  pending: { label: "Pending", tone: "border-white/12 bg-white/[.04] text-slate-300", dot: "bg-slate-400" },
  in_progress: { label: "In Progress", tone: "border-[#7db4ff]/30 bg-[#7db4ff]/[.08] text-[#b8d6ff]", dot: "bg-[#7db4ff]" },
  submitted: { label: "Submitted", tone: "border-amber-300/30 bg-amber-300/[.08] text-amber-100", dot: "bg-amber-300" },
  approved: { label: "Approved", tone: "border-[#2ee6c8]/30 bg-[#2ee6c8]/[.08] text-[#8bf1e2]", dot: "bg-[#2ee6c8]" },
  revision: { label: "Correction requested", tone: "border-rose-300/30 bg-rose-300/[.08] text-rose-100", dot: "bg-rose-400" },
  rejected: { label: "Task Rejected", tone: "border-red-400/40 bg-red-500/[.12] text-red-100", dot: "bg-red-500" },
  cancelled: { label: "Cancelled", tone: "border-white/10 bg-white/[.03] text-slate-500", dot: "bg-slate-600" },
};

export function ticketStatus(assignmentStatus: string, submissionStatus?: string | null): TicketStatus {
  if (submissionStatus === "rejected") return "rejected";
  if (submissionStatus === "approved" || assignmentStatus === "completed") return "approved";
  if (submissionStatus === "submitted" || assignmentStatus === "submitted") return "submitted";
  if (assignmentStatus === "cancelled") return "cancelled";
  if (submissionStatus === "revision_requested") return "revision";
  if (assignmentStatus === "in_progress") return "in_progress";
  return "pending";
}

export function ticketStatusMeta(assignmentStatus: string, submissionStatus?: string | null) {
  const status = ticketStatus(assignmentStatus, submissionStatus);
  return { status, ...TICKET_STATUS_META[status] };
}

export function ticketCode(projectCode: string | null | undefined, assignmentId: string) {
  if (projectCode) return projectCode;
  return `GD-${assignmentId.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/**
 * Turns stored instruction text into display-ready text.
 * Older admin imports stored the two characters "\" and "n" instead of a line break,
 * which made every brief look like "1. Read the brief.\n2. Apply labels". Normalising
 * here (and in the seed migration) keeps legacy rows readable without rewriting copy.
 */
export function normalizeInstructionText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n")
    .replace(/\\t/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type InstructionBlock = { type: "paragraph" | "bullet" | "numbered"; text: string };

/** Splits a paragraph or list into renderable blocks for the brief and task descriptions. */
export function instructionBlocks(value: string | null | undefined): InstructionBlock[] {
  const text = normalizeInstructionText(value);
  if (!text) return [];
  const blocks: InstructionBlock[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) { blocks.push({ type: "bullet", text: bullet[1].trim() }); continue; }
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (numbered) { blocks.push({ type: "numbered", text: numbered[1].trim() }); continue; }
    blocks.push({ type: "paragraph", text: line });
  }
  return blocks;
}

/** Splits admin-authored instructions into scannable steps without inventing content. */
export function instructionSteps(instructions: string | null | undefined): { title: string; body: string }[] {
  const text = normalizeInstructionText(instructions);
  if (!text) return [];
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const numbered = lines.filter((line) => /^(\d+[.)]|[-*•])\s+/.test(line));
  if (numbered.length >= 2) {
    return numbered.map((line, index) => {
      const body = line.replace(/^(\d+[.)]|[-*•])\s+/, "");
      const [head, ...rest] = body.split(/\s[-–—:]\s/);
      const hasHead = rest.length > 0 && head.length <= 70;
      return { title: hasHead ? head : `Step ${index + 1}`, body: hasHead ? rest.join(" - ") : body };
    });
  }
  const paragraphs = text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  if (paragraphs.length > 1) {
    return paragraphs.map((body, index) => ({ title: `Step ${index + 1}`, body }));
  }
  return [{ title: "Task brief", body: text }];
}

export type BoxAnnotation = { id: string; x: number; y: number; width: number; height: number; label: string; note?: string };
export type PolygonAnnotation = { id: string; points: { x: number; y: number }[]; label: string; closed?: boolean; note?: string };
export type KeypointAnnotation = { id: string; x: number; y: number; label: string; visibility: "visible" | "occluded" | "not_visible" | "outside"; note?: string };
export type LidarBoxAnnotation = { id: string; x: number; y: number; z: number; width: number; depth: number; height: number; rotation?: number; label: string; note?: string };
export type TextSpan = { id: string; start: number; end: number; label: string; text: string };
export type MediaSegment = { id: string; start: number; end: number; label: string; text?: string };

export type SubmissionPayload = {
  boxes?: BoxAnnotation[];
  polygons?: PolygonAnnotation[];
  keypoints?: KeypointAnnotation[];
  lidarBoxes?: LidarBoxAnnotation[];
  spans?: TextSpan[];
  segments?: MediaSegment[];
  transcript?: string;
  overallNotes?: string;
  rubric?: string;
  version: number;
};

/**
 * Keep only the annotation array for the active workspace. Revision drafts can
 * contain hidden annotations from a previous tool or task schema; carrying
 * those forward can make a valid current-surface submission fail label checks.
 */
export function activeSubmissionAnnotations(input: {
  workType: string;
  annotationTool: string | null;
  boxes: BoxAnnotation[];
  polygons: PolygonAnnotation[];
  keypoints: KeypointAnnotation[];
  lidarBoxes: LidarBoxAnnotation[];
  spans: TextSpan[];
  segments: MediaSegment[];
}): Pick<SubmissionPayload, "boxes" | "polygons" | "keypoints" | "lidarBoxes" | "spans" | "segments"> {
  const empty = { boxes: [], polygons: [], keypoints: [], lidarBoxes: [], spans: [], segments: [] };
  if (input.workType === "image") {
    if (input.annotationTool === "polygon") return { ...empty, polygons: input.polygons };
    if (input.annotationTool === "keypoint") return { ...empty, keypoints: input.keypoints };
    if (input.annotationTool === "lidar") return { ...empty, lidarBoxes: input.lidarBoxes };
    return { ...empty, boxes: input.boxes };
  }
  if (input.workType === "text" || input.workType === "response") return { ...empty, spans: input.spans };
  if (input.workType === "audio" || input.workType === "video") return { ...empty, segments: input.segments };
  return empty;
}

export type EvidenceFile = { path: string; name: string; size: number; type: string };

export function validateSubmission(input: {
  workType: WorkType;
  annotationTool?: AnnotationTool | null;
  boxes: BoxAnnotation[];
  polygons?: PolygonAnnotation[];
  keypoints?: KeypointAnnotation[];
  lidarBoxes?: LidarBoxAnnotation[];
  spans: TextSpan[];
  segments: MediaSegment[];
  evidence: EvidenceFile[];
  requiresUpload: boolean;
}): string | null {
  if (input.workType === "image" && input.annotationTool === "polygon" && (input.polygons?.length ?? 0) === 0) return "Complete at least one closed polygon before submitting.";
  if (input.workType === "image" && input.annotationTool === "keypoint" && (input.keypoints?.length ?? 0) === 0) return "Place at least one labelled keypoint before submitting.";
  if (input.workType === "image" && input.annotationTool === "lidar" && (input.lidarBoxes?.length ?? 0) === 0) return "Place at least one 3D box before submitting.";
  if (input.workType === "image" && (!input.annotationTool || input.annotationTool === "box") && input.boxes.length === 0) return "Draw at least one labelled bounding box before submitting.";
  if ((input.workType === "text" || input.workType === "response") && input.spans.length === 0) return "Highlight at least one labelled entity before submitting.";
  if ((input.workType === "audio" || input.workType === "video") && input.segments.length === 0) {
    return "Create at least one labelled segment. Uploading a file alone does not count as an annotation.";
  }
  if (input.requiresUpload && input.evidence.length === 0) return "This task requires an uploaded file. Attach it before submitting.";
  if (input.boxes.some((box) => box.width < 2 || box.height < 2)) return "One of the boxes is too small. Resize it to cover the full object.";
  return null;
}

export function normalizeLabelSet(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === "string" ? item.trim() : "")).filter(Boolean).slice(0, 30);
}

export function formatDuration(seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(safe / 60);
  const rest = Math.floor(safe % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** Minimal RFC-4180-style CSV parser used by the admin bulk importer. */
export function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') { field += '"'; index += 1; }
        else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === ",") { row.push(field); field = ""; continue; }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = []; field = "";
      continue;
    }
    field += char;
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

const WORK_TYPE_ALIASES: Record<string, WorkType> = {
  image: "image", images: "image", vision: "image", "bounding box": "image", bounding_box: "image",
  text: "text", nlp: "text", "text annotation": "text", "text & nlp": "text",
  audio: "audio", voice: "audio", speech: "audio",
  video: "video", "video review": "video",
  response: "response", evaluation: "response", rlhf: "response", "model evaluation": "response",
};

export function normalizeWorkType(value: string | null | undefined, fallback: WorkType = "text"): WorkType {
  const key = (value ?? "").trim().toLowerCase();
  if (!key) return fallback;
  return WORK_TYPE_ALIASES[key] ?? fallback;
}

export type ImportedTask = {
  title: string;
  description: string;
  instructions: string;
  category_id: string | null;
  tier_requirement: number;
  pay_rate_usd: number;
  is_sample: boolean;
  work_type: WorkType;
  media_url: string | null;
  source_text: string | null;
  label_set: string[];
  requires_upload: boolean;
};

export function tasksFromCsv(text: string, categories: { id: string; name: string }[]): { tasks: ImportedTask[]; errors: string[] } {
  const rows = parseCsv(text);
  const errors: string[] = [];
  if (rows.length < 2) return { tasks: [], errors: ["The CSV needs a header row and at least one task."] };
  const headers = rows[0].map((header) => header.trim().toLowerCase().replace(/\s+/g, "_"));
  const index = (name: string) => headers.indexOf(name);
  const required = ["title", "instructions"];
  for (const name of required) if (index(name) === -1) errors.push(`Missing required column: ${name}.`);
  if (errors.length) return { tasks: [], errors };

  const categoryByName = new Map(categories.map((category) => [category.name.trim().toLowerCase(), category.id]));
  const tasks: ImportedTask[] = [];
  rows.slice(1).forEach((row, rowIndex) => {
    const cell = (name: string) => (index(name) >= 0 ? (row[index(name)] ?? "").trim() : "");
    const title = cell("title");
    if (!title) { errors.push(`Row ${rowIndex + 2}: title is empty.`); return; }
    const categoryName = cell("category");
    const categoryId = cell("category_id") || (categoryName ? categoryByName.get(categoryName.toLowerCase()) ?? "" : "");
    const workTypeRaw = cell("work_type") || categoryName;
    const rate = Number.parseFloat(cell("pay_rate_usd") || cell("rate") || "0");
    const tier = Number.parseInt(cell("tier_requirement") || cell("tier") || "1", 10);
    const labels = (cell("label_set") || cell("labels")).split(/[;|]/).map((label) => label.trim()).filter(Boolean);
    const media = cell("media_url") || null;
    const source = cell("source_text") || null;
    const workType = normalizeWorkType(workTypeRaw, media ? "image" : "text");
    if (!Number.isFinite(rate) || rate < 0) errors.push(`Row ${rowIndex + 2}: invalid rate.`);
    if (!Number.isFinite(tier) || tier < 1 || tier > 5) errors.push(`Row ${rowIndex + 2}: tier must be 1-5.`);
    if (categoryName && !categoryId) errors.push(`Row ${rowIndex + 2}: unknown category "${categoryName}".`);
    if (["image", "audio", "video"].includes(workType) && !media) errors.push(`Row ${rowIndex + 2}: ${workType} tasks need a media_url.`);
    if (["text", "response"].includes(workType) && !source) errors.push(`Row ${rowIndex + 2}: ${workType} tasks need source_text.`);
    tasks.push({
      title,
      description: cell("description"),
      instructions: cell("instructions"),
      category_id: categoryId || null,
      tier_requirement: Number.isFinite(tier) ? tier : 1,
      pay_rate_usd: Number.isFinite(rate) ? rate : 0,
      is_sample: !["false", "0", "no"].includes(cell("is_sample").toLowerCase()) ? true : false,
      work_type: workType,
      media_url: media,
      source_text: source,
      label_set: labels,
      requires_upload: ["true", "1", "yes"].includes(cell("requires_upload").toLowerCase()),
    });
  });
  return { tasks, errors };
}

export function tasksFromJson(text: string): { tasks: ImportedTask[]; errors: string[] } {
  try {
    const parsed = JSON.parse(text) as unknown;
    const rows = Array.isArray(parsed) ? parsed : null;
    if (!rows) return { tasks: [], errors: ["The JSON must be an array of task objects."] };
    const tasks: ImportedTask[] = [];
    const errors: string[] = [];
    rows.slice(0, 200).forEach((raw, index) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      const workType = normalizeWorkType(typeof item.work_type === "string" ? item.work_type : "", "text");
      const title = String(item.title ?? "").trim();
      const instructions = String(item.instructions ?? "").trim();
      if (!title || !instructions) {
        errors.push(`Row ${index + 1}: title and instructions are required.`);
        return;
      }
      tasks.push({
        title,
        description: String(item.description ?? "").trim(),
        instructions,
        category_id: typeof item.category_id === "string" && item.category_id ? item.category_id : null,
        tier_requirement: Number.isFinite(Number(item.tier_requirement)) ? Number(item.tier_requirement) : 1,
        pay_rate_usd: Number.isFinite(Number(item.pay_rate_usd)) ? Number(item.pay_rate_usd) : 0,
        is_sample: item.is_sample !== false,
        work_type: workType,
        media_url: typeof item.media_url === "string" && item.media_url ? item.media_url : null,
        source_text: typeof item.source_text === "string" && item.source_text ? item.source_text : null,
        label_set: normalizeLabelSet(item.label_set),
        requires_upload: item.requires_upload === true,
      });
    });
    return { tasks, errors };
  } catch (error) {
    return { tasks: [], errors: [error instanceof Error ? error.message : "The JSON could not be parsed."] };
  }
}
