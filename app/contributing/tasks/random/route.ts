import { NextRequest, NextResponse } from "next/server";
import { contributionTaskItems } from "@/lib/contribution-task-items";
import { parseContributionTaskKey, type ContributionTaskKey } from "@/lib/contribution-tasks";
import { pickRandomDifferent } from "@/lib/random-content";

type Candidate = { href: string; slug: string };

function redirectTo(path: string, request: NextRequest, task?: ContributionTaskKey, selectedSlug?: string) {
  const response = new NextResponse(null, {
    status: 307,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Location: path
    }
  });
  if (task && selectedSlug) {
    response.cookies.set(`mw_contribution_${task}`, selectedSlug, {
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:"
    });
  }
  return response;
}

async function candidatesForTask(task: ContributionTaskKey): Promise<Candidate[]> {
  return (await contributionTaskItems(task)).map(({ slug, href }) => ({ slug, href }));
}

export async function GET(request: NextRequest) {
  const task = parseContributionTaskKey(request.nextUrl.searchParams.get("task"));
  if (!task) return redirectTo("/contributing/tasks", request);

  const candidates = await candidatesForTask(task);
  if (!candidates.length) return redirectTo("/contributing/tasks", request);

  const cookieName = `mw_contribution_${task}`;
  const previousSlug = request.cookies.get(cookieName)?.value;
  const candidate = pickRandomDifferent(candidates, candidates.find((item) => item.slug === previousSlug));
  if (!candidate) return redirectTo("/contributing/tasks", request);

  const target = new URL(candidate.href, request.nextUrl.origin);
  const completedSlug = request.nextUrl.searchParams.get("completed")?.trim();
  if (completedSlug) target.searchParams.set("completed", completedSlug);

  return redirectTo(`${target.pathname}${target.search}`, request, task, candidate.slug);
}
