import type { NewTask, SubTask, Task } from "../db/schema";
import { parseNaturalLanguageTask, type ParsedTaskInput } from "./nlpParser";
import { toDateTimeLocalValue } from "./date";

export interface BulkParsedLine {
  raw: string;
  parsed: ParsedTaskInput;
}

const LIST_PREFIX_REGEX = /^(?:[-*•]\s*\[[ xX]\]\s*|[-*•]\s+|\d+[.)]\s+)/;

/**
 * Parse multi-line clipboard or bulk input text into cleaned task candidates.
 */
export function parseBulkTaskLines(rawText: string): BulkParsedLine[] {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const stripped = line.replace(LIST_PREFIX_REGEX, "").trim();
      const target = stripped || line;
      return {
        raw: target,
        parsed: parseNaturalLanguageTask(target),
      };
    })
    .filter((item) => item.parsed.cleanTitle.length > 0);
}

function formatTaskLineMarkdown(task: Task): string {
  const checkbox = task.isCompleted ? "[x]" : "[ ]";
  const parts: string[] = [`- ${checkbox} ${task.title}`];

  if (task.priority && task.priority !== "medium") {
    parts.push(`!${task.priority}`);
  }
  if (task.category && task.category !== "Semua Tugas" && task.category !== "Umum") {
    parts.push(`#${task.category}`);
  }
  if (task.dueDate) {
    const formatted = toDateTimeLocalValue(task.dueDate).replace("T", " ");
    if (formatted) parts.push(`(tenggat: ${formatted})`);
  }
  if (task.repeatType && task.repeatType !== "none") {
    parts.push(`[rutin: ${task.repeatType}]`);
  }

  const lines: string[] = [parts.join(" ")];

  if (task.description?.trim()) {
    lines.push(`  > ${task.description.trim().replace(/\r?\n/g, "\n  > ")}`);
  }

  const subtasks: SubTask[] = Array.isArray(task.subtasks) ? task.subtasks : [];
  for (const sub of subtasks) {
    lines.push(`  - [${sub.isCompleted ? "x" : " "}] ${sub.title}`);
  }

  return lines.join("\n");
}

/**
 * Export tasks as a structured Markdown document.
 */
export function exportTasksToMarkdown(tasks: Task[], heading = "Pangenget — Daftar Tugas"): string {
  const nowStr = new Date().toLocaleString("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
  });

  const active = tasks.filter((t) => !t.isCompleted);
  const completed = tasks.filter((t) => t.isCompleted);

  const sections: string[] = [
    `# ${heading}`,
    `Diekspor pada: ${nowStr}`,
    `Total: ${tasks.length} tugas (${active.length} aktif, ${completed.length} selesai)`,
    "",
  ];

  if (active.length > 0) {
    sections.push("## Tugas Aktif", "");
    sections.push(...active.map(formatTaskLineMarkdown), "");
  }

  if (completed.length > 0) {
    sections.push("## Tugas Selesai", "");
    sections.push(...completed.map(formatTaskLineMarkdown), "");
  }

  if (tasks.length === 0) {
    sections.push("_Belum ada tugas._");
  }

  return sections.join("\n");
}

export interface PangengetBackupPayload {
  app: "Pangenget";
  version: 1;
  exportedAt: string;
  count: number;
  tasks: Task[];
}

/**
 * Export tasks as a structured JSON backup payload.
 */
export function exportTasksToJson(tasks: Task[]): string {
  const payload: PangengetBackupPayload = {
    app: "Pangenget",
    version: 1,
    exportedAt: new Date().toISOString(),
    count: tasks.length,
    tasks,
  };
  return JSON.stringify(payload, null, 2);
}

const VALID_PRIORITIES = new Set(["low", "medium", "high", "urgent"]);
const VALID_REPEATS = new Set(["none", "daily", "weekdays", "weekly", "monthly"]);

/**
 * Validate and normalize an imported JSON backup string into task creation payloads.
 */
export function parseImportedTasksJson(raw: string): Array<Partial<NewTask> & { title: string }> {
  const parsed: unknown = JSON.parse(raw);
  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && "tasks" in parsed && Array.isArray((parsed as { tasks: unknown }).tasks)
    ? (parsed as { tasks: unknown[] }).tasks
    : null;

  if (!rawList) {
    throw new Error("Format JSON tidak valid. Harus berupa array tugas atau file backup Pangenget.");
  }

  const normalized: Array<Partial<NewTask> & { title: string }> = [];

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if (!title) continue;

    const priority =
      typeof record.priority === "string" && VALID_PRIORITIES.has(record.priority)
        ? (record.priority as NewTask["priority"])
        : "medium";
    const repeatType =
      typeof record.repeatType === "string" && VALID_REPEATS.has(record.repeatType)
        ? (record.repeatType as NewTask["repeatType"])
        : "none";
    const category =
      typeof record.category === "string" && record.category.trim()
        ? record.category.trim()
        : "Semua Tugas";

    let dueDate: Date | null = null;
    if (typeof record.dueDate === "string" || record.dueDate instanceof Date) {
      const d = new Date(record.dueDate);
      if (!Number.isNaN(d.getTime())) dueDate = d;
    }

    const subtasks: SubTask[] = Array.isArray(record.subtasks)
      ? record.subtasks
          .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
          .map((s, idx) => ({
            id: typeof s.id === "string" && s.id ? s.id : `sub-${Date.now()}-${idx}`,
            title: typeof s.title === "string" ? s.title.trim() : "",
            isCompleted: Boolean(s.isCompleted),
          }))
          .filter((s) => s.title.length > 0)
      : [];

    normalized.push({
      title,
      description: typeof record.description === "string" && record.description.trim() ? record.description.trim() : null,
      priority,
      category,
      repeatType,
      dueDate,
      isPinned: Boolean(record.isPinned),
      isCompleted: Boolean(record.isCompleted),
      subtasks,
    });
  }

  if (normalized.length === 0) {
    throw new Error("Tidak ada tugas valid yang ditemukan di file JSON.");
  }

  return normalized;
}

/**
 * Trigger a browser file download for generated text/JSON content.
 */
export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
