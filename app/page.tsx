import { AttemptStatus, FriendshipStatus } from "@prisma/client";
import Image from "next/image";
import { cookies } from "next/headers";
import Link from "next/link";
import type { Route } from "next";
import { Heart, Target } from "lucide-react";
import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { DailyProblemCard } from "@/components/DailyProblemCard";
import { DailyTipCard } from "@/components/DailyTipCard";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { HomeContestCard } from "@/components/HomeContestCard";
import { HomeEditorialSwitcher } from "@/components/HomeEditorialSwitcher";
import { shouldPrioritizeHomeContest } from "@/lib/home-contest-priority";
import { FieldHelp } from "@/components/FieldHelp";
import { getHomePublicStats } from "@/lib/home-public-stats";
import { maybeSendContestLifecycleNotifications } from "@/lib/actions/contest-actions";
import { Difficulty } from "@/components/Difficulty";
import { ProgressTicks } from "@/components/ProgressTicks";
import { RevealSolvedDailyProblem } from "@/components/RevealSolvedDailyProblem";
import { UserAvatar } from "@/components/UserAvatar";
import { cappedAnnouncementCount, unreadAnnouncementCount } from "@/lib/announcements";
import { getCurrentUser } from "@/lib/auth";
import {
  dailyProblemDefaultImageUrl,
  dailyProblemDateKey
} from "@/lib/daily-problem-schedule";
import { getOrCreateDailyProblemSchedule } from "@/lib/automatic-daily-problem";
import { loadDailyProblemFlashback } from "@/lib/daily-problem-flashback";
import { canUseModerationTools } from "@/lib/permissions";
import { dailyQuote } from "@/lib/daily-quote";
import { QuoteFace } from "@/components/quotes/QuoteFace";
import { loadDailyTip } from "@/lib/daily-tip";
import { prisma } from "@/lib/db";
import { EXPLORATIONS_ENABLED } from "@/lib/feature-flags";
import {
  HOME_GUEST_PROBLEM_GROUP_IDS,
  sortHomeGuestProblemsByDifficulty
} from "@/lib/home-guest-problems";
import { parentProblemDomainForCode, SELECTABLE_PROBLEM_DOMAINS, translatedDomainLabel } from "@/lib/domains";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import type { Dictionary } from "@/lib/i18n/types";
import { ACTIVE_CONTENT_LANGUAGES } from "@/lib/languages";
import { renderMarkdown } from "@/lib/markdown";
import { buildProblemProgress, problemProgressSelect } from "@/lib/progress";
import { RECOMMENDABLE_PROBLEM_WHERE } from "@/lib/problem-recommendation-eligibility";
import { defaultProblemQualityWhere, visibleProblemWhere } from "@/lib/problem-visibility";
import {
  defaultProblemContentTypesForMathLevel,
  problemContentTypesCookieName,
  problemContentTypeWhere,
  rememberedProblemContentTypes
} from "@/lib/problem-content-types";
import { HOME_RECOMMENDATION_LIMIT, recommendationBatchView } from "@/lib/recommendation-presentation";
import { RecommendationBatchCards } from "@/components/RecommendationBatchCards";
import { recommendationsForUser } from "@/lib/recommendation-engine";
import { getPreferredContentLanguage } from "@/lib/server-language";
import {
  selectContentTranslation,
  selectExactContentTranslation,
  selectContentTranslationsByGroup
} from "@/lib/translation-routing";
import { selectTipProblemTranslations } from "@/lib/tip-problem-translations";
import { displayNameForUser } from "@/lib/user-display";
import {
  contestDateLabel,
  contestIsOpen,
  DEFAULT_CONTEST_IMAGE_URL,
  localizedContestText
} from "@/lib/problem-contests";
import { dailyTipImage, tipImageObjectPosition } from "@/lib/tip-images";
import { homePriorityForLocale } from "@/lib/home-priorities";

export const dynamic = "force-dynamic";

const dashboardCopy = {
  en: {
    problemOfDay: "Problem of the day",
    weeklyContest: "Weekly contest",
    contestDeadline: "Deadline",
    contestStarts: "Opens",
    contestPoints: "reputation points",
    contestAction: "Enter the contest",
    contestUpcoming: "See the upcoming contest",
    showSolvedProblemOfDay: "Show problem of the day (already solved)",
    dailyFlashback: "A past problem of the day",
    solveToday: "Solve today's problem",
    solveShort: "Solve the problem",
    dailySolved: (count: number) => `${count} solved it`,
    recommended: "Recommended for you",
    more: "more like these",
    news: "News on Math Woods",
    allProblems: "all problems",
    progress: "Progress",
    solved: (done: number, total: number) => `${done} / ${total} solved`,
    allDomains: (count: number) => `see all ${count} domains`,
    authoredSolves: (count: number) => `Your problems were solved ${count} times`,
    friends: "Friends",
    explorations: "Start an exploration",
    steps: (count: number) => `${count} steps`,
    tip: "Tip of the day",
    method: "Method of the day",
    practice: "Practice",
    by: "by",
    noActivity: "Your friends' recent activity will appear here.",
    prioritiesTitle: "What we're working on",
    prioritiesBody:
      "We are currently reviewing linear algebra problem statements, making the solution editor easier to use, and preparing a monthly team contest for September. The site moves forward one small improvement at a time, and your feedback helps shape what comes next.",
    prioritiesAction: "How to contribute"
  },
  fr: {
    problemOfDay: "Problème du jour",
    weeklyContest: "Concours de la semaine",
    contestDeadline: "Date limite",
    contestStarts: "Ouvre le",
    contestPoints: "points de réputation",
    contestAction: "Participer au concours",
    contestUpcoming: "Voir le prochain concours",
    showSolvedProblemOfDay: "Voir le problème du jour (déjà résolu)",
    dailyFlashback: "Un ancien problème du jour",
    solveToday: "Résoudre le problème du jour",
    solveShort: "Résoudre le problème",
    dailySolved: (count: number) => `${count} l'ont résolu`,
    recommended: "Recommandés pour vous",
    more: "plus de recommandations",
    news: "Nouveautés sur Math Woods",
    allProblems: "tous les problèmes",
    progress: "Progression",
    solved: (done: number, total: number) => `${done} / ${total} résolus`,
    allDomains: (count: number) => `voir les ${count} domaines`,
    authoredSolves: (count: number) => `Vos problèmes ont été résolus ${count} fois`,
    friends: "Amis",
    explorations: "Commencer une exploration",
    steps: (count: number) => `${count} étapes`,
    tip: "Conseil du jour",
    method: "Méthode du jour",
    practice: "S'entraîner",
    by: "par",
    noActivity: "L'activité récente de vos amis apparaîtra ici.",
    prioritiesTitle: "Priorités du moment",
    prioritiesBody:
      "On relit en ce moment les énoncés d'algèbre linéaire, on rend l'éditeur de solutions plus supportable, et le concours mensuel en équipes arrive en septembre. Le site avance par petits coups de pioche — vos remarques orientent la suite.",
    prioritiesAction: "Comment contribuer"
  }
} as const;

const guestDashboardCopy = {
  en: {
    recommendations: "Recommended problems",
    statsLabel: "Explore Math Woods",
    problems: (count: number) => count === 1 ? "problem to solve" : "problems to solve",
    concepts: (count: number) => count === 1 ? "concept to explore" : "concepts to explore",
    resolutions: (count: number) => count === 1 ? "problem solved" : "problems solved",
    resolutionsHelp: "Problems solved by members, counted once per member and problem, across all languages."
  },
  fr: {
    recommendations: "Problèmes recommandés",
    statsLabel: "Explorer Math Woods",
    problems: (count: number) => count === 1 ? "problème à résoudre" : "problèmes à résoudre",
    concepts: (count: number) => count === 1 ? "concept à explorer" : "concepts à explorer",
    resolutions: (count: number) => count === 1 ? "résolution" : "résolutions",
    resolutionsHelp: "Problèmes résolus par les membres, comptés une fois par membre et par problème, toutes langues confondues."
  }
} as const;

function relativeActivityTime(date: Date, locale: string, now = Date.now()) {
  const elapsedSeconds = Math.max(0, Math.floor((now - date.getTime()) / 1000));
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  if (elapsedSeconds < 60) return formatter.format(-elapsedSeconds, "second");
  if (elapsedSeconds < 3600) return formatter.format(-Math.floor(elapsedSeconds / 60), "minute");
  if (elapsedSeconds < 86_400) return formatter.format(-Math.floor(elapsedSeconds / 3600), "hour");
  return formatter.format(-Math.floor(elapsedSeconds / 86_400), "day");
}

export default async function HomePage({
  searchParams
}: {
  searchParams: Promise<{ tour?: string; recommendationSet?: string }>;
}) {
  const { tour = "", recommendationSet } = await searchParams;
  const tourMode = tour === "1";
  const user = await getCurrentUser();
  const [t, locale, preferredLanguage] = await Promise.all([
    getTranslations(),
    getInterfaceLocale(),
    getPreferredContentLanguage()
  ]);
  const copy = dashboardCopy[locale];
  const guestCopy = guestDashboardCopy[locale];
  const storedHomePriority = await prisma.homePriorityContent.findUnique({ where: { language: locale } });
  const homePriority = homePriorityForLocale(storedHomePriority ?? {
    language: locale,
    title: copy.prioritiesTitle,
    body: copy.prioritiesBody
  }, locale);
  const todayContestDateKey = dailyProblemDateKey();
  const featuredContest = await prisma.problemContest.findFirst({
    where: {
      publishedAt: { not: null },
      endDateKey: { gte: todayContestDateKey }
    },
    orderBy: { startDateKey: "asc" }
  });
  if (featuredContest) await maybeSendContestLifecycleNotifications(featuredContest.id);

  const resumeAttempt = user
    ? await prisma.problemAttempt.findFirst({
        where: {
          userId: user.id,
          status: { not: AttemptStatus.SOLVED },
          problem: { status: "PUBLISHED", listed: true }
        },
        orderBy: { updatedAt: "desc" },
        select: { problem: { select: { translationGroupId: true } } }
      })
    : null;
  const resumeTranslations = resumeAttempt
    ? await prisma.problem.findMany({
        where: {
          translationGroupId: resumeAttempt.problem.translationGroupId,
          status: "PUBLISHED",
          listed: true,
          language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) }
        },
        select: {
          title: true,
          slug: true,
          language: true,
          translatedFromProblemId: true
        }
      })
    : [];
  const resumeProblem = selectContentTranslation(
    resumeTranslations.map((problem) => ({
      ...problem,
      isSource: problem.translatedFromProblemId === null
    })),
    locale
  );
  const unreadAnnouncements = user
    ? cappedAnnouncementCount(await unreadAnnouncementCount(user))
    : 0;

  const todayDateKey = dailyProblemDateKey();
  const scheduledDailyProblem = await getOrCreateDailyProblemSchedule(todayDateKey);
  const scheduledDailyGroup =
    scheduledDailyProblem?.problem.status === "PUBLISHED"
    && scheduledDailyProblem.problem.listed
    && !scheduledDailyProblem.problem.isExercise
      ? scheduledDailyProblem.problem.translationGroupId
      : null;
  const chosenDailyGroup = scheduledDailyGroup;
  const dailyTranslations = chosenDailyGroup
    ? await prisma.problem.findMany({
        where: { translationGroupId: chosenDailyGroup, status: "PUBLISHED", listed: true },
        include: { author: true }
      })
    : [];
  const dailyProblem = selectExactContentTranslation(dailyTranslations, preferredLanguage);
  const usesScheduledDailyProblem = Boolean(
    scheduledDailyGroup && dailyProblem?.translationGroupId === scheduledDailyGroup
  );
  const automaticDailyProblemImageUrl = dailyProblemDefaultImageUrl(todayDateKey);
  const dailyProblemImageUrl = usesScheduledDailyProblem
    ? scheduledDailyProblem?.imageUrl || automaticDailyProblemImageUrl
    : automaticDailyProblemImageUrl;
  const dailyProblemImagePosition = tipImageObjectPosition(
    usesScheduledDailyProblem ? scheduledDailyProblem?.imagePositionX : 50,
    usesScheduledDailyProblem ? scheduledDailyProblem?.imagePositionY : 50
  );

  const [recommendedData, guestRecommendationRows, tip, quote, recentProblemRows, explorationRows, friendships] = await Promise.all([
    user ? recommendationsForUser(user.id, 5, preferredLanguage, { batchId: recommendationSet }) : null,
    !user
      ? prisma.problem.findMany({
          where: {
            status: "PUBLISHED",
            listed: true,
            isExercise: false,
            translationGroupId: { in: [...HOME_GUEST_PROBLEM_GROUP_IDS] },
            ...RECOMMENDABLE_PROBLEM_WHERE,
            ...visibleProblemWhere(null)
          },
          select: {
            id: true,
            slug: true,
            title: true,
            language: true,
            translationGroupId: true,
            translatedFromProblemId: true,
            difficulty: true,
            domain: true,
            domains: {
              orderBy: { position: "asc" },
              take: 1,
              select: { mscCode: true }
            }
          }
        })
      : [],
    loadDailyTip(new Date(), preferredLanguage),
    dailyQuote(preferredLanguage, todayDateKey),
    user
      ? prisma.problem.findMany({
          where: {
            status: "PUBLISHED",
            listed: true,
            language: locale
          },
          orderBy: { createdAt: "desc" },
          take: 5,
          include: { author: true }
        })
      : [],
    user && EXPLORATIONS_ENABLED
      ? prisma.playlist.findMany({
          where: {
            status: "PUBLISHED",
            visibility: "PUBLIC",
            language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) }
          },
          orderBy: { updatedAt: "desc" },
          take: 12,
          include: { _count: { select: { circuitNodes: true } } }
        })
      : [],
    user
      ? prisma.friendship.findMany({
          where: {
            status: FriendshipStatus.ACCEPTED,
            OR: [{ requesterId: user.id }, { addresseeId: user.id }]
          },
          select: { requesterId: true, addresseeId: true }
        })
      : []
  ]);
  const guestRecommendations = selectContentTranslationsByGroup(
    guestRecommendationRows.map((problem) => ({
      ...problem,
      isSource: problem.translatedFromProblemId === null
    })),
    locale
  );
  const recentProblems = recentProblemRows;
  const explorations = selectContentTranslationsByGroup(explorationRows, preferredLanguage).slice(0, 3);

  const friendIds = user
    ? friendships.map((friendship) =>
        friendship.requesterId === user.id ? friendship.addresseeId : friendship.requesterId
      )
    : [];
  const [
    dailySolvers,
    progressRows,
    solvedGroups,
    authoredSolves,
    friendProblems,
    friendConcepts,
    friendExplorations,
    friendProofs
  ] = await Promise.all([
    dailyProblem
      ? prisma.problemAttempt.findMany({
          where: {
            status: AttemptStatus.SOLVED,
            problem: { translationGroupId: dailyProblem.translationGroupId }
          },
          distinct: ["userId"],
          orderBy: { updatedAt: "desc" },
          select: { user: true }
        })
      : [],
    user
      ? prisma.problem.findMany({
          where: {
            status: "PUBLISHED",
            listed: true,
            language: { in: ACTIVE_CONTENT_LANGUAGES.map(({ code }) => code) },
            ...defaultProblemQualityWhere(user),
            ...problemContentTypeWhere(rememberedProblemContentTypes(
              (await cookies()).get(problemContentTypesCookieName(user.id))?.value,
              defaultProblemContentTypesForMathLevel(user.mathLevel)
            ))
          },
          select: problemProgressSelect
        })
      : [],
    user
      ? prisma.problemAttempt.findMany({
          where: { userId: user.id, status: AttemptStatus.SOLVED },
          distinct: ["problemId"],
          select: { problem: { select: { translationGroupId: true } } }
        })
      : [],
    user
      ? prisma.problemAttempt.findMany({
          where: { status: AttemptStatus.SOLVED, userId: { not: user.id }, problem: { authorId: user.id } },
          distinct: ["userId", "problemId"],
          select: { id: true }
        })
      : [],
    friendIds.length
      ? prisma.problem.findMany({
          where: {
            authorId: { in: friendIds },
            status: "PUBLISHED",
            listed: true,
            translatedFromProblemId: null
          },
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { createdAt: true, isExercise: true, slug: true, title: true, author: true }
        })
      : [],
    friendIds.length
      ? prisma.concept.findMany({
          where: {
            createdById: { in: friendIds },
            status: { not: "MISSING" },
            translatedFromConceptId: null
          },
          orderBy: { createdAt: "desc" },
          take: 6,
          select: { createdAt: true, slug: true, title: true, createdBy: true }
        })
      : [],
    friendIds.length && EXPLORATIONS_ENABLED
      ? prisma.playlist.findMany({
          where: {
            authorId: { in: friendIds },
            status: "PUBLISHED",
            visibility: "PUBLIC"
          },
          orderBy: { publishedAt: "desc" },
          take: 6,
          select: { publishedAt: true, createdAt: true, slug: true, title: true, author: true }
        })
      : [],
    friendIds.length
      ? prisma.problemProof.findMany({
          where: {
            authorId: { in: friendIds },
            problem: { status: "PUBLISHED", listed: true }
          },
          orderBy: { createdAt: "desc" },
          take: 6,
          select: {
            createdAt: true,
            author: true,
            problem: { select: { slug: true, title: true } }
          }
        })
      : []
  ]);
  const tipPracticeSourceLink = tip
    ? await prisma.tipProblemGroup.findFirst({
        where: { tipId: tip.id },
        orderBy: { position: "asc" },
        select: { translationGroupId: true }
      })
    : null;
  const tipPracticeGroupId = tipPracticeSourceLink?.translationGroupId;
  const tipPracticeCandidates = tipPracticeGroupId
    ? await prisma.problem.findMany({
        where: {
          translationGroupId: tipPracticeGroupId,
          status: "PUBLISHED",
          listed: true
        }
      })
    : [];
  const tipPracticeProblem = tipPracticeSourceLink
    ? selectTipProblemTranslations(
        [{
          translationGroupId: tipPracticeSourceLink.translationGroupId
        }],
        tipPracticeCandidates,
        preferredLanguage
      )[0] ?? null
    : null;
  const tipBodyHtml = tip ? await renderMarkdown(tip.body) : "";
  const selectedTipImage = tip ? dailyTipImage(tip.images, tip.id) : null;
  const publicRecommendations = sortHomeGuestProblemsByDifficulty(guestRecommendations).slice(0, HOME_RECOMMENDATION_LIMIT);
  const recommendationView = await recommendationBatchView(recommendedData, locale, "cards");

  const solvedSet = new Set(solvedGroups.map((attempt) => attempt.problem.translationGroupId));
  const dailyProblemIsSolved = Boolean(
    dailyProblem && solvedSet.has(dailyProblem.translationGroupId)
  );
  const dailyProblemIsOwn = Boolean(user && dailyProblem?.authorId === user.id);
  const dailyFlashback = user && dailyProblemIsSolved && !dailyProblemIsOwn
    ? await loadDailyProblemFlashback(user.id, todayDateKey, preferredLanguage)
    : null;
  const { byDomain, done: totalSolved, total: totalProblems } = buildProblemProgress(progressRows, solvedSet);
  const progress = Object.entries(byDomain)
    .map(([domain, value]) => ({ domain, ...value }))
    .sort((left, right) =>
      right.total - left.total
      || translatedDomainLabel(left.domain, t.home.domainLabels).localeCompare(
        translatedDomainLabel(right.domain, t.home.domainLabels),
        locale
      )
    )
    .slice(0, 5);
  const friendActivity = [
    ...friendProblems.map((entry) => ({
      date: entry.createdAt,
      href: `/problems/${entry.slug}`,
      title: entry.title,
      user: entry.author,
      verb: entry.isExercise
        ? locale === "fr" ? "a créé l'exercice" : "created the exercise"
        : locale === "fr" ? "a créé le problème" : "created the problem"
    })),
    ...friendConcepts.flatMap((entry) => entry.createdBy ? [{
      date: entry.createdAt,
      href: `/concepts/${entry.slug}`,
      title: entry.title,
      user: entry.createdBy,
      verb: locale === "fr" ? "a créé le concept" : "created the concept"
    }] : []),
    ...friendExplorations.map((entry) => ({
      date: entry.publishedAt ?? entry.createdAt,
      href: `/playlists/${entry.slug}/start`,
      title: entry.title,
      user: entry.author,
      verb: locale === "fr" ? "a publié l'exploration" : "published the exploration"
    })),
    ...friendProofs.map((entry) => ({
      date: entry.createdAt,
      href: `/problems/${entry.problem.slug}`,
      title: entry.problem.title,
      user: entry.author,
      verb: locale === "fr" ? "a ajouté une solution à" : "added a solution to"
    }))
  ]
    .sort((left, right) => right.date.getTime() - left.date.getTime())
    .slice(0, 3);
  const dailyProblemCard = dailyProblem ? (
    <DailyProblemCard
      problem={dailyProblem}
      domainLabel={translatedDomainLabel(dailyProblem.domain, t.home.domainLabels)}
      imageUrl={dailyProblemImageUrl}
      imagePosition={dailyProblemImagePosition}
      expectedLanguage={preferredLanguage}
      labels={{
        heading: copy.problemOfDay,
        by: copy.by,
        action: copy.solveToday,
        shortAction: copy.solveShort,
        solved: copy.dailySolved
      }}
      solvers={dailySolvers}
    />
  ) : null;
  const quoteAuthor = quote?.mathematician?.status === "PUBLISHED" ? quote.mathematician : null;
  const quoteCard = quote && (
    <QuoteFace daily quote={quote} locale={locale} portrait={quoteAuthor}
      authorSlug={user && canUseModerationTools(user) ? quoteAuthor?.slug : undefined} />
  );
  const dailyTipCard = tip ? (
    <DailyTipCard
      tip={{
        kind: tip.kind,
        title: tip.title,
        bodyHtml: tipBodyHtml,
        imageUrl: selectedTipImage?.imageUrl ?? tip.imageUrl,
        imagePositionX: selectedTipImage?.imagePositionX ?? tip.imagePositionX,
        imagePositionY: selectedTipImage?.imagePositionY ?? tip.imagePositionY
      }}
      labels={{ tip: copy.tip, method: copy.method, practice: copy.practice }}
      expectedLanguage={preferredLanguage}
      practiceProblem={tipPracticeProblem ? {
        slug: tipPracticeProblem.slug,
        title: tipPracticeProblem.title,
        domainLabel: translatedDomainLabel(tipPracticeProblem.domain, t.home.domainLabels),
        difficulty: tipPracticeProblem.difficulty,
        language: tipPracticeProblem.language
      } : null}
    />
  ) : null;
  const contestCard = featuredContest ? (() => {
    const contestText = localizedContestText(featuredContest, locale);
    return (
      <HomeContestCard
        contest={{
          title: contestText.title,
          imageUrl: featuredContest.imageUrl || DEFAULT_CONTEST_IMAGE_URL,
          imagePositionX: featuredContest.imagePositionX,
          imagePositionY: featuredContest.imagePositionY,
          deadline: contestDateLabel(featuredContest.endDateKey, locale, { weekday: "long" }),
          starts: contestDateLabel(featuredContest.startDateKey, locale, { weekday: "long" }),
          rewardPoints: featuredContest.rewardPoints,
          isOpen: contestIsOpen(featuredContest)
        }}
        labels={{
          heading: copy.weeklyContest,
          deadline: copy.contestDeadline,
          starts: copy.contestStarts,
          points: copy.contestPoints,
          action: copy.contestAction,
          upcoming: copy.contestUpcoming
        }}
      />
    );
  })() : null;
  const editorialPreferenceKey = `${user?.id ?? "guest"}:${featuredContest?.id ?? "none"}`;
  const editorialOptions = {
    preferenceKey: editorialPreferenceKey,
    prioritizeContest: featuredContest ? shouldPrioritizeHomeContest(featuredContest) : false,
    hideContestLabel: locale === "fr" ? "Masquer ce concours" : "Hide this contest",
    showContestLabel: locale === "fr" ? "Réafficher le concours" : "Show the contest again",
    sectionLabel: locale === "fr" ? "À la une" : "Featured"
  };
  const supportCard = (
    <Link href="/support" className="mw-card home-support-card">
      <Heart aria-hidden="true" size={22} strokeWidth={1.6} />
      {t.support.title}
    </Link>
  );

  const prioritiesCard = (
    <section className="home-priorities">
      <div className="home-priorities-tape" aria-hidden="true" />
      <div className="home-priorities-body">
        <div>
          <h2>{homePriority.title}</h2>
          <p>{homePriority.body}</p>
        </div>
        <Link href="/contributing" className="mw-primary-button">
          {copy.prioritiesAction}
        </Link>
      </div>
    </section>
  );

  if (!user) {
    const stats = await getHomePublicStats();
    const number = new Intl.NumberFormat(locale);
    return (
      <div className="home-shell home-dashboard home-dashboard-guest">
        <section className="home-hero-forest home-hero-guest">
          <Image
            src="/art/morning-in-a-pine-forest.jpg"
            alt="Ivan Shishkin, Morning in a Pine Forest"
            fill
            priority
            sizes="100vw"
            className="home-hero-image"
          />
          <div className="home-hero-overlay" />
          <div className="home-guest-hero-copy home-guest-dashboard-hero">
            <div>
              <h1>{t.home.hero.guestTitle}</h1>
              <Link href={"/about/tutorial" as Route} className="home-button home-button-light home-tour-button">
                {t.nav.tour}
              </Link>
            </div>
          </div>
          <a
            className="home-guest-hero-credit"
            href="https://commons.wikimedia.org/wiki/File:Shishkin,_Ivan_-_Morning_in_a_Pine_Forest.jpg"
            target="_blank"
            rel="noreferrer"
          >
            <cite>Morning in a Pine Forest</cite>, Ivan Shishkin · Wikimedia Commons
          </a>
        </section>

        <section className="home-public-stats" aria-label={guestCopy.statsLabel}>
          <Link href="/problems" className="home-public-stat">
            <strong>{number.format(stats.problems)}</strong>
            <span>{guestCopy.problems(stats.problems)}</span>
          </Link>
          <Link href="/concepts" className="home-public-stat">
            <strong>{number.format(stats.concepts)}</strong>
            <span>{guestCopy.concepts(stats.concepts)}</span>
          </Link>
          <div className="home-public-stat">
            <strong>{number.format(stats.resolutions)}</strong>
            <span>{guestCopy.resolutions(stats.resolutions)} <FieldHelp text={guestCopy.resolutionsHelp} /></span>
          </div>
        </section>

        <main className={`home-dashboard-grid${tourMode ? "" : " home-dashboard-grid-guest"}`}>
          <div className="home-dashboard-main">
            <HomeEditorialSwitcher
              key={editorialPreferenceKey}
              {...editorialOptions}
              problem={dailyProblemCard}
              contest={contestCard}
              problemLabel={copy.problemOfDay}
              contestLabel={copy.weeklyContest}
            />

            {quoteCard}

            {publicRecommendations.length > 0 && (
              <section data-tour-target="recommendations">
                <div className="mw-section-heading">
                  <h2>{guestCopy.recommendations}</h2>
                </div>
                <div className="home-recommendation-grid">
                  {publicRecommendations.map((problem) => {
                    const domain = parentProblemDomainForCode(
                      problem.domains[0]?.mscCode ?? problem.domain
                    )?.value ?? problem.domain;
                    return (
                      <Link key={problem.id} href={`/problems/${problem.slug}`}>
                        <Difficulty value={problem.difficulty} showBand />
                        <span>
                          <strong><AsyncMarkdownInline markdown={problem.title} /><ContentLanguageFallback language={problem.language} expectedLanguage={preferredLanguage} /></strong>
                          <small>
                            {translatedDomainLabel(domain, t.home.domainLabels)}
                          </small>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            )}

            {dailyTipCard}

            {prioritiesCard}
            {!tourMode && supportCard}
          </div>
          {tourMode && (
            <aside className="home-dashboard-rail">
              <section className="mw-card home-progress-card" data-tour-target="progress">
                <header>
                  <h2>{copy.progress}</h2>
                  <span>{copy.solved(9, 38)}</span>
                </header>
                {["ALGEBRA", "GEOMETRY", "NUMBER_THEORY"].map((domain, index) => (
                  <div key={domain}>
                    <p>
                      <strong>{translatedDomainLabel(domain, t.home.domainLabels)}</strong>
                      <span>{3 - index} / {10 + index * 2}</span>
                    </p>
                    <ProgressTicks done={3 - index} total={10 + index * 2} />
                  </div>
                ))}
              </section>
              <section className="mw-card home-friend-activity" data-tour-target="friends">
                <h2>{copy.friends}</h2>
                {["Jules", "Louise"].map((name, index) => (
                  <div key={name}>
                    <UserAvatar user={{ username: name.toLowerCase(), displayName: name }} size="sm" />
                    <div className="home-friend-activity-copy">
                      <p><strong>{name}</strong> {locale === "fr" ? "a résolu un problème" : "solved a problem"}</p>
                      <time>{index === 0 ? (locale === "fr" ? "il y a 8 min" : "8 min ago") : (locale === "fr" ? "il y a 1 h" : "1 hour ago")}</time>
                    </div>
                  </div>
                ))}
              </section>
              {supportCard}
            </aside>
          )}
        </main>
        {tourMode && (
          <div className="floating-friends-menu home-tour-chat-preview">
            <details className="friends-menu">
              <summary data-tour-target="chat" aria-label={copy.friends} title={copy.friends}>
                <span className="friend-online-dot" aria-hidden="true" />
                <span>{locale === "fr" ? "2 en ligne" : "2 online"}</span>
              </summary>
            </details>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="home-shell home-dashboard">
      <section className="home-hero-forest home-hero-member">
        <Image
          src="/art/morning-in-a-pine-forest.jpg"
          alt="Ivan Shishkin, Morning in a Pine Forest"
          fill
          priority
          sizes="100vw"
          className="home-hero-image"
        />
        <div className="home-hero-overlay home-hero-overlay-member" />
        <div className="home-member-hero-copy">
          <h1>{user ? t.home.hero.welcomeBack(displayNameForUser(user)) : t.home.hero.guestTitle}</h1>
          <div className="home-member-hero-actions">
            {resumeProblem && (
              <Link
                href={`/problems/${resumeProblem.slug}`}
                className="home-button home-button-light home-resume-button"
                title={resumeProblem.title}
              >
                <span className="home-resume-prefix">{t.home.hero.resume}</span>
                <AsyncMarkdownInline markdown={resumeProblem.title} className="home-resume-title" />
                <ContentLanguageFallback language={resumeProblem.language} expectedLanguage={preferredLanguage} />
              </Link>
            )}
            {user && (
              <Link
                href={"/problems?progress=inProgress" as Route}
                className="home-button home-in-progress-button"
              >
                <Target size={17} strokeWidth={2.5} aria-hidden="true" />
                {t.home.hero.inProgressList}
              </Link>
            )}
            <Link
              href={"/announcements" as Route}
              className="home-button home-button-light home-announcements-button"
            >
              {t.home.hero.announcements}
              {unreadAnnouncements > 0 && (
                <span className="home-announcement-badge">{unreadAnnouncements}</span>
              )}
            </Link>
          </div>
        </div>
      </section>

      <main className="home-dashboard-grid">
        <div className="home-dashboard-main">
          <HomeEditorialSwitcher
            key={editorialPreferenceKey}
            {...editorialOptions}
            problem={dailyProblemCard && (
              dailyProblemIsSolved && !dailyProblemIsOwn ? (
                <>
                  {dailyFlashback && (
                    <DailyProblemCard
                      problem={dailyFlashback.problem}
                      domainLabel={translatedDomainLabel(dailyFlashback.problem.domain, t.home.domainLabels)}
                      imageUrl={dailyFlashback.imageUrl}
                      imagePosition={dailyFlashback.imagePosition}
                      expectedLanguage={preferredLanguage}
                      labels={{
                        heading: copy.dailyFlashback,
                        by: copy.by,
                        action: copy.solveShort,
                        shortAction: copy.solveShort,
                        solved: copy.dailySolved
                      }}
                      solvers={dailyFlashback.solvers}
                    />
                  )}
                  <RevealSolvedDailyProblem label={copy.showSolvedProblemOfDay}>
                    {dailyProblemCard}
                  </RevealSolvedDailyProblem>
                </>
              ) : dailyProblemCard
            )}
            contest={contestCard}
            problemLabel={copy.problemOfDay}
            contestLabel={copy.weeklyContest}
          />

          {quoteCard}

          {recommendationView && recommendationView.items.length > 0 && <RecommendationBatchCards
            key={`${user.id}:${preferredLanguage}:${locale}`} initial={recommendationView} locale={locale} title={copy.recommended} more={copy.more}
          />}

          {dailyTipCard}

          <section>
            <div className="mw-section-heading">
              <h2>
                <span className="home-label-full">{copy.news}</span>
                <span className="home-label-short">{locale === "fr" ? "Nouveautés" : "Latest"}</span>
              </h2>
              <Link href="/problems">
                <span className="home-label-full">{copy.allProblems}</span>
                <span className="home-label-short">{locale === "fr" ? "Tous les problèmes" : "All problems"} →</span>
              </Link>
            </div>
            <div className="home-news-list">
              {recentProblems.map((problem) => (
                <Link key={problem.id} href={`/problems/${problem.slug}`}>
                  <Difficulty value={problem.difficulty} compact />
                  <span>
                    <strong><AsyncMarkdownInline markdown={problem.title} /><ContentLanguageFallback language={problem.language} expectedLanguage={preferredLanguage} /></strong>
                    <small>{translatedDomainLabel(problem.domain, t.home.domainLabels)} · {copy.by} {displayNameForUser(problem.author)}</small>
                  </span>
                  <time>{new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-Math.max(0, Math.round((Date.now() - problem.createdAt.getTime()) / 86_400_000)), "day")}</time>
                </Link>
              ))}
            </div>
          </section>

          {prioritiesCard}
        </div>

        <aside className="home-dashboard-rail">
          {user && (
            <section className="mw-card home-progress-card" data-tour-target="progress">
              <header>
                <h2>{copy.progress}</h2>
                <span>{copy.solved(totalSolved, totalProblems)}</span>
              </header>
              {progress.map((entry) => (
                <div key={entry.domain}>
                  <p><strong>{translatedDomainLabel(entry.domain, t.home.domainLabels)}</strong><span>{entry.done} / {entry.total}</span></p>
                  <ProgressTicks done={entry.done} total={entry.total} />
                </div>
              ))}
              <Link href="/problems?domainView=all#browse-by-domain" className="home-all-domains">
                {copy.allDomains(SELECTABLE_PROBLEM_DOMAINS.length)}
              </Link>
              <p className="home-authored-solves">{copy.authoredSolves(authoredSolves.length)}</p>
            </section>
          )}
          <section className="mw-card home-friend-activity" data-tour-target="friends">
            <h2>{copy.friends}</h2>
            {friendActivity.length ? friendActivity.map((entry) => (
              <div key={`${entry.user.id}-${entry.href}-${entry.date.toISOString()}`}>
                <UserAvatar user={entry.user} size="sm" />
                <div className="home-friend-activity-copy">
                  <p>
                    <Link
                      href={`/profile/${entry.user.profileSlug}` as Route}
                      className="home-friend-profile-link"
                    >
                      {displayNameForUser(entry.user)}
                    </Link>{" "}
                    {entry.verb}{" "}
                    <Link href={entry.href as Route}><AsyncMarkdownInline markdown={entry.title} /></Link>
                  </p>
                  <time dateTime={entry.date.toISOString()}>{relativeActivityTime(entry.date, locale)}</time>
                </div>
              </div>
            )) : <p className="muted">{copy.noActivity}</p>}
          </section>
          {EXPLORATIONS_ENABLED && explorations.length > 0 && (
            <section className="home-exploration-card">
              <h2>{copy.explorations}</h2>
              {explorations.map((exploration) => (
                <Link key={exploration.id} href={`/playlists/${exploration.slug}/start`}>
                  <strong>{exploration.title}<ContentLanguageFallback language={exploration.language} expectedLanguage={preferredLanguage} /></strong>
                  <small>{copy.steps(exploration._count.circuitNodes)} · {translatedDomainLabel(exploration.domain, t.home.domainLabels)}</small>
                </Link>
              ))}
            </section>
          )}
          {supportCard}
        </aside>
      </main>
    </div>
  );
}
