import { db } from "../db";
import { tasks, userSettings, type Task, type UserSettings } from "../db/schema";
import { eq, and, isNotNull, lte, gte, asc } from "drizzle-orm";
import { sendDeadlineReminder, sendMorningDigest, type MorningDigestTaskItem } from "./telegram";
import { getWibClockParts, getWibDateKey } from "../utils/date";

export interface CheckRemindersResult {
  checkedTasks: number;
  sent24h: number;
  sent1h: number;
  digestSent: number;
  skipped: number;
  errors: string[];
}

/**
 * Scan database for tasks approaching deadlines and send Telegram reminders.
 * Avoids duplicate notifications via `telegramReminded24h` and `telegramReminded1h` flags.
 */
export async function processTaskReminders(): Promise<CheckRemindersResult> {
  const result: CheckRemindersResult = {
    checkedTasks: 0,
    sent24h: 0,
    sent1h: 0,
    digestSent: 0,
    skipped: 0,
    errors: [],
  };

  const now = new Date();
  // Allow 30 minutes grace period in case cron runs slightly after due time
  const minGraceDate = new Date(now.getTime() - 30 * 60 * 1000);
  const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const in1Hour = new Date(now.getTime() + 60 * 60 * 1000);

  // Fetch all user settings with active Telegram subscriptions (shared by reminders & morning digest)
  const activeSettings = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.telegramEnabled, true));

  const settingsMap = new Map<string, UserSettings>();
  for (const s of activeSettings) {
    if (s.userId && s.telegramChatId) {
      settingsMap.set(s.userId, s);
    }
  }

  // 1. Fetch uncompleted tasks with due date in the next 24 hours
  const upcomingTasks = await db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.isCompleted, false),
        isNotNull(tasks.dueDate),
        gte(tasks.dueDate, minGraceDate),
        lte(tasks.dueDate, in24Hours)
      )
    );

  result.checkedTasks = upcomingTasks.length;

  // 2. Process deadline reminders (if any upcoming tasks)
  for (const task of upcomingTasks) {
    if (!task.userId || !task.dueDate) {
      result.skipped++;
      continue;
    }

    const userSetting = settingsMap.get(task.userId);
    if (!userSetting || !userSetting.telegramChatId) {
      result.skipped++;
      continue;
    }

    const dueTime = new Date(task.dueDate).getTime();

    // Check Case 1: H-1 Jam (Due within 1 hour and not yet reminded for 1h)
    if (dueTime <= in1Hour.getTime()) {
      if (userSetting.remind1h && !task.telegramReminded1h) {
        const sendRes = await sendDeadlineReminder(
          userSetting.telegramChatId,
          task,
          "1h"
        );

        if (sendRes.success) {
          result.sent1h++;
          await db
            .update(tasks)
            .set({
              telegramReminded1h: true,
              telegramReminded24h: true, // Also mark 24h as fulfilled
              updatedAt: new Date(),
            })
            .where(eq(tasks.id, task.id));
        } else {
          result.errors.push(
            `Gagal kirim H-1h untuk task [${task.id}]: ${sendRes.error}`
          );
        }
      } else {
        result.skipped++;
      }
      continue;
    }

    // Check Case 2: H-24 Jam (Due within 24 hours and not yet reminded for 24h)
    if (dueTime <= in24Hours.getTime()) {
      if (userSetting.remind24h && !task.telegramReminded24h) {
        const sendRes = await sendDeadlineReminder(
          userSetting.telegramChatId,
          task,
          "24h"
        );

        if (sendRes.success) {
          result.sent24h++;
          await db
            .update(tasks)
            .set({
              telegramReminded24h: true,
              updatedAt: new Date(),
            })
            .where(eq(tasks.id, task.id));
        } else {
          result.errors.push(
            `Gagal kirim H-24h untuk task [${task.id}]: ${sendRes.error}`
          );
        }
      } else {
        result.skipped++;
      }
    }
  }

  // 3. Process Daily Morning Digest (WIB timezone)
  const wibNow = getWibClockParts(now);
  for (const setting of activeSettings) {
    if (!setting.userId || !setting.telegramChatId || !setting.morningDigestEnabled) {
      continue;
    }

    if (setting.lastMorningDigestDate === wibNow.dateKey) {
      continue;
    }

    const [hourStr, minStr] = (setting.morningDigestTime || "07:30").split(":");
    const targetMinutes = (Number(hourStr) || 7) * 60 + (Number(minStr) || 30);

    // Trigger within morning window [targetMinutes .. 13:00 WIB)
    if (wibNow.totalMinutes < targetMinutes || wibNow.totalMinutes >= 13 * 60) {
      continue;
    }

    try {
      const digestOutcome = await buildAndSendMorningDigestForUser(
        setting.userId,
        setting.telegramChatId,
        { skipIfEmpty: true, now }
      );

      if (digestOutcome.sent) {
        result.digestSent++;
        await db
          .update(userSettings)
          .set({
            lastMorningDigestDate: wibNow.dateKey,
            updatedAt: new Date(),
          })
          .where(eq(userSettings.userId, setting.userId));
      } else if (digestOutcome.error) {
        result.errors.push(`Morning Digest [${setting.userId}]: ${digestOutcome.error}`);
      }
    } catch (digestErr) {
      result.errors.push(
        `Morning Digest [${setting.userId}]: ${
          digestErr instanceof Error ? digestErr.message : "Unknown error"
        }`
      );
    }
  }

  return result;
}

/**
 * Categorize user's active tasks into overdue, due today, and urgent, then send Morning Digest.
 */
export async function buildAndSendMorningDigestForUser(
  userId: string,
  chatId: string,
  options: { skipIfEmpty?: boolean; now?: Date } = {}
): Promise<{ sent: boolean; itemCount: number; error?: string }> {
  const now = options.now ?? new Date();
  const todayWibKey = getWibDateKey(now);

  const activeTasks: Task[] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, userId), eq(tasks.isCompleted, false)))
    .orderBy(asc(tasks.dueDate));

  const overdue: MorningDigestTaskItem[] = [];
  const dueToday: MorningDigestTaskItem[] = [];
  const urgent: MorningDigestTaskItem[] = [];
  const seenIds = new Set<string>();

  for (const t of activeTasks) {
    const due = t.dueDate ? new Date(t.dueDate) : null;
    if (due && due.getTime() < now.getTime()) {
      overdue.push(t);
      seenIds.add(t.id);
      continue;
    }
    if (due && getWibDateKey(due) === todayWibKey) {
      dueToday.push(t);
      seenIds.add(t.id);
      continue;
    }
    if (t.priority === "urgent" && !seenIds.has(t.id)) {
      urgent.push(t);
      seenIds.add(t.id);
    }
  }

  const itemCount = overdue.length + dueToday.length + urgent.length;
  if (options.skipIfEmpty && itemCount === 0) {
    return { sent: false, itemCount: 0 };
  }

  const dateLabel = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "short",
  }).format(now);

  const sendRes = await sendMorningDigest(chatId, {
    dateLabel,
    overdue,
    dueToday,
    urgent,
  });

  if (!sendRes.success) {
    return {
      sent: false,
      itemCount,
      ...(sendRes.error ? { error: sendRes.error } : {}),
    };
  }

  return { sent: true, itemCount };
}
