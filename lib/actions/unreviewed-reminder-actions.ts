"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { dailyProblemDateKey } from "@/lib/daily-problem-schedule";
import { UNREVIEWED_REMINDER_COOKIE } from "@/lib/unreviewed-problem-reminder";

/** "J'ai compris": hides the reminder until the next day, in this browser. */
export async function dismissUnreviewedReminderAction() {
  await requireUser();
  (await cookies()).set(UNREVIEWED_REMINDER_COOKIE, dailyProblemDateKey(), {
    httpOnly: true,
    maxAge: 2 * 24 * 60 * 60,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
  });
  revalidatePath("/problems");
}
