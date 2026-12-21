import { prisma } from "@/lib/prisma";
import { passedExamIdsForStudent } from "@/lib/exams-server";

// Server-side lesson gating. A lesson's exam lives on the lesson itself
// (Exam.lessonId); the student must pass it before any *later* lesson in
// orderIndex becomes reachable. Locks are cumulative: an unmet required exam in
// any earlier lesson keeps every following lesson locked. Truth is always read
// from ExamAttempt rows, so hiding UI is never the protection.

export interface GateLesson {
  id: string;
  titleAr: string;
  titleEn: string;
  orderIndex: number;
  videoUrl: string;
}

export interface GateExamRef {
  id: string;
  lessonId: string;
  titleAr: string;
  titleEn: string;
  passingScorePercentage: number;
  maxAttempts: number;
  questionCount: number;
  available: boolean;
}

export interface CourseGate {
  lessons: GateLesson[];
  /** All exams linked to a lesson, keyed by lesson id (ordered by creation). */
  examsByLesson: Map<string, GateExamRef[]>;
  /** Lessons that actually gate the next lesson (>=1 answerable exam). */
  gatedLessonIds: Set<string>;
  /** Lessons whose gate is satisfied for this viewer (or that have no gate). */
  clearedLessonIds: Set<string>;
  /** Lessons the viewer may not open yet. */
  lockedLessonIds: Set<string>;
}

// Loads one course and resolves the access state for a viewer in 2 batched DB
// round-trips (constant query count regardless of how many exams exist).
export async function loadCourseGate(studentId: string | null, courseId: string): Promise<CourseGate> {
  const [lessons, exams] = await Promise.all([
    prisma.lesson.findMany({
      where: { courseId },
      orderBy: { orderIndex: "asc" },
      select: { id: true, titleAr: true, titleEn: true, orderIndex: true, videoUrl: true },
    }),
    prisma.exam.findMany({
      where: { courseId, lessonId: { not: null } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        lessonId: true,
        titleAr: true,
        titleEn: true,
        passingScorePercentage: true,
        maxAttempts: true,
      },
    }),
  ]);

  const examsByLesson = new Map<string, GateExamRef[]>();
  const gatedLessonIds = new Set<string>();

  if (exams.length === 0) {
    return {
      lessons,
      examsByLesson,
      gatedLessonIds,
      clearedLessonIds: new Set(lessons.map((lesson) => lesson.id)),
      lockedLessonIds: new Set<string>(),
    };
  }

  const examIds = exams.map((exam) => exam.id);
  const [questionCounts, invalidRows, passedExamIds] = await Promise.all([
    prisma.examQuestion.groupBy({
      by: ["examId"],
      where: { examId: { in: examIds } },
      _count: { _all: true },
    }),
    prisma.examQuestion.findMany({
      where: { examId: { in: examIds }, options: { none: { isCorrect: true } } },
      select: { examId: true },
      distinct: ["examId"],
    }),
    studentId ? passedExamIdsForStudent(studentId, examIds) : Promise.resolve(new Set<string>()),
  ]);

  const countByExam = new Map<string, number>(
    questionCounts.map((row) => [row.examId, row._count._all])
  );
  const invalidExamIds = new Set(invalidRows.map((row) => row.examId));

  for (const exam of exams) {
    if (!exam.lessonId) continue;
    const questionCount = countByExam.get(exam.id) ?? 0;
    const available = questionCount > 0 && !invalidExamIds.has(exam.id);
    const ref: GateExamRef = {
      id: exam.id,
      lessonId: exam.lessonId,
      titleAr: exam.titleAr,
      titleEn: exam.titleEn,
      passingScorePercentage: exam.passingScorePercentage,
      maxAttempts: exam.maxAttempts,
      questionCount,
      available,
    };
    const list = examsByLesson.get(exam.lessonId) ?? [];
    list.push(ref);
    examsByLesson.set(exam.lessonId, list);
    if (ref.available) {
      gatedLessonIds.add(exam.lessonId);
    }
  }

  // A gated lesson is cleared once the viewer passed at least one of its
  // answerable exams; un-gated lessons are always cleared.
  const clearedLessonIds = new Set<string>();
  for (const lesson of lessons) {
    if (!gatedLessonIds.has(lesson.id)) {
      clearedLessonIds.add(lesson.id);
      continue;
    }
    const list = examsByLesson.get(lesson.id) ?? [];
    if (list.some((exam) => exam.available && passedExamIds.has(exam.id))) {
      clearedLessonIds.add(lesson.id);
    }
  }

  // Locks are cumulative: once any earlier lesson has an unmet required exam,
  // every following lesson stays locked until that exam is passed.
  const lockedLessonIds = new Set<string>();
  let hasEarlierUnmetGate = false;
  for (const lesson of lessons) {
    if (hasEarlierUnmetGate) lockedLessonIds.add(lesson.id);
    if (gatedLessonIds.has(lesson.id) && !clearedLessonIds.has(lesson.id)) {
      hasEarlierUnmetGate = true;
    }
  }

  return { lessons, examsByLesson, gatedLessonIds, clearedLessonIds, lockedLessonIds };
}

export interface CourseExamGateResult {
  locked: boolean;
  courseId: string;
  requiredLesson: { id: string; titleAr: string; titleEn: string } | null;
  requiredExam: { id: string; titleAr: string; titleEn: string } | null;
}

export async function loadCourseExamGate(
  studentId: string | null,
  courseId: string
): Promise<CourseExamGateResult> {
  const gate = await loadCourseGate(studentId, courseId);

  // Find the last gated lesson (in orderIndex) that has at least one available exam.
  let lastGatedLesson: GateLesson | null = null;
  let lastAvailableExam: GateExamRef | null = null;

  for (const lesson of gate.lessons) {
    const exams = gate.examsByLesson.get(lesson.id) ?? [];
    const availableExams = exams.filter((e) => e.available);
    if (availableExams.length > 0) {
      lastGatedLesson = lesson;
      lastAvailableExam = availableExams[availableExams.length - 1];
    }
  }

  if (!lastGatedLesson || !lastAvailableExam) {
    return { locked: false, courseId, requiredLesson: null, requiredExam: null };
  }

  const passed = gate.clearedLessonIds.has(lastGatedLesson.id);
  if (passed) {
    return { locked: false, courseId, requiredLesson: null, requiredExam: null };
  }

  return {
    locked: true,
    courseId,
    requiredLesson: {
      id: lastGatedLesson.id,
      titleAr: lastGatedLesson.titleAr,
      titleEn: lastGatedLesson.titleEn,
    },
    requiredExam: {
      id: lastAvailableExam.id,
      titleAr: lastAvailableExam.titleAr,
      titleEn: lastAvailableExam.titleEn,
    },
  };
}