import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { buildExamDetail } from "@/lib/exams-server";
import { loadCourseExamGate } from "@/lib/lesson-gate";
import { getExamAttendanceTimer, verifyStudentExamAttendance } from "@/lib/attendance";

type Context = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: Context) {
  const session = await auth();
  const studentId = session?.user?.id;
  if (!studentId) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });

  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });

  const exam = await prisma.exam.findUnique({
    where: { id },
    select: { id: true, courseId: true, lessonId: true },
  });
  if (!exam) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });

  const attendanceGate = await verifyStudentExamAttendance(exam.id, studentId);
  if (!attendanceGate.allowed) {
    return NextResponse.json(
      {
        error: "ATTENDANCE_REQUIRED",
        reason: attendanceGate.reason,
        message: attendanceGate.messageAr,
      },
      { status: 403 }
    );
  }

  if (!exam.lessonId) {
    const examGate = await loadCourseExamGate(studentId, exam.courseId);
    if (examGate.locked) {
      return NextResponse.json(
        {
          error: "COURSE_EXAM_LOCKED",
          message: "يجب اجتياز الاختبار الفرعي الأخير قبل فتح الاختبار الشامل النهائي.",
          courseId: exam.courseId,
          requiredLesson: examGate.requiredLesson,
          requiredExam: examGate.requiredExam,
        },
        { status: 403 }
      );
    }
  }

  const detail = await buildExamDetail(id, studentId);
  if (!detail) return NextResponse.json({ error: "الاختبار غير موجود" }, { status: 404 });

  const attendanceSession = await getExamAttendanceTimer(exam.id);
  return NextResponse.json({ ...detail, attendanceSession });
}