import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { Dictionary, InterfaceLocale } from "@/lib/i18n/types";
import { donorKey } from "@/lib/kofi";
import { displayNameForUser } from "@/lib/user-display";
import { changeCredit } from "./actions";

type Props = { copy: Dictionary["support"]; locale: InterfaceLocale; live: boolean };

export async function Supporters({ copy, locale, live }: Props) {
  const user = await getCurrentUser();
  const key = user?.emailVerifiedAt && donorKey(user.email);
  const [credits, donation] = await Promise.all([
    prisma.supportCredit.findMany({
      where: { user: { deletedAt: null } },
      select: {
        userId: true,
        linkProfile: true,
        user: { select: { username: true, displayName: true, profileSlug: true } }
      }
    }),
    key ? prisma.kofiPayment.findFirst({ where: { donorKey: key }, select: { year: true } }) : null
  ]);
  const own = credits.find(credit => credit.userId === user?.id);
  credits.sort((a, b) => displayNameForUser(a.user).localeCompare(displayNameForUser(b.user), locale, { sensitivity: "base" }));

  return (
    <section className="mt-5 border-t border-line pt-6" id="supporters">
      <h2 className="font-serif text-3xl font-semibold">{copy.thanks}</h2>
      <p className="mt-3 max-w-3xl leading-relaxed">{copy.thanksIntro}</p>
      {credits.length > 0 && (
        <ul className="my-5 flex flex-wrap gap-x-6 gap-y-2 font-semibold">
          {credits.map(credit => (
            <li className="max-w-full break-words" key={credit.userId}>
              {credit.linkProfile ? (
                <Link href={`/profile/${credit.user.profileSlug}`} className="underline underline-offset-4">
                  {displayNameForUser(credit.user)}
                </Link>
              ) : displayNameForUser(credit.user)}
            </li>
          ))}
        </ul>
      )}
      {user && (donation || own) ? (
        <form action={changeCredit} className="mt-4 flex flex-wrap gap-3 text-sm">
          <p className="w-full">{copy.linked(displayNameForUser(user))}</p>
          {donation && (!own || own.linkProfile) && (
            <button className="button secondary" name="visibility" value="name">{copy.show}</button>
          )}
          {donation && !own?.linkProfile && (
            <button className="button secondary" name="visibility" value="profile">{copy.link}</button>
          )}
          {own && <button className="button secondary" name="visibility" value="hidden">{copy.hide}</button>}
        </form>
      ) : live && (
        <p className="muted mt-4 max-w-3xl text-sm leading-relaxed">
          {copy.privacy}{" "}
          {!user && <Link className="underline" href="/login?returnTo=%2Fsupport">{copy.login}</Link>}
        </p>
      )}
    </section>
  );
}
