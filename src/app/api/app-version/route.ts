import { NextResponse } from "next/server";
import releaseInfo from "@/lib/app-release.json";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(releaseInfo, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
    },
  });
}
