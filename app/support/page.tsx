import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { canUseOwnerTools } from "@/lib/permissions";
import { Connection } from "./Connection";
import { Supporters } from "./Supporters";
import { dictionaryForLocale, getInterfaceLocale, getTranslations } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const koFiUrl = "https://ko-fi.com/mathwoods";

export async function generateMetadata(): Promise<Metadata> {
  const { title, description } = (await getTranslations()).support;
  const images = ["/art/birch-grove.jpg"];
  return {
    title,
    description,
    alternates: { canonical: "/support" },
    openGraph: { title, description, url: "/support", siteName: "Math Woods", type: "website", images },
    twitter: { card: "summary_large_image", title, description, images }
  };
}

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ invalid?: string }> }) {
  const [locale, user, connection, total, params] = await Promise.all([
    getInterfaceLocale(),
    getCurrentUser(),
    prisma.kofiConnection.findUnique({ where: { id: 1 }, select: { live: true, testedAt: true } }),
    prisma.kofiPayment.aggregate({ _sum: { euroCents: true } }),
    searchParams
  ]);
  const { support } = dictionaryForLocale(locale);
  const raised = (total._sum.euroCents ?? 0) / 100;
  const amount = new Intl.NumberFormat(locale, {
    style: "currency", currency: "EUR", minimumFractionDigits: 0
  }).format(raised);

  return (
    <ForestPageLayout
      title={support.title}
      heroImage="/art/birch-grove.jpg"
      heroAlt="Ivan Shishkin, Birch Grove"
    >
      <div className="grid items-center gap-6 py-3 lg:grid-cols-[1.15fr_1fr] lg:gap-12 lg:py-5">
        <div className="max-w-2xl">
          <p className="font-serif text-2xl font-semibold leading-snug text-balance lg:text-[1.7rem]">
            {support.description}
          </p>
          <p className="mt-4 text-lg leading-relaxed">{support.funding}</p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <a className="button" href={koFiUrl} target="_blank" rel="noopener noreferrer">
              {support.donate}
              <ArrowUpRight size={18} aria-hidden="true" />
            </a>
            {(connection?.live || raised > 0) && (
              <p id="support-total" className="font-semibold">{support.received(amount)}</p>
            )}
          </div>
          <p className="mt-5">
            {support.volunteer}{" "}
            <Link href="/contributing/tasks" className="underline underline-offset-4">{support.tasks}</Link>.
          </p>
        </div>
        <Image
          src="/art/bear-family.webp"
          alt={support.bearFamilyAlt}
          width={1535}
          height={1025}
          sizes="(min-width: 1312px) 565px, (min-width: 1024px) 44vw, (min-width: 720px) 672px, 100vw"
          className="h-auto w-full max-w-2xl rounded-xl lg:max-w-none"
        />
      </div>
      <Supporters copy={support} locale={locale} live={Boolean(connection?.live)} />
      {user && canUseOwnerTools(user) && (
        <Connection copy={support} connection={connection} invalid={params.invalid === "token"} />
      )}
    </ForestPageLayout>
  );
}
