import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { friendsMenuDataForUser } from "@/lib/friends-menu";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const includeMembers = new URL(request.url).searchParams.get("members") === "1";
  return NextResponse.json(await friendsMenuDataForUser(user, includeMembers), {
    headers: { "Cache-Control": "no-store" }
  });
}
