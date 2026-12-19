// Shared client-side types + fetchers for real course data (PostgreSQL via /api/courses).
// Matches the JSON shape returned by the public courses API — no mock-data involved.

export interface ApiCurriculumItem {
  id: string;
  title: string;
  titleEn: string;
  duration: string;
  type: string;
  videoUrl: string;
  locked?: boolean;
  hasExam?: boolean;
}

export interface ApiCourseReference {
  id: string;
  type: string;
  titleAr: string;
  titleEn: string;
  authorName: string | null;
  contentUrl: string;
  categoryAr: string | null;
  categoryEn: string | null;
}

export interface ApiCourse {
  id: string;
  title: string;
  titleEn: string;
  instructor: string;
  instructorEn: string;
  description: string;
  descriptionEn: string;
  image: string;
  path: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  pathAr: string;
  pathEn: string;
  duration: string;
  // Manual course duration in seconds (NULL = unspecified). The single
  // source of course length shown to students.
  durationSeconds: number | null;
  lessons: number;
  curriculum: ApiCurriculumItem[];
  examLessonIds?: string[];
  references: ApiCourseReference[];
  progress?: number;
  completedLessonIds?: string[];
}

const COURSES_CACHE_TTL_MS = 15_000;
let coursesCache: { data: ApiCourse[]; expiresAt: number } | null = null;
let coursesInFlight: Promise<ApiCourse[]> | null = null;

export function invalidateCoursesCache(): void {
  coursesCache = null;
}

export async function fetchCourses(): Promise<ApiCourse[]> {
  if (coursesCache && Date.now() < coursesCache.expiresAt) {
    return coursesCache.data;
  }
  if (coursesInFlight) {
    return coursesInFlight;
  }

  const request = (async () => {
    try {
      const response = await fetch("/api/courses");
      if (!response.ok) return [];
      const data: unknown = await response.json();
      const list = Array.isArray(data) ? (data as ApiCourse[]) : [];
      coursesCache = { data: list, expiresAt: Date.now() + COURSES_CACHE_TTL_MS };
      return list;
    } catch {
      return [];
    } finally {
      coursesInFlight = null;
    }
  })();

  coursesInFlight = request;
  return request;
}

export async function fetchCourse(id: string): Promise<ApiCourse | null> {
  const response = await fetch(`/api/courses/${id}`, { cache: "no-store" });
  if (!response.ok) return null;
  return (await response.json()) as ApiCourse;
}