export type NextStep =
  | { kind: "login"; href: string }
  | { kind: "resume_exam"; href: string; examTitle: string }
  | { kind: "take_lesson_exam"; href: string; labelAr: string; labelEn: string }
  | { kind: "next_lesson"; href: string; title: string }
  | { kind: "take_course_exam"; href: string; examTitle: string }
  | { kind: "certificate"; href: string }
  | { kind: "course_complete"; href: string };

export interface CourseNavState {
  courseId: string;
  isAuthenticated: boolean;
  returnTo: string;
  inProgressAttempt?: { examId: string; title: string } | null;
  currentLesson?: {
    id: string;
    isComplete: boolean;
    exam?: { id: string; passed: boolean; embeddedAnchor?: string } | null;
  } | null;
  nextLesson?: { id: string; title: string; isLocked: boolean } | null;
  courseExam?: { id: string; title: string; passed: boolean } | null;
  allLessonsComplete: boolean;
  certificateEligible: boolean;
  hasCertificate: boolean;
}

export function resolveStudentNextStep(s: CourseNavState): NextStep {
  if (!s.isAuthenticated) {
    return {
      kind: "login",
      href: `/login?callbackUrl=${encodeURIComponent(s.returnTo)}`,
    };
  }

  // الأولوية 1: إذا كان لدى الطالب اختبار جارٍ لم يُنهِه
  if (s.inProgressAttempt) {
    return {
      kind: "resume_exam",
      href: `/exams/${s.inProgressAttempt.examId}`,
      examTitle: s.inProgressAttempt.title,
    };
  }

  // الأولوية 2: الدرس الحالي له اختبار لم يُجتَز بعد
  if (s.currentLesson?.isComplete && s.currentLesson.exam && !s.currentLesson.exam.passed) {
    return {
      kind: "take_lesson_exam",
      href: s.currentLesson.exam.embeddedAnchor ?? `/exams/${s.currentLesson.exam.id}`,
      labelAr: "ابدأ اختبار الدرس للانتقال إلى التالي",
      labelEn: "Pass the lesson exam to continue",
    };
  }

  // الأولوية 3: يوجد درس تالٍ متاح
  if (s.nextLesson && !s.nextLesson.isLocked) {
    return {
      kind: "next_lesson",
      href: `/courses/${s.courseId}/lessons/${s.nextLesson.id}`,
      title: s.nextLesson.title,
    };
  }

  // الأولوية 4: الدروس مكتملة لكن اختبار الدورة لم يُجتَز
  if (s.allLessonsComplete && s.courseExam && !s.courseExam.passed) {
    return {
      kind: "take_course_exam",
      href: `/exams/${s.courseExam.id}`,
      examTitle: s.courseExam.title,
    };
  }

  // الأولوية 5: الشهادة جاهزة أو مُصدَرة بالفعل
  if (s.certificateEligible || s.hasCertificate) {
    return {
      kind: "certificate",
      href: `/courses/${s.courseId}#certificate`,
    };
  }

  return { kind: "course_complete", href: `/courses/${s.courseId}` };
}
