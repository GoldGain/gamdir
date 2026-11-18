export type WorkerTaskRow = {
  id: string;
  title: string;
  description: string | null;
  tier_requirement: number;
  category_id: string | null;
  status: string;
  is_sample: boolean;
};

/** Catalog cards are summaries only, regardless of the viewer's qualification. */
export function taskCardView(task: WorkerTaskRow, category: string, verified: boolean) {
  return {
    id: task.id,
    title: task.title,
    category,
    description: task.description ?? "",
    tier: task.tier_requirement,
    verified,
    isSample: task.is_sample,
  };
}
