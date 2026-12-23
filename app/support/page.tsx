import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { supportYear } from "@/lib/kofi";
import { canUseOwnerTools } from "@/lib/permissions";
import { Connection } from "./Connection";
import { Supporters } from "./Supporters";
import styles from "./support.module.css";
import { dictionaryForLocale, getInterfaceLocale, getTranslations } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const monthlyCost = 50;
const annualGoal = monthlyCost * 12;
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
  const year = supportYear();
  const [locale, user, connection, total, params] = await Promise.all([
    getInterfaceLocale(),
    getCurrentUser(),
    prisma.kofiConnection.findUnique({ where: { id: 1 }, select: { live: true, testedAt: true } }),
    prisma.kofiPayment.aggregate({ where: { year }, _sum: { euroCents: true } }),
    searchParams
  ]);
  const { support } = dictionaryForLocale(locale);
  const euros = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0
  });

  const raised = (total._sum.euroCents ?? 0) / 100;
  const amount = new Intl.NumberFormat(locale, {
    style: "currency", currency: "EUR", minimumFractionDigits: 0
  }).format(raised);

  return (
    <ForestPageLayout
      title={support.title}
      description={support.description}
      heroImage="/art/birch-grove.jpg"
      heroAlt="Ivan Shishkin, Birch Grove"
    >
      <div className="grid items-start gap-6 py-3 md:grid-cols-[1fr_21rem] md:gap-12 md:py-6">
        <section className="max-w-2xl">
          <h2 className="font-serif text-3xl font-semibold">{support.heading}</h2>
          <p className="mt-4 text-lg leading-relaxed">{support.funding}</p>
          {(connection?.live || raised > 0) && (
            <div className="mt-6">
              <div className="flex flex-wrap justify-between gap-1 font-semibold">
                <label htmlFor="support-progress">{support.progress(year)}</label>
                <span>{support.received(amount, euros.format(annualGoal))}</span>
              </div>
              <progress
                className={styles.progress}
                id="support-progress"
                value={Math.min(raised, annualGoal)}
                max={annualGoal}
                aria-valuetext={support.received(amount, euros.format(annualGoal))}
              />
              <p className="muted text-sm leading-relaxed">{support.gross}</p>
            </div>
          )}
          <p className="mt-5">
            {support.volunteer}{" "}
            <Link href="/contributing/tasks" className="underline underline-offset-4">
              {support.tasks}
            </Link>.
          </p>
        </section>

        <section className="panel p-5 md:p-6">
          <h2 className="font-semibold">{support.budget}</h2>
          <p className="mt-3">
            <strong className="font-serif text-5xl font-semibold">{euros.format(monthlyCost)}</strong>{" "}
            {support.monthly}
          </p>
          <p className="muted mt-1">{support.yearly(euros.format(annualGoal))}</p>
          <p className="mt-4 text-sm leading-relaxed">{support.payment}</p>
          <a className="button mt-4 w-full" href={koFiUrl} target="_blank" rel="noopener noreferrer">
            {support.donate}
            <ArrowUpRight size={18} aria-hidden="true" />
          </a>
        </section>
      </div>
      <Supporters copy={support} locale={locale} live={Boolean(connection?.live)} />
      {user && canUseOwnerTools(user) && (
        <Connection copy={support} connection={connection} invalid={params.invalid === "token"} />
      )}
    </ForestPageLayout>
  );
}
