"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOwner, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { clearRejectedTest } from "@/lib/kofi-test-status";
import { donorKey, tokenDigest } from "@/lib/kofi";

export async function changeCredit(form: FormData) {
  const user = await requireUser("/support");
  const userId = user.id;
  const visibility = form.get("visibility");
  if (visibility === "hidden") {
    await prisma.supportCredit.deleteMany({ where: { userId } });
  } else if (visibility === "name" || visibility === "profile") {
    const key = user.emailVerifiedAt && donorKey(user.email);
    if (!key || !(await prisma.kofiPayment.findFirst({ where: { donorKey: key }, select: { year: true } }))) {
      redirect("/support");
    }
    const linkProfile = visibility === "profile";
    await prisma.supportCredit.upsert({
      where: { userId },
      create: { userId, linkProfile },
      update: { linkProfile }
    });
  }
  revalidatePath("/support");
}

export async function configureKofi(form: FormData) {
  await requireOwner();
  const action = form.get("connection");
  if (action === "configure") {
    const token = String(form.get("token") ?? "").trim();
    if (token.length < 16 || token.length > 256 || /\s/.test(token)) redirect("/support?invalid=token#kofi");
    const digest = tokenDigest(token);
    await clearRejectedTest();
    await prisma.kofiConnection.upsert({
      where: { id: 1 },
      create: { tokenDigest: digest },
      update: { tokenDigest: digest, live: false, testedAt: null }
    });
  } else if (action === "activate") {
    await prisma.kofiConnection.updateMany({
      where: { id: 1, testedAt: { not: null } },
      data: { live: true }
    });
  } else if (action === "disconnect") {
    await prisma.kofiConnection.deleteMany({ where: { id: 1 } });
  }
  revalidatePath("/support");
}
