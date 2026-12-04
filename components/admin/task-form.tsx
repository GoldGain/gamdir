"use client";

import { useMemo, useRef, useState } from "react";
import { createTask, importTasks, updateTask } from "@/app/admin/actions";
import { Modal, SubmitButton } from "@/components/admin/dialog";
import { fieldClass, primaryButton, quietButton, secondaryButton } from "@/components/admin/ui";
import { uploadFile } from "@/components/worker/evidence-uploader";
import { WORK_TYPES, WORK_TYPE_META, tasksFromCsv, tasksFromJson, type ImportedTask, type WorkType } from "@/lib/task-work";

export type TaskDefaults = {
  id?: string;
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

const EMPTY: TaskDefaults = {
  title: "", description: "", instructions: "", category_id: null, tier_requirement: 1,
  pay_rate_usd: 1.5, is_sample: false, work_type: "text", media_url: null, source_text: null,
  label_set: [], requires_upload: false,
};

const TEMPLATE = `1. Review the source material — read the full brief before labelling anything.
2. Apply the configured labels — label every visible instance using only the provided label set.
3. Check edge cases — mark partial, occluded or ambiguous instances and explain them in the notes.
4. Review your work — confirm each annotation is tight, correctly labelled and free of duplicates.
5. Submit — add reviewer notes and attach any supporting evidence requested in this brief.`;

function AssetUploader({ value, onChange, accept, kindLabel }: { value: string; onChange: (url: string) => void; accept: string; kindLabel: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > 50 * 1024 * 1024) { setError("Task assets must be smaller than 50 MB."); return; }
    setUploading(true);
    try {
      const uploaded = await uploadFile(file, "task-asset", () => undefined);
      if (!uploaded.publicUrl) throw new Error("The asset URL was not returned.");
      onChange(uploaded.publicUrl);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The upload failed.");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="rounded-xl border border-white/[.08] bg-[#081320] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-200">{kindLabel} asset</p>
          <p className="mt-0.5 text-[11px] text-slate-500">Upload a file (stored publicly for assigned workers) or paste an HTTPS URL below.</p>
        </div>
        <input ref={inputRef} type="file" accept={accept} onChange={(event) => void handle(event.target.files?.[0])} className="sr-only" id="task-asset-file" />
        <label htmlFor="task-asset-file" className={`${quietButton} cursor-pointer ${uploading ? "opacity-50" : ""}`}>{uploading ? "Uploading…" : value ? "Replace file" : "Upload file"}</label>
      </div>
      <input name="media_url" value={value} onChange={(event) => onChange(event.target.value.trim())} placeholder="https://…" className={fieldClass} />
      {error && <p role="alert" className="mt-2 text-[11px] text-rose-200">{error}</p>}
      {value && (
        <div className="mt-3 overflow-hidden rounded-lg border border-white/[.08] bg-[#060d16]">
          {/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(value) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value} alt="Task asset preview" className="max-h-52 w-full object-contain" />
          ) : /\.(mp4|webm|mov)(\?|$)/i.test(value) ? (
            <video src={value} controls className="max-h-52 w-full" />
          ) : (
            <audio src={value} controls className="w-full p-2" />
          )}
        </div>
      )}
    </div>
  );
}

export function TaskFormFields({ categories, defaults = EMPTY }: { categories: { id: string; name: string }[]; defaults?: TaskDefaults }) {
  const [workType, setWorkType] = useState<WorkType>(defaults.work_type);
  const [mediaUrl, setMediaUrl] = useState(defaults.media_url ?? "");
  const [labels, setLabels] = useState(defaults.label_set.join(", "));
  const [instructions, setInstructions] = useState(defaults.instructions);
  const [requiresUpload, setRequiresUpload] = useState(defaults.requires_upload);
  const labelList = labels.split(",").map((label) => label.trim()).filter(Boolean).slice(0, 30);
  const meta = WORK_TYPE_META[workType];

  return (
    <div className="space-y-5">
      <input type="hidden" name="work_type" value={workType} />
      <input type="hidden" name="label_set" value={JSON.stringify(labelList)} />

      <section>
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">01 · Task identity</p>
        <div className="mt-2 space-y-3">
          <label className="block text-xs text-slate-300">
            Title
            <input name="title" required minLength={4} maxLength={160} defaultValue={defaults.title} placeholder="Pedestrian & vehicle boundary annotation — urban delivery scenes" className={fieldClass} />
          </label>
          <label className="block text-xs text-slate-300">
            Short description
            <textarea name="description" maxLength={2000} rows={2} defaultValue={defaults.description} placeholder="One or two sentences shown on the work ticket." className={fieldClass} />
          </label>
        </div>
      </section>

      <section>
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">02 · Work surface</p>
        <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Work type">
          {WORK_TYPES.map((type) => (
            <button key={type} type="button" role="radio" aria-checked={workType === type} onClick={() => setWorkType(type)} className={`rounded-lg border px-3 py-2 text-[11px] font-medium transition ${workType === type ? "border-[#2ee6c8]/50 bg-[#2ee6c8]/[.08] text-[#8bf1e2]" : "border-white/10 text-slate-400 hover:text-white"}`}>
              {WORK_TYPE_META[type].label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-slate-500">Workers receive the <span className="text-slate-300">{meta.tool}</span>.</p>

        <div className="mt-3 space-y-3">
          {["image", "audio", "video"].includes(workType) && (
            <AssetUploader value={mediaUrl} onChange={setMediaUrl} accept={workType === "image" ? "image/*" : `${workType}/*`} kindLabel={meta.short} />
          )}
          {["text", "response"].includes(workType) && (
            <label className="block text-xs text-slate-300">
              Source text
              <textarea name="source_text" required minLength={20} maxLength={20000} rows={7} defaultValue={defaults.source_text ?? ""} placeholder={workType === "response" ? "Paste the prompt, the model response(s) and any reference context." : "Paste the text workers will annotate."} className={`${fieldClass} font-mono text-[12px] leading-6`} />
            </label>
          )}
          <label className="block text-xs text-slate-300">
            Labels
            <input value={labels} onChange={(event) => setLabels(event.target.value)} placeholder="PERSON, VEHICLE, LOCATION" className={fieldClass} />
            <span className="mt-1.5 block text-[10px] text-slate-500">Comma-separated. Workers can only apply these labels. {labelList.length > 0 && `${labelList.length} configured.`}</span>
          </label>
          <label className="flex items-start gap-2.5 rounded-lg border border-white/[.07] bg-[#081320] px-3.5 py-3 text-xs leading-5 text-slate-300">
            <input type="checkbox" name="requires_upload" checked={requiresUpload} onChange={(event) => setRequiresUpload(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#2ee6c8]" />
            <span>Require an uploaded file with the submission (corrected output, recording or supporting evidence).</span>
          </label>
        </div>
      </section>

      <section>
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">03 · Routing & pay</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          <label className="text-xs text-slate-300">
            Category
            <select name="category_id" defaultValue={defaults.category_id ?? ""} className={fieldClass}>
              <option value="">General</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-300">
            Tier requirement
            <select name="tier_requirement" defaultValue={String(defaults.tier_requirement)} className={fieldClass}>
              {[1, 2, 3, 4, 5].map((tier) => <option key={tier} value={tier}>Tier {tier}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-300">
            Budget per approved ticket (USD)
            <input name="pay_rate_usd" type="number" min="0" max="100000" step="0.01" defaultValue={defaults.pay_rate_usd} className={fieldClass} />
          </label>
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-mono text-[9px] uppercase tracking-[.16em] text-slate-500">04 · Instructions</p>
          <button type="button" onClick={() => setInstructions(TEMPLATE)} className="text-[10px] font-medium text-[#8bf1e2] hover:underline">Insert step template</button>
        </div>
        <label className="mt-2 block text-xs text-slate-300">
          Step-by-step instructions for the worker
          <textarea name="instructions" required minLength={10} maxLength={12000} rows={8} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="1. …&#10;2. …&#10;3. …" className={`${fieldClass} text-[12px] leading-6`} />
          <span className="mt-1.5 block text-[10px] text-slate-500">Start each step with a number. The workspace turns these into a numbered brief automatically.</span>
        </label>
      </section>

      <label className="flex items-start gap-2.5 rounded-xl border border-white/[.07] bg-[#081320] px-4 py-3 text-xs leading-5 text-slate-300">
        <input type="checkbox" name="is_sample" defaultChecked={defaults.is_sample} className="mt-0.5 h-4 w-4 accent-[#2ee6c8]" />
        <span><span className="font-medium text-white">Practice-only task.</span> Practice tickets are unpaid and excluded from wallet payouts. Leave unchecked for real research work with a rate.</span>
      </label>
    </div>
  );
}

export function CreateTaskDialog({ categories }: { categories: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={primaryButton} aria-haspopup="dialog">+ New task</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Create a work ticket" description="Author the real brief workers will see: instructions, label set, source material and budget. Admins can revise the budget later before approval. New tickets stay out of the public catalog until you mark them public." wide>
        <form action={createTask} className="space-y-5">
          <TaskFormFields categories={categories} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[.07] pt-4">
            <p className="max-w-md text-[11px] leading-5 text-slate-500">The ticket opens immediately for private assignment after creation.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
              <SubmitButton className={primaryButton} pendingLabel="Creating…">Create ticket</SubmitButton>
            </div>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function EditTaskDialog({ categories, task }: { categories: { id: string; name: string }[]; task: TaskDefaults }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={quietButton} aria-haspopup="dialog">Edit</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Edit work ticket" description={task.title} wide>
        <form action={updateTask} className="space-y-5">
          <input type="hidden" name="task_id" value={task.id} />
          <TaskFormFields categories={categories} defaults={task} />
          <div className="flex justify-end gap-2 border-t border-white/[.07] pt-4">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
            <SubmitButton className={primaryButton} pendingLabel="Saving…">Save changes</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function ImportTasksDialog({ categories }: { categories: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => {
    const trimmed = text.trim();
    if (!trimmed) return { tasks: [] as ImportedTask[], errors: [] as string[] };
    return trimmed.startsWith("[") || trimmed.startsWith("{") ? tasksFromJson(trimmed) : tasksFromCsv(trimmed, categories);
  }, [text, categories]);

  const template = "title,description,instructions,category,work_type,pay_rate_usd,tier_requirement,media_url,source_text,label_set,requires_upload,is_sample\n\"Bounding-box QA — delivery scenes\",\"Annotate vehicles and pedestrians\",\"1. Read the brief.\n2. Draw one box per instance.\n3. Submit.\",Image Annotation,image,1.50,1,https://example.com/scene.jpg,,\"VEHICLE;PERSON\",false,false";

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={secondaryButton} aria-haspopup="dialog">Bulk import</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Bulk import work tickets" description="Paste CSV or JSON, or load a file. Up to 200 tickets per import; the whole batch is rejected if any row is invalid." wide>
        <form action={importTasks} className="space-y-4">
          <input type="hidden" name="payload" value={JSON.stringify(parsed.tasks)} />
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" className="sr-only" id="import-file" onChange={async (event) => {
              const file = event.target.files?.[0];
              if (file) setText((await file.text()).slice(0, 500000));
            }} />
            <label htmlFor="import-file" className={`${quietButton} cursor-pointer`}>Load file</label>
            <button type="button" onClick={() => setText(template)} className={quietButton}>Insert CSV template</button>
            <button type="button" onClick={() => setText("")} className="text-[11px] text-slate-500 hover:text-white">Clear</button>
          </div>
          <label className="block text-xs text-slate-300">
            CSV or JSON
            <textarea value={text} onChange={(event) => setText(event.target.value)} rows={10} placeholder='Paste rows here, or use the template.' className={`${fieldClass} font-mono text-[11px] leading-5`} />
          </label>
          <p className="text-[10px] leading-5 text-slate-500">CSV columns: title, description, instructions, category, work_type, pay_rate_usd, tier_requirement, media_url, source_text, label_set (semicolon-separated), requires_upload, is_sample. For image/audio/video tasks, media_url is required; for text tasks, source_text is required.</p>

          {parsed.errors.length > 0 && (
            <ul role="alert" className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-rose-300/25 bg-rose-400/[.07] px-3 py-2 text-[11px] text-rose-100">
              {parsed.errors.slice(0, 12).map((error) => <li key={error}>• {error}</li>)}
            </ul>
          )}
          {parsed.tasks.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-white/[.08]">
              <div className="flex items-center justify-between bg-white/[.03] px-3 py-2 text-[11px] text-slate-400"><span>{parsed.tasks.length} ticket{parsed.tasks.length === 1 ? "" : "s"} ready</span><span>{parsed.tasks.filter((task) => !task.is_sample).length} paid</span></div>
              <ul className="divide-y divide-white/[.06]">
                {parsed.tasks.slice(0, 5).map((task, index) => (
                  <li key={`${task.title}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2 text-[11px]">
                    <span className="truncate text-slate-200">{task.title}</span>
                    <span className="shrink-0 font-mono text-slate-500">{task.work_type} · ${task.pay_rate_usd.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-white/[.07] pt-4">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-xs text-slate-400 hover:text-white">Cancel</button>
            <SubmitButton className={primaryButton} pendingLabel="Importing…" disabled={parsed.tasks.length === 0 || parsed.errors.length > 0}>Import {parsed.tasks.length || ""} tickets</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
