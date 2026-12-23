import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { buildPdfFilenames, loadAttemptReview } from "@/lib/exam-review";
import { renderAttemptReviewPdf } from "@/lib/exam-review-pdf";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(
  _req: Request,
  context: { params: Promise<{ attemptId: string }> }
) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "يجب تسجيل الدخول أولًا." }, { status: 401 });
    }

    const { attemptId } = await context.params;
    const role = String((session.user as { role?: string } | undefined)?.role || "").toUpperCase();
    const result = await loadAttemptReview(attemptId, userId, role === "ADMIN");

    if (!result.ok) {
      return NextResponse.json(
        { error: result.status === 403 ? "غير مصرح لك بتحميل هذه المحاولة." : "المحاولة غير موجودة." },
        { status: result.status }
      );
    }

    const pdfBuffer = await renderAttemptReviewPdf(result.data, session.user?.name ?? null);
    const { asciiName, utf8Name } = buildPdfFilenames(result.data);

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("GET attempt review PDF error:", err);
    return NextResponse.json({ error: "تعذر إنشاء ملف PDF حاليًا." }, { status: 500 });
  }
}