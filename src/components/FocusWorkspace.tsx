import { useState, useEffect, useRef, useCallback } from "react";
import type { Task, SubTask } from "../db/schema";
import { authFetch } from "../lib/auth";
import {
  fetchTasksWithFallback,
  initOfflineSyncListeners,
  resilientTaskMutation,
  saveTasksSnapshot,
  TASKS_SYNCED_EVENT,
} from "../lib/offlineQueue";
import { playCompletionSound, playPopSound } from "../utils/audio";
import { fireTaskCompletionConfetti } from "../utils/confetti";
import { recordTaskCompletionForStreak } from "../utils/streak";
import {
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  Sparkles,
  ArrowLeft,
  Clock,
  Tag,
  Check,
  BookmarkCheck,
} from "lucide-react";

interface FocusWorkspaceProps {
  initialTasks: Task[];
  initialTaskId?: string | undefined;
}

export function FocusWorkspace({ initialTasks, initialTaskId }: FocusWorkspaceProps) {
  const activeTasks = initialTasks.filter((t) => !t.isCompleted);
  const [selectedTaskId, setSelectedTaskId] = useState<string>(
    initialTaskId && activeTasks.some((t) => t.id === initialTaskId)
      ? initialTaskId
      : activeTasks[0]?.id || ""
  );

  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const currentTask = tasks.find((t) => t.id === selectedTaskId);

  // Timer Modes: 25m (Pomodoro), 50m (Deep Work), Stopwatch
  const [timerMode, setTimerMode] = useState<"pomodoro" | "deep" | "stopwatch">("pomodoro");
  const defaultSeconds = timerMode === "pomodoro" ? 25 * 60 : timerMode === "deep" ? 50 * 60 : 0;
  const [timeLeft, setTimeLeft] = useState(defaultSeconds);
  const [isRunning, setIsRunning] = useState(false);
  const [hasFinished, setHasFinished] = useState(false);
  const [todayFocusMinutes, setTodayFocusMinutes] = useState(0);
  const [sessionSavedMsg, setSessionSavedMsg] = useState<string | null>(null);
  const [isSavingSession, setIsSavingSession] = useState(false);

  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const hasAutoLoggedRef = useRef(false);

  const loadFocusMinutesToday = useCallback(async () => {
    try {
      const res = await authFetch("/api/analytics");
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          setTodayFocusMinutes(json.data.focusMinutesToday || 0);
        }
      }
    } catch {
      // Ignore offline error
    }
  }, []);

  const persistFocusSession = useCallback(
    async (durationSeconds: number, mode: "pomodoro" | "deep" | "stopwatch") => {
      if (durationSeconds < 10) return;
      setIsSavingSession(true);
      try {
        const res = await resilientTaskMutation("/api/focus-sessions", {
          method: "POST",
          body: {
            taskId: currentTask?.id || null,
            taskTitle: currentTask?.title || "Sesi Fokus",
            mode,
            durationSeconds,
            completedAt: new Date().toISOString(),
          },
        });
        if (res.ok) {
          const mins = Math.max(1, Math.round(durationSeconds / 60));
          setTodayFocusMinutes((prev) => prev + mins);
          setSessionSavedMsg(
            res.offlineQueued
              ? `Sesi ${mins} menit disimpan offline (akan sinkron saat online).`
              : `Sesi fokus ${mins} menit tercatat ke riwayat!`
          );
          void loadFocusMinutesToday();
        }
      } finally {
        setIsSavingSession(false);
      }
    },
    [currentTask?.id, currentTask?.title, loadFocusMinutesToday]
  );

  // Switch Timer Mode
  const switchMode = (mode: "pomodoro" | "deep" | "stopwatch") => {
    setTimerMode(mode);
    setIsRunning(false);
    setHasFinished(false);
    setSessionSavedMsg(null);
    hasAutoLoggedRef.current = false;
    setTimeLeft(mode === "pomodoro" ? 25 * 60 : mode === "deep" ? 50 * 60 : 0);
  };

  // Timer Tick
  useEffect(() => {
    if (isRunning) {
      intervalRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          if (timerMode === "stopwatch") {
            return prev + 1;
          }
          if (prev <= 1) {
            clearInterval(intervalRef.current!);
            setIsRunning(false);
            setHasFinished(true);
            playCompletionSound(true);
            if (!hasAutoLoggedRef.current) {
              hasAutoLoggedRef.current = true;
              const completedDuration = timerMode === "pomodoro" ? 25 * 60 : 50 * 60;
              void persistFocusSession(completedDuration, timerMode);
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isRunning, timerMode, persistFocusSession]);

  // Update browser tab title with live countdown while running
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (isRunning) {
      const m = String(Math.floor(timeLeft / 60)).padStart(2, "0");
      const s = String(timeLeft % 60).padStart(2, "0");
      document.title = `[${m}:${s}] ${currentTask?.title || "Fokus"} — Pangenget`;
    } else {
      document.title = "Mode Fokus — Pangenget";
    }
    return () => {
      document.title = "Mode Fokus — Pangenget";
    };
  }, [isRunning, timeLeft, currentTask?.title]);

  // Auth & offline sync listener
  useEffect(() => {
    initOfflineSyncListeners();
    if (initialTasks.length > 0) {
      void saveTasksSnapshot(initialTasks);
    } else if (typeof navigator !== "undefined" && !navigator.onLine) {
      void fetchTasksWithFallback().then((res) => {
        if (res?.tasks) setTasks(res.tasks);
      });
    }

    const reloadTasks = async () => {
      const res = await fetchTasksWithFallback();
      if (res?.tasks) setTasks(res.tasks);
      void loadFocusMinutesToday();
    };

    void loadFocusMinutesToday();
    window.addEventListener("pangenget:auth_change", reloadTasks);
    window.addEventListener(TASKS_SYNCED_EVENT, reloadTasks);
    return () => {
      window.removeEventListener("pangenget:auth_change", reloadTasks);
      window.removeEventListener(TASKS_SYNCED_EVENT, reloadTasks);
    };
  }, [loadFocusMinutesToday]);

  // Format Time string
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  // Handle Mark Task Completed
  const handleCompleteCurrentTask = async () => {
    if (!currentTask) return;

    playCompletionSound(true);
    fireTaskCompletionConfetti();
    recordTaskCompletionForStreak();

    // Optimistic update
    setTasks((prev) =>
      prev.map((t) => (t.id === currentTask.id ? { ...t, isCompleted: true } : t))
    );

    try {
      await resilientTaskMutation(`/api/tasks/${currentTask.id}`, {
        method: "PATCH",
        body: { isCompleted: true },
      });
    } catch (e) {
      console.error(e);
    }
  };

  // Toggle Subtask
  const handleToggleSubtask = async (subtaskId: string) => {
    if (!currentTask) return;
    const subtasks: SubTask[] = Array.isArray(currentTask.subtasks) ? currentTask.subtasks : [];
    const updated = subtasks.map((s) =>
      s.id === subtaskId ? { ...s, isCompleted: !s.isCompleted } : s
    );

    setTasks((prev) =>
      prev.map((t) => (t.id === currentTask.id ? { ...t, subtasks: updated } : t))
    );

    try {
      await resilientTaskMutation(`/api/tasks/${currentTask.id}`, {
        method: "PATCH",
        body: { subtasks: updated },
      });
    } catch (e) {
      console.error(e);
    }
  };

  const elapsedSeconds =
    timerMode === "stopwatch" ? timeLeft : Math.max(0, defaultSeconds - timeLeft);

  const handleManualSaveSession = async () => {
    if (elapsedSeconds < 10 || isSavingSession) return;
    await persistFocusSession(elapsedSeconds, timerMode);
    hasAutoLoggedRef.current = true;
    setIsRunning(false);
    setTimeLeft(defaultSeconds);
    setHasFinished(false);
  };

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 animate-fade-in">
      {/* Top Navigation Back link */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition-colors press-scale"
          >
            <ArrowLeft size={14} />
            <span>Kembali ke Hari Ini</span>
          </a>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#e8ecde] dark:bg-[#20261b] text-[#656d4a] dark:text-[#d3dbc3] border border-[#d3dbc3] dark:border-[#333d29]">
            <Clock size={11} />
            <span>Fokus Hari Ini: {todayFocusMinutes} menit</span>
          </span>
        </div>

        {/* Task Switcher Dropdown */}
        {activeTasks.length > 1 && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-neutral-400">Pilih Tugas:</span>
            <select
              value={selectedTaskId}
              onChange={(e) => {
                setSelectedTaskId(e.target.value);
                playPopSound(true);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 font-medium focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              {activeTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title.slice(0, 32)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Main Focus Card */}
      <div className="p-8 sm:p-12 rounded-3xl border border-neutral-200/90 dark:border-neutral-800/90 bg-white/80 dark:bg-neutral-900/80 backdrop-blur-xl shadow-xl text-center space-y-8 relative overflow-hidden">
        {/* Ambient Glow */}
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-96 h-96 bg-[#a4ac86]/20 dark:bg-[#656d4a]/20 rounded-full blur-3xl pointer-events-none" />

        {currentTask ? (
          <>
            {/* Task Meta & Heading */}
            <div className="space-y-3">
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#e8ecde] dark:bg-[#20261b] text-[#656d4a] dark:text-[#d3dbc3] border border-[#d3dbc3] dark:border-[#333d29]">
                  <Sparkles size={12} className="text-[#656d4a] dark:text-[#a4ac86]" />
                  <span>Sedang Dikerjakan</span>
                </span>
                {currentTask.category && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-[#e8ecde]/60 dark:bg-[#20261b] text-[#414833] dark:text-[#d3dbc3] border border-[#d3dbc3] dark:border-[#333d29]">
                    <Tag size={11} />
                    <span>{currentTask.category}</span>
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-[#333d29] dark:text-[#f5f7f1] tracking-tight leading-snug">
                {currentTask.title}
              </h1>

              {currentTask.description && (
                <p className="text-sm text-[#414833]/80 dark:text-[#d3dbc3]/80 max-w-lg mx-auto leading-relaxed">
                  {currentTask.description}
                </p>
              )}
            </div>

            {/* Timer Display */}
            <div className="space-y-4">
              {/* Timer Mode Pills */}
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#e8ecde]/60 dark:bg-[#20261b] border border-[#d3dbc3] dark:border-[#333d29] text-xs font-medium">
                <button
                  type="button"
                  onClick={() => switchMode("pomodoro")}
                  className={`px-3 py-1.5 rounded-lg transition-all press-scale ${
                    timerMode === "pomodoro"
                      ? "bg-[#333d29] text-[#f5f7f1] dark:bg-[#f5f7f1] dark:text-[#333d29] font-bold shadow-xs"
                      : "text-[#656d4a] hover:text-[#333d29] dark:text-[#a4ac86] dark:hover:text-white"
                  }`}
                >
                  Pomodoro (25m)
                </button>
                <button
                  type="button"
                  onClick={() => switchMode("deep")}
                  className={`px-3 py-1.5 rounded-lg transition-all press-scale ${
                    timerMode === "deep"
                      ? "bg-[#333d29] text-[#f5f7f1] dark:bg-[#f5f7f1] dark:text-[#333d29] font-bold shadow-xs"
                      : "text-[#656d4a] hover:text-[#333d29] dark:text-[#a4ac86] dark:hover:text-white"
                  }`}
                >
                  Deep Work (50m)
                </button>
                <button
                  type="button"
                  onClick={() => switchMode("stopwatch")}
                  className={`px-3 py-1.5 rounded-lg transition-all press-scale ${
                    timerMode === "stopwatch"
                      ? "bg-[#333d29] text-[#f5f7f1] dark:bg-[#f5f7f1] dark:text-[#333d29] font-bold shadow-xs"
                      : "text-[#656d4a] hover:text-[#333d29] dark:text-[#a4ac86] dark:hover:text-white"
                  }`}
                >
                  Stopwatch
                </button>
              </div>

              {/* Big Timer Digits */}
              <div className="font-mono text-6xl sm:text-7xl md:text-8xl font-black text-[#333d29] dark:text-[#f5f7f1] tracking-tighter tabular-nums select-none">
                {formatTime(timeLeft)}
              </div>

              {/* Finished Celebration Banner */}
              {hasFinished && (
                <div className="p-3 rounded-2xl bg-[#e8ecde] dark:bg-[#20261b] border border-[#a4ac86] dark:border-[#656d4a] text-[#333d29] dark:text-[#f5f7f1] text-xs sm:text-sm font-semibold animate-pulse">
                  🎉 Waktu sesi fokus habis! Kerja hebat. Ambil istirahat sejenak atau tandai tugas telah selesai di bawah.
                </div>
              )}

              {/* Play / Pause / Save / Reset Controls */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSessionSavedMsg(null);
                    setIsRunning(!isRunning);
                  }}
                  className={`inline-flex items-center gap-2 px-6 py-3 rounded-2xl font-bold text-sm shadow-md transition-all press-scale cursor-pointer ${
                    isRunning
                      ? "bg-amber-600 hover:bg-amber-700 text-white"
                      : "bg-[#333d29] hover:bg-[#414833] text-[#f5f7f1]"
                  }`}
                >
                  {isRunning ? <Pause size={18} /> : <Play size={18} className="fill-white" />}
                  <span>{isRunning ? "Jeda" : "Mulai Fokus"}</span>
                </button>

                {!isRunning && elapsedSeconds >= 60 && !hasFinished && (
                  <button
                    type="button"
                    onClick={handleManualSaveSession}
                    disabled={isSavingSession}
                    className="inline-flex items-center gap-1.5 px-4 py-3 rounded-2xl font-semibold text-xs sm:text-sm bg-[#e8ecde] hover:bg-[#d3dbc3] dark:bg-[#293121] dark:hover:bg-[#333d29] text-[#333d29] dark:text-[#f5f7f1] border border-[#d3dbc3] dark:border-[#333d29] transition-colors press-scale disabled:opacity-50 cursor-pointer"
                    title="Simpan durasi sesi fokus ini ke riwayat database"
                  >
                    <BookmarkCheck size={16} />
                    <span>Simpan Sesi ({Math.max(1, Math.round(elapsedSeconds / 60))}m)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsRunning(false);
                    setTimeLeft(defaultSeconds);
                    setHasFinished(false);
                    setSessionSavedMsg(null);
                    hasAutoLoggedRef.current = false;
                  }}
                  className="p-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors press-scale cursor-pointer"
                  title="Reset Timer"
                >
                  <RotateCcw size={18} />
                </button>
              </div>

              {sessionSavedMsg && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {sessionSavedMsg}
                </p>
              )}
            </div>

            {/* Subtasks checklist inside focus view */}
            {Array.isArray(currentTask.subtasks) && currentTask.subtasks.length > 0 && (
              <div className="max-w-md mx-auto pt-6 border-t border-neutral-100 dark:border-neutral-800 text-left space-y-2">
                <h4 className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                  Rincian Langkah Tugas
                </h4>
                <div className="space-y-1.5">
                  {currentTask.subtasks.map((sub) => (
                    <label
                      key={sub.id}
                      className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer text-xs sm:text-sm transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={sub.isCompleted}
                        onChange={() => handleToggleSubtask(sub.id)}
                        className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-neutral-300 dark:border-neutral-600"
                      />
                      <span
                        className={
                          sub.isCompleted
                            ? "line-through text-neutral-400 dark:text-neutral-500"
                            : "text-neutral-800 dark:text-neutral-200"
                        }
                      >
                        {sub.title}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Big Complete Button */}
            <div className="pt-4 border-t border-[#d5dcce]/60 dark:border-[#333d29]/60">
              <button
                type="button"
                onClick={handleCompleteCurrentTask}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-[#333d29] hover:bg-[#414833] text-[#f5f7f1] transition-all press-scale shadow-sm cursor-pointer"
              >
                <Check size={16} className="stroke-[3]" />
                <span>Tandai Tugas Ini Selesai ↵</span>
              </button>
            </div>
          </>
        ) : (
          <div className="py-12 space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-[#e8ecde] dark:bg-[#20261b] text-[#656d4a] dark:text-[#a4ac86] mx-auto flex items-center justify-center">
              <CheckCircle2 size={32} />
            </div>
            <h3 className="text-lg font-bold text-[#333d29] dark:text-[#f5f7f1]">
              Tidak Ada Tugas Aktif untuk Difokuskan
            </h3>
            <p className="text-xs text-[#414833]/80 dark:text-[#d3dbc3]/80 max-w-sm mx-auto">
              Semua tugas sudah beres! Silakan tambahkan tugas baru di halaman Hari Ini.
            </p>
            <a
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#333d29] hover:bg-[#414833] text-[#f5f7f1] transition-colors press-scale"
            >
              <Clock size={14} />
              <span>Kembali ke Hari Ini</span>
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
