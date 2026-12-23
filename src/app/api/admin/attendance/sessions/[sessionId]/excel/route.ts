import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import {
  loadAttendanceReport,
  type AttendanceFilterMode,
} from "@/lib/attendance-report";
import {
  buildAttendanceReportExcelBuffer,
  buildAttendanceReportExcelFilenames,
} from "@/lib/attendance-report-excel";

export const runtime = "nodejs";
export const maxDuration = 60;

type Context = { params: Promise<{ sessionId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, context: Context) {
  try {
    const guard = await requireAdmin();
    if (guard.response) return guard.response;

    const { sessionId } = await context.params;
    if (!UUID_RE.test(sessionId)) {
      return NextResponse.json({ error: "معرّف الجلسة غير صالح." }, { status: 400 });
    }

    const url = new URL(request.url);
    const rawFilter = url.searchParams.get("filter");
    const filterMode: AttendanceFilterMode =
      rawFilter === "attempted" || rawFilter === "missing" ? rawFilter : "all";
    const searchQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 120);

    const report = await loadAttendanceReport(sessionId);
    if (!report) {
      return NextResponse.json({ error: "الجلسة غير موجودة." }, { status: 404 });
    }

    const xlsxBuffer = await buildAttendanceReportExcelBuffer(report, {
      filterMode,
      searchQuery,
    });
    const { asciiName, utf8Name } = buildAttendanceReportExcelFilenames(report);

    return new NextResponse(new Uint8Array(xlsxBuffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("GET attendance report Excel error:", err);
    return NextResponse.json(
      { error: "تعذر إنشاء ملف Excel حاليًا." },
      { status: 500 }
    );
  }
}