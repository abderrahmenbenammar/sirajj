import ExcelJS from "exceljs";
import { formatDisplayDateTime } from "@/lib/exam-review";
import {
  filterAttendanceRecords,
  type AttendanceFilterMode,
  type AttendanceReportPayload,
} from "@/lib/attendance-report";

export function buildAttendanceReportExcelFilenames(
  data: AttendanceReportPayload
): { asciiName: string; utf8Name: string } {
  const shortId = data.session.id.slice(0, 8);
  const safeTitle = data.session.title
    .replace(/[\\/:*?"<>|\r\n]+/g, " ")
    .replace(/\s+/g, "-")
    .trim()
    .slice(0, 60);
  return {
    asciiName: `attendance-report-${shortId}.xlsx`,
    utf8Name: `كشف-الحضور-${safeTitle || shortId}.xlsx`,
  };
}

export async function buildAttendanceReportExcelBuffer(
  data: AttendanceReportPayload,
  options?: { filterMode?: AttendanceFilterMode; searchQuery?: string }
): Promise<Buffer> {
  const filterMode: AttendanceFilterMode = options?.filterMode ?? "all";
  const searchQuery = (options?.searchQuery ?? "").trim();

  const visibleRecords = filterAttendanceRecords(data.records, filterMode, searchQuery);
  const questions = data.exam?.questions ?? [];
  const totalPoints = data.exam?.totalPoints ?? 0;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "منصة سراج التعليمية";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("كشف الحضور", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
  });

  const columns: Array<{ header: string; key: string; width: number }> = [
    { header: "اسم الطالب", key: "fullName", width: 24 },
    { header: "البريد الإلكتروني", key: "email", width: 32 },
    { header: "حالة الحضور", key: "attendanceStatus", width: 16 },
    { header: "طريقة التحقق", key: "method", width: 16 },
    { header: "وقت الحضور", key: "verifiedAt", width: 20 },
    { header: "الدرجة", key: "score", width: 12 },
    { header: "العلامة الكاملة", key: "totalPoints", width: 16 },
    { header: "النسبة المئوية", key: "percentage", width: 16 },
  ];

  questions.forEach((q, i) => {
    columns.push(
      { header: `س${i + 1}: ${q.questionTextAr}`, key: `q_${i}`, width: 34 },
      { header: `حالة س${i + 1}`, key: `qs_${i}`, width: 14 }
    );
  });

  sheet.columns = columns;

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: "thin", color: { argb: "FFCBD5E1" } },
    left: { style: "thin", color: { argb: "FFCBD5E1" } },
    bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
    right: { style: "thin", color: { argb: "FFCBD5E1" } },
  };

  let maxHeaderLines = 1;
  const headerRow = sheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const text = String(cell.value ?? "");
    const colWidth = columns[colNumber - 1]?.width ?? 20;
    const estimatedLines = Math.ceil(text.length / Math.max(10, colWidth - 2));
    if (estimatedLines > maxHeaderLines) maxHeaderLines = estimatedLines;

    cell.font = { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: "FF065F46" } },
      left: { style: "thin", color: { argb: "FF065F46" } },
      bottom: { style: "medium", color: { argb: "FF065F46" } },
      right: { style: "thin", color: { argb: "FF065F46" } },
    };
  });
  headerRow.height = Math.min(Math.max(30, maxHeaderLines * 18 + 8), 110);

  for (const [rowIdx, r] of visibleRecords.entries()) {
    const attempt = r.latestAttempt;
    const answersMap = new Map(
      (attempt?.answers ?? []).map((a) => [a.questionId, a])
    );

    const rowData: Record<string, string | number | null> = {
      fullName: r.fullName ?? r.email ?? r.studentId,
      email: r.email ?? "",
      attendanceStatus: r.status === "verified" ? "حضور مؤكد" : r.status,
      method: r.method,
      verifiedAt: formatDisplayDateTime(r.verifiedAt),
      score: attempt ? attempt.score : "لم يؤد الاختبار",
      totalPoints: data.exam ? totalPoints : null,
      percentage: attempt ? attempt.scorePercentage / 100 : null,
    };

    questions.forEach((q, i) => {
      const ans = answersMap.get(q.id);
      if (!ans) {
        rowData[`q_${i}`] = "—";
        rowData[`qs_${i}`] = "لم يجب";
      } else {
        rowData[`q_${i}`] = ans.selectedOptionTextAr;
        rowData[`qs_${i}`] = ans.isCorrect ? "صحيحة" : "خاطئة";
      }
    });

    const row = sheet.addRow(rowData);
    const isEven = rowIdx % 2 === 1;
    const baseBg = isEven ? "FFF8FAFC" : "FFFFFFFF";

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: "Arial", size: 10.5, color: { argb: "FF0F172A" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: baseBg } };
      cell.border = thinBorder;

      const key = columns[colNumber - 1]?.key ?? "";
      if (key === "email" || key === "verifiedAt") {
        cell.alignment = { horizontal: "left", vertical: "middle", wrapText: false };
      } else if (
        key === "attendanceStatus" ||
        key === "method" ||
        key === "score" ||
        key === "totalPoints" ||
        key === "percentage" ||
        key.startsWith("qs_")
      ) {
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      } else {
        cell.alignment = { horizontal: "right", vertical: "middle", wrapText: true };
      }

      if (key === "percentage" && attempt) {
        cell.numFmt = Number.isInteger(attempt.scorePercentage) ? "0%" : "0.##%";
      }

      if (key === "attendanceStatus" && r.status === "verified") {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD1FAE5" } };
        cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF065F46" } };
      }

      if (key === "score" && !attempt) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
        cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF92400E" } };
      }

      if (key.startsWith("qs_")) {
        const val = String(cell.value ?? "");
        if (val === "صحيحة") {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD1FAE5" } };
          cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF065F46" } };
        } else if (val === "خاطئة") {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE4E6" } };
          cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF9F1239" } };
        } else {
          cell.font = { name: "Arial", size: 10, color: { argb: "FF64748B" } };
        }
      }
    });
  }

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columns.length },
  };

  const attemptedRecords = data.records.filter((r) => Boolean(r.latestAttempt));
  const avgPercentage =
    attemptedRecords.length > 0
      ? Math.round(
          (attemptedRecords.reduce(
            (acc, r) => acc + (r.latestAttempt?.scorePercentage ?? 0),
            0
          ) /
            attemptedRecords.length) *
            100
        ) / 100
      : 0;

  const summarySheet = workbook.addWorksheet("ملخص الجلسة", {
    views: [{ rightToLeft: true }],
  });
  summarySheet.columns = [
    { key: "label", width: 26 },
    { key: "value", width: 52 },
  ];

  const summaryRows: Array<[string, string | number]> = [
    ["الدورة", data.session.courseTitleAr],
    ["عنوان الجلسة", data.session.title],
    ["الاختبار المرتبط", data.exam?.titleAr ?? "لا يوجد اختبار مرتبط"],
    ["عدد الأسئلة", questions.length],
    ["العلامة الكاملة", totalPoints],
    ["إجمالي الحضور المؤكد", data.records.length],
    ["أدّوا الاختبار", attemptedRecords.length],
    ["لم يؤدّوا بعد", data.records.length - attemptedRecords.length],
    ["متوسط الدرجات", `${avgPercentage}%`],
    ["السجلات المصدّرة (بعد التصفية)", visibleRecords.length],
    ["تاريخ التصدير", formatDisplayDateTime(new Date().toISOString())],
  ];

  for (const [label, value] of summaryRows) {
    const row = summarySheet.addRow({ label, value });
    const c1 = row.getCell(1);
    const c2 = row.getCell(2);
    c1.font = { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    c1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } };
    c1.alignment = { horizontal: "right", vertical: "middle" };
    c1.border = thinBorder;

    c2.font = { name: "Arial", size: 11, color: { argb: "FF0F172A" } };
    c2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
    c2.alignment = { horizontal: "right", vertical: "middle", wrapText: true };
    c2.border = thinBorder;
    row.height = 24;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}