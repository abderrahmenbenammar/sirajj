import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { loadAttemptReview } from "@/lib/exam-review";

export async function GET(
  _req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { attemptId } = await context.params;
    const role = String((session.user as { role?: string } | undefined)?.role || "").toUpperCase();
    const result = await loadAttemptReview(attemptId, userId, role === "ADMIN");

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(result.data);
  } catch (err) {
    console.error("GET attempt review error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}