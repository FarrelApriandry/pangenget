import { useState, useEffect, useRef, useCallback } from "react";
import type { Task } from "../db/schema";
import type { UserAnalytics } from "../lib/analytics";
import { authFetch } from "../lib/auth";
import { TaskItem } from "./TaskItem";
import {
  Archive,
  Trash2,
  Copy,
  Check,
  Flame,
  Sparkles,
  FileText,
  FileJson,
  Upload,
  Loader2,
  Clock,
  Trophy,
  Activity,
} from "lucide-react";
import { getStreakData, syncStreakFromServer } from "../utils/streak";
import {
  downloadTextFile,
  exportTasksToJson,
  exportTasksToMarkdown,
  parseImportedTasksJson,
} from "../utils/taskExport";
import {
  fetchTasksWithFallback,
  initOfflineSyncListeners,
  resilientTaskMutation,
  saveTasksSnapshot,
  TASKS_SYNCED_EVENT,
} from "../lib/offlineQueue";

interface HistoryWorkspaceProps {
  initialTasks: Task[];
  initialAnalytics?: UserAnalytics | undefined;
}

const HEATMAP_LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-[#e8ecde]/60 dark:bg-[#20261b] border-[#d5dcce]/60 dark:border-[#333d29]/60",
  1: "bg-[#d3dbc3] dark:bg-[#333d29] border-[#a4ac86]/50 dark:border-[#414833]",
  2: "bg-[#a4ac86] dark:bg-[#414833] border-[#656d4a]/40 dark:border-[#656d4a]",
  3: "bg-[#656d4a] dark:bg-[#656d4a] border-[#414833]/50 dark:border-[#a4ac86]/50",
  4: "bg-[#333d29] dark:bg-[#a4ac86] border-[#333d29] dark:border-[#d3dbc3]",
};

export function HistoryWorkspace({ initialTasks, initialAnalytics }: HistoryWorkspaceProps) {
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [analytics, setAnalytics] = useState<UserAnalytics | undefined>(initialAnalytics);
  const [hoveredDay, setHoveredDay] = useState<UserAnalytics["heatmap"][number] | null>(null);
  const [copied, setCopied] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const loadAnalytics = useCallback(async () => {
    try {
      const res = await authFetch("/api/analytics");
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && json.data) {
        const data = json.data as UserAnalytics;
        setAnalytics(data);
        syncStreakFromServer({
          currentStreak: data.currentStreak,
          longestStreak: data.longestStreak,
          lastCompletedDate: data.lastCompletedDate,
        });
      }
    } catch {
      // Ignore offline errors
    }
  }, []);

  // Sync on auth change & offline queue flush
  useEffect(() => {
    initOfflineSyncListeners();
    if (initialAnalytics) {
      syncStreakFromServer({
        currentStreak: initialAnalytics.currentStreak,
        longestStreak: initialAnalytics.longestStreak,
        lastCompletedDate: initialAnalytics.lastCompletedDate,
      });
    } else {
      void loadAnalytics();
    }

    if (initialTasks.length > 0) {
      void saveTasksSnapshot(initialTasks);
    } else if (typeof navigator !== "undefined" && !navigator.onLine) {
      void fetchTasksWithFallback().then((res) => {
        if (res?.tasks) setTasks(res.tasks);
      });
    }

    const reloadAll = async () => {
      const res = await fetchTasksWithFallback();
      if (res?.tasks) setTasks(res.tasks);
      void loadAnalytics();
    };

    window.addEventListener("pangenget:auth_change", reloadAll);
    window.addEventListener(TASKS_SYNCED_EVENT, reloadAll);
    return () => {
      window.removeEventListener("pangenget:auth_change", reloadAll);
      window.removeEventListener(TASKS_SYNCED_EVENT, reloadAll);
    };
  }, [initialAnalytics, initialTasks, loadAnalytics]);

  const completedTasks = tasks.filter((t) => t.isCompleted);
  const localStreak = getStreakData();
  const streak = analytics
    ? {
        currentStreak: analytics.currentStreak,
        longestStreak: analytics.longestStreak,
        lastCompletedDate: analytics.lastCompletedDate,
      }
    : localStreak;

  // Copy Standup Summary
  const handleCopyStandup = async () => {
    const today = new Date().toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    const completedList = completedTasks
      .map((t) => `• ${t.title}${t.category && t.category !== "Umum" && t.category !== "Semua Tugas" ? ` #${t.category}` : ""}`)
      .join("\n");

    const activeList = tasks
      .filter((t) => !t.isCompleted)
      .map((t) => `• ${t.title}${t.category && t.category !== "Umum" && t.category !== "Semua Tugas" ? ` #${t.category}` : ""}`)
      .join("\n");

    const text =
      `📋 *Pangenget — Ringkasan Harian* (${today})\n` +
      `🔥 *Streak Produktif:* ${streak.currentStreak} Hari Beruntun\n\n` +
      `✅ *Selesai Dikerjakan:*\n${completedList || "• (Belum ada tugas selesai)"}\n\n` +
      `⏳ *Tugas Masih Berjalan:*\n${activeList || "• (Semua tugas sudah beres! 🎉)"}\n\n` +
      `💡 _Dicatat via Pangenget (Fokus, Kerjakan, Bereskan)_`;

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      // Ignore
    }
  };

  // Clear all completed tasks
  const handleClearCompleted = async () => {
    if (completedTasks.length === 0) return;
    if (!window.confirm(`Hapus permanen ${completedTasks.length} tugas yang sudah selesai?`)) return;

    setIsClearing(true);
    setTasks((prev) => prev.filter((t) => !t.isCompleted));

    try {
      const res = await resilientTaskMutation("/api/tasks", {
        method: "DELETE",
        body: { action: "clear_completed" },
      });
      if (!res.ok) throw new Error(res.error);
      void loadAnalytics();
    } catch {
      // Revert if error
      setTasks(initialTasks);
    } finally {
      setIsClearing(false);
    }
  };

  const handleExportMarkdown = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const md = exportTasksToMarkdown(tasks, "Pangenget — Arsip & Daftar Tugas");
    downloadTextFile(`pangenget-riwayat-${dateStamp}.md`, md, "text/markdown;charset=utf-8");
  };

  const handleExportJson = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const json = exportTasksToJson(tasks);
    downloadTextFile(`pangenget-backup-${dateStamp}.json`, json, "application/json;charset=utf-8");
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsImporting(true);
    setImportFeedback(null);

    try {
      const raw = await file.text();
      const importedItems = parseImportedTasksJson(raw);
      let importedCount = 0;
      const createdTasks: Task[] = [];

      for (const item of importedItems) {
        const tempId = `temp-import-${Date.now()}-${importedCount}`;
        const res = await resilientTaskMutation<{ data?: Task }>("/api/tasks", {
          method: "POST",
          body: item,
          tempId,
        });

        if (res.ok) {
          importedCount++;
          if (res.data?.data) {
            createdTasks.push(res.data.data);
          } else {
            createdTasks.push({
              id: tempId,
              userId: null,
              title: item.title,
              description: item.description ?? null,
              isCompleted: Boolean(item.isCompleted),
              isPinned: Boolean(item.isPinned),
              priority: item.priority || "medium",
              category: item.category || "Semua Tugas",
              repeatType: item.repeatType || "none",
              subtasks: item.subtasks || [],
              dueDate: item.dueDate ?? null,
              completedAt: item.isCompleted ? new Date() : null,
              telegramReminded24h: false,
              telegramReminded1h: false,
              createdAt: new Date(),
              updatedAt: new Date(),
            });
          }
        }
      }

      if (createdTasks.length > 0) {
        setTasks((prev) => [...createdTasks, ...prev]);
        void loadAnalytics();
      }

      setImportFeedback({
        type: "success",
        message: `${importedCount} tugas berhasil diimpor dari ${file.name}.`,
      });
    } catch (err) {
      setImportFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Gagal mengimpor file JSON.",
      });
    } finally {
      setIsImporting(false);
    }
  };

  // Restore/uncheck task
  const handleRestoreTask = async (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, isCompleted: false, completedAt: null } : t))
    );

    await resilientTaskMutation(`/api/tasks/${id}`, {
      method: "PATCH",
      body: { isCompleted: false },
    });
    void loadAnalytics();
  };

  const handleDeleteTask = async (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    await resilientTaskMutation(`/api/tasks/${id}`, { method: "DELETE" });
    void loadAnalytics();
  };

  const handleUpdateTask = async (id: string, updates: Partial<Task>) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...updates } : t))
    );
    await resilientTaskMutation(`/api/tasks/${id}`, {
      method: "PATCH",
      body: updates,
    });
  };

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 sm:pb-6 border-b border-[#d5dcce]/70 dark:border-[#333d29]/70">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs lg:text-sm font-semibold bg-[#e8ecde] dark:bg-[#20261b] text-[#656d4a] dark:text-[#d3dbc3] border border-[#d3dbc3] dark:border-[#333d29] mb-2">
            <Archive size={14} className="text-[#656d4a] dark:text-[#a4ac86]" />
            <span>Log Pencapaian &amp; Arsip</span>
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#333d29] dark:text-[#f5f7f1] tracking-tight">
            Riwayat Tugas Selesai
          </h1>
        </div>
        <p className="text-xs sm:text-sm lg:text-base text-[#414833]/80 dark:text-[#d3dbc3]/80 max-w-lg">
          Arsip tugas yang telah tuntas. Tinjau apa saja yang sudah Anda capai atau ekspor ringkasan untuk tim.
        </p>
      </div>

      {/* Summary Action Card */}
      <div className="p-5 rounded-2xl border border-[#d5dcce] dark:border-[#333d29] bg-white/80 dark:bg-[#20261b]/80 backdrop-blur-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#e8ecde] dark:bg-[#293121] text-[#656d4a] dark:text-[#d3dbc3] flex items-center justify-center font-bold border border-[#d3dbc3] dark:border-[#333d29]">
            <Flame size={20} className="fill-[#656d4a] dark:fill-[#a4ac86]" />
          </div>
          <div>
            <div className="text-sm font-bold text-[#333d29] dark:text-[#f5f7f1]">
              {streak.currentStreak} Hari Beruntun Produktif!
            </div>
            <div className="text-xs text-[#414833]/80 dark:text-[#d3dbc3]/80">
              Total {completedTasks.length} tugas telah berhasil diselesaikan.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
          <button
            type="button"
            onClick={handleCopyStandup}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#e8ecde] hover:bg-[#d3dbc3] dark:bg-[#293121] dark:hover:bg-[#333d29] text-[#333d29] dark:text-[#f5f7f1] border border-[#d3dbc3] dark:border-[#333d29] transition-colors press-scale cursor-pointer"
          >
            {copied ? (
              <>
                <Check size={14} className="text-[#656d4a] dark:text-[#a4ac86] stroke-[3]" />
                <span className="text-[#656d4a] dark:text-[#a4ac86]">Tersalin ke Clipboard!</span>
              </>
            ) : (
              <>
                <Copy size={14} />
                <span>Salin Standup</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportMarkdown}
            disabled={tasks.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-[#e8ecde]/70 hover:bg-[#d3dbc3] dark:bg-[#293121] dark:hover:bg-[#333d29] text-[#333d29] dark:text-[#f5f7f1] border border-[#d3dbc3] dark:border-[#333d29] transition-colors press-scale disabled:opacity-40 cursor-pointer"
            title="Unduh semua tugas sebagai Markdown (.md)"
          >
            <FileText size={14} />
            <span>Export .MD</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            disabled={tasks.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-[#e8ecde]/70 hover:bg-[#d3dbc3] dark:bg-[#293121] dark:hover:bg-[#333d29] text-[#333d29] dark:text-[#f5f7f1] border border-[#d3dbc3] dark:border-[#333d29] transition-colors press-scale disabled:opacity-40 cursor-pointer"
            title="Unduh backup tugas sebagai JSON (.json)"
          >
            <FileJson size={14} />
            <span>Backup .JSON</span>
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJsonFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            disabled={isImporting}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-white hover:bg-[#e8ecde]/60 dark:bg-[#161a12] dark:hover:bg-[#293121] text-[#333d29] dark:text-[#f5f7f1] border border-[#d3dbc3] dark:border-[#333d29] transition-colors press-scale disabled:opacity-50 cursor-pointer"
            title="Impor atau pulihkan tugas dari file backup JSON"
          >
            {isImporting ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            <span>{isImporting ? "Mengimpor..." : "Impor .JSON"}</span>
          </button>

          {completedTasks.length > 0 && (
            <button
              type="button"
              onClick={handleClearCompleted}
              disabled={isClearing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 text-rose-600 dark:text-rose-300 transition-colors press-scale disabled:opacity-50 cursor-pointer"
            >
              <Trash2 size={14} />
              <span>{isClearing ? "Membersihkan..." : "Bersihkan Semua"}</span>
            </button>
          )}
        </div>
      </div>

      {importFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            importFeedback.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
          }`}
        >
          {importFeedback.message}
        </div>
      )}

      {/* DB-Synced Streak, Focus Metrics & 30-Day Activity Heatmap */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Metrics Cards */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-4 rounded-2xl border border-[#d5dcce] dark:border-[#333d29] bg-white/80 dark:bg-[#20261b]/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#656d4a] dark:text-[#a4ac86]">
              <Flame size={14} />
              <span>Streak Aktif</span>
            </div>
            <div className="text-2xl font-black text-[#333d29] dark:text-[#f5f7f1] tabular-nums">
              {streak.currentStreak} <span className="text-xs font-semibold">hari</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl border border-[#d5dcce] dark:border-[#333d29] bg-white/80 dark:bg-[#20261b]/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#656d4a] dark:text-[#a4ac86]">
              <Trophy size={14} />
              <span>Rekor Terbaik</span>
            </div>
            <div className="text-2xl font-black text-[#333d29] dark:text-[#f5f7f1] tabular-nums">
              {streak.longestStreak} <span className="text-xs font-semibold">hari</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl border border-[#d5dcce] dark:border-[#333d29] bg-white/80 dark:bg-[#20261b]/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#656d4a] dark:text-[#a4ac86]">
              <Clock size={14} />
              <span>Fokus Hari Ini</span>
            </div>
            <div className="text-2xl font-black text-[#333d29] dark:text-[#f5f7f1] tabular-nums">
              {analytics?.focusMinutesToday ?? 0} <span className="text-xs font-semibold">menit</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl border border-[#d5dcce] dark:border-[#333d29] bg-white/80 dark:bg-[#20261b]/80 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#656d4a] dark:text-[#a4ac86]">
              <Activity size={14} />
              <span>Total Fokus</span>
            </div>
            <div className="text-2xl font-black text-[#333d29] dark:text-[#f5f7f1] tabular-nums">
              {analytics?.totalFocusMinutes ?? 0} <span className="text-xs font-semibold">m</span>
            </div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {analytics?.focusSessionsCount ?? 0} sesi tercatat
            </div>
          </div>
        </div>

        {/* 30-Day Activity Heatmap */}
        <div className="lg:col-span-2 p-5 rounded-2xl border border-[#d5dcce] dark:border-[#333d29] bg-white/80 dark:bg-[#20261b]/80 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#333d29] dark:text-[#f5f7f1]">
                Heatmap Aktivitas 30 Hari Terakhir
              </h3>
              <p className="text-[11px] text-[#414833]/80 dark:text-[#d3dbc3]/80">
                {hoveredDay
                  ? `${hoveredDay.label}: ${hoveredDay.completedCount} tugas selesai • ${hoveredDay.focusMinutes} menit fokus`
                  : "Gabungan tugas selesai dan durasi sesi Mode Fokus (tersinkronisasi ke PostgreSQL)"}
              </p>
            </div>

            <div className="flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
              <span>Sepi</span>
              {([0, 1, 2, 3, 4] as const).map((lvl) => (
                <span
                  key={lvl}
                  className={`w-3 h-3 rounded-xs border ${HEATMAP_LEVEL_CLASSES[lvl]}`}
                />
              ))}
              <span>Padat</span>
            </div>
          </div>

          <div className="grid grid-cols-10 sm:grid-cols-15 gap-1.5 sm:gap-2">
            {(analytics?.heatmap || []).map((day) => (
              <button
                key={day.date}
                type="button"
                onMouseEnter={() => setHoveredDay(day)}
                onFocus={() => setHoveredDay(day)}
                onMouseLeave={() => setHoveredDay(null)}
                title={`${day.label}: ${day.completedCount} tugas selesai, ${day.focusMinutes}m fokus`}
                className={`aspect-square w-full rounded-md border transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-[#656d4a] ${
                  HEATMAP_LEVEL_CLASSES[day.level]
                }`}
              />
            ))}
          </div>

          <div className="flex items-center justify-between text-[11px] text-neutral-400">
            <span>{analytics?.heatmap?.[0]?.label || "30 hari lalu"}</span>
            <span>Hari ini ({analytics?.heatmap?.[analytics.heatmap.length - 1]?.label || "Hari ini"})</span>
          </div>
        </div>
      </div>

      {/* Completed Tasks List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs text-neutral-500 px-1">
          <span>Daftar Arsip ({completedTasks.length})</span>
          <span className="text-[11px] text-neutral-400">Klik centang untuk mengembalikan ke Hari Ini</span>
        </div>

        {completedTasks.length === 0 ? (
          <div className="py-20 text-center border border-dashed border-neutral-300 dark:border-neutral-800 rounded-2xl bg-white/40 dark:bg-neutral-900/40">
            <Sparkles size={28} className="text-neutral-400 mx-auto mb-2" />
            <h4 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
              Belum Ada Tugas yang Diarsipkan
            </h4>
            <p className="text-xs text-neutral-500 mt-1 max-w-sm mx-auto">
              Selesaikan tugas di halaman Hari Ini untuk melihat catatan pencapaian Anda di sini!
            </p>
          </div>
        ) : (
          completedTasks.map((task) => (
            <TaskItem
              key={task.id}
              task={task}
              onToggleComplete={() => handleRestoreTask(task.id)}
              onTogglePin={() => {}}
              onDelete={handleDeleteTask}
              onUpdate={handleUpdateTask}
            />
          ))
        )}
      </div>
    </div>
  );
}
