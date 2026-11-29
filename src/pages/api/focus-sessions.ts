import type { APIRoute, AstroCookies } from "astro";
import { db } from "../../db";
import { focusSessions } from "../../db/schema";
import { desc, eq, isNull } from "drizzle-orm";

function getUserId(request: Request, cookies: AstroCookies): string | null {
  return request.headers.get("x-user-id") || cookies.get("pangenget_user_id")?.value || null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET: APIRoute = async ({ request, cookies }) => {
  try {
    const userId = getUserId(request, cookies);
    const condition = userId ? eq(focusSessions.userId, userId) : isNull(focusSessions.userId);

    const rows = await db
      .select()
      .from(focusSessions)
      .where(condition)
      .orderBy(desc(focusSessions.completedAt))
      .limit(50);

    return new Response(
      JSON.stringify({ success: true, data: rows }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (err: unknown) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : "Gagal mengambil riwayat sesi fokus.",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    const body = (await request.json()) as {
      taskId?: string | null;
      taskTitle?: string;
      mode?: string;
      durationSeconds?: number;
      completedAt?: string;
    };

    const durationSeconds = Math.round(Number(body.durationSeconds || 0));
    if (!Number.isFinite(durationSeconds) || durationSeconds < 10) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Durasi sesi fokus minimal 10 detik untuk dicatat.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const userId = getUserId(request, cookies);
    const validModes = ["pomodoro", "deep", "stopwatch"] as const;
    const mode = validModes.includes(body.mode as (typeof validModes)[number])
      ? (body.mode as (typeof validModes)[number])
      : "pomodoro";

    const cleanTaskId =
      typeof body.taskId === "string" && UUID_REGEX.test(body.taskId)
        ? body.taskId
        : null;

    const taskTitle =
      typeof body.taskTitle === "string" && body.taskTitle.trim()
        ? body.taskTitle.trim().slice(0, 200)
        : "Sesi Fokus";

    const completedAt = body.completedAt ? new Date(body.completedAt) : new Date();

    const [inserted] = await db
      .insert(focusSessions)
      .values({
        userId,
        taskId: cleanTaskId,
        taskTitle,
        mode,
        durationSeconds,
        completedAt: Number.isNaN(completedAt.getTime()) ? new Date() : completedAt,
      })
      .returning();

    return new Response(
      JSON.stringify({ success: true, data: inserted }),
      { status: 201, headers: { "Content-Type": "application/json" } }
    );
  } catch (err: unknown) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : "Gagal mencatat sesi fokus.",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
