import { db } from "../db";
import { focusSessions, tasks } from "../db/schema";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getWibDateKey } from "../utils/date";

export interface HeatmapDay {
  date: string;
  label: string;
  completedCount: number;
  focusMinutes: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface UserAnalytics {
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string;
  totalCompleted: number;
  totalFocusMinutes: number;
  focusMinutesToday: number;
  focusSessionsCount: number;
  heatmap: HeatmapDay[];
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function computeActivityLevel(completedCount: number, focusMinutes: number): 0 | 1 | 2 | 3 | 4 {
  const score = completedCount + Math.floor(focusMinutes / 25);
  if (score <= 0) return 0;
  if (score === 1) return 1;
  if (score <= 3) return 2;
  if (score <= 6) return 3;
  return 4;
}

/**
 * Pure analytics computation from completed task timestamps and focus session records.
 */
export function computeAnalyticsFromRows(
  completedDates: Date[],
  sessions: Array<{ durationSeconds: number; completedAt: Date }>,
  now: Date = new Date()
): UserAnalytics {
  const todayKey = getWibDateKey(now);
  const yesterdayKey = shiftDateKey(todayKey, -1);

  const completedByDay = new Map<string, number>();
  for (const dt of completedDates) {
    if (Number.isNaN(dt.getTime())) continue;
    const key = getWibDateKey(dt);
    completedByDay.set(key, (completedByDay.get(key) || 0) + 1);
  }

  const focusSecondsByDay = new Map<string, number>();
  let totalFocusSeconds = 0;
  for (const session of sessions) {
    const secs = Math.max(0, Number(session.durationSeconds) || 0);
    totalFocusSeconds += secs;
    if (!Number.isNaN(session.completedAt.getTime())) {
      const key = getWibDateKey(session.completedAt);
      focusSecondsByDay.set(key, (focusSecondsByDay.get(key) || 0) + secs);
    }
  }

  // Distinct sorted completion date keys (ascending) for streak calculation
  const sortedDays = Array.from(completedByDay.keys()).sort();
  const lastCompletedDate = sortedDays.length > 0 ? (sortedDays[sortedDays.length - 1] ?? "") : "";

  let longestStreak = 0;
  let running = 0;
  let prevDay = "";

  for (const day of sortedDays) {
    if (prevDay && shiftDateKey(prevDay, 1) === day) {
      running++;
    } else {
      running = 1;
    }
    if (running > longestStreak) longestStreak = running;
    prevDay = day;
  }

  let currentStreak = 0;
  if (completedByDay.has(todayKey) || completedByDay.has(yesterdayKey)) {
    let cursor = completedByDay.has(todayKey) ? todayKey : yesterdayKey;
    while (completedByDay.has(cursor)) {
      currentStreak++;
      cursor = shiftDateKey(cursor, -1);
    }
  }

  // Build 30-day heatmap (oldest -> today)
  const heatmap: HeatmapDay[] = [];
  for (let offset = -29; offset <= 0; offset++) {
    const dateKey = shiftDateKey(todayKey, offset);
    const [y, m, d] = dateKey.split("-").map(Number);
    const displayDate = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 5, 0, 0));
    const label = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
      month: "short",
    }).format(displayDate);

    const completedCount = completedByDay.get(dateKey) || 0;
    const focusMinutes = Math.round((focusSecondsByDay.get(dateKey) || 0) / 60);

    heatmap.push({
      date: dateKey,
      label,
      completedCount,
      focusMinutes,
      level: computeActivityLevel(completedCount, focusMinutes),
    });
  }

  return {
    currentStreak,
    longestStreak,
    lastCompletedDate,
    totalCompleted: completedDates.length,
    totalFocusMinutes: Math.round(totalFocusSeconds / 60),
    focusMinutesToday: Math.round((focusSecondsByDay.get(todayKey) || 0) / 60),
    focusSessionsCount: sessions.length,
    heatmap,
  };
}

/**
 * Query PostgreSQL for completed tasks and focus sessions to build user analytics.
 */
export async function getUserAnalytics(userId: string | null): Promise<UserAnalytics> {
  const taskOwnerCond = userId ? eq(tasks.userId, userId) : isNull(tasks.userId);
  const focusOwnerCond = userId ? eq(focusSessions.userId, userId) : isNull(focusSessions.userId);

  const [completedTaskRows, focusRows] = await Promise.all([
    db
      .select({
        completedAt: tasks.completedAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .where(and(taskOwnerCond, eq(tasks.isCompleted, true))),
    db
      .select({
        durationSeconds: focusSessions.durationSeconds,
        completedAt: focusSessions.completedAt,
      })
      .from(focusSessions)
      .where(focusOwnerCond)
      .orderBy(desc(focusSessions.completedAt)),
  ]);

  const completedDates = completedTaskRows.map((row) =>
    new Date(row.completedAt || row.updatedAt)
  );
  const sessions = focusRows.map((row) => ({
    durationSeconds: row.durationSeconds,
    completedAt: new Date(row.completedAt),
  }));

  return computeAnalyticsFromRows(completedDates, sessions);
}
