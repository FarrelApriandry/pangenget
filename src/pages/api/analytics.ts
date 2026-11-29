import type { APIRoute, AstroCookies } from "astro";
import { getUserAnalytics } from "../../lib/analytics";

function getUserId(request: Request, cookies: AstroCookies): string | null {
  return request.headers.get("x-user-id") || cookies.get("pangenget_user_id")?.value || null;
}

export const GET: APIRoute = async ({ request, cookies }) => {
  try {
    const userId = getUserId(request, cookies);
    const analytics = await getUserAnalytics(userId);

    return new Response(
      JSON.stringify({
        success: true,
        data: analytics,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (err: unknown) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err instanceof Error ? err.message : "Gagal memuat analitik pengguna.",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
