import { AsyncMarkdownInline } from "@/components/AsyncMarkdownInline";
import { ConceptStatus, FriendshipStatus } from "@prisma/client";
import { ExternalLink, Handshake, Trophy } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AddFriendDialog } from "@/components/AddFriendDialog";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { ContentLanguageFallback } from "@/components/ContentLanguageFallback";
import { ProblemChallengeDialog } from "@/components/ProblemChallengeDialog";
import { UserAvatar } from "@/components/UserAvatar";
import { achievementsForLocale } from "@/lib/achievement-copy";
import {
  acceptFriendRequestAction,
  cancelFriendRequestAction,
  declineFriendRequestAction,
  removeFriendAction
} from "@/lib/actions/social-actions";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { articleLink, articleUrl, canAccessArticles, publicArticle } from "@/lib/articles";
import { getInterfaceLocale, getTranslations } from "@/lib/i18n/server";
import { problemLinkClass } from "@/lib/problem-link";
import { PROBLEM_DOMAIN_HERO_ART } from "@/lib/problem-hero-art";
import {
  avatarAchievementFromStats,
  publicContestAchievementWhere,
  contestAchievementStatsByUser,
  contestDateLabel
} from "@/lib/problem-contests";
import { getPreferredContentLanguage } from "@/lib/server-language";
import { selectContentTranslationsByGroup } from "@/lib/translation-routing";
import { getUserReputation } from "@/lib/user-reputation";
import { formatCompactNumber } from "@/lib/compact-number";
import { displayNameForUser } from "@/lib/user-display";
import { normalizeUsernameLookup, profilePath, publicProfileLookupWhere } from "@/lib/usernames";

export const dynamic = "force-dynamic";
const SOCIAL_HERO_ART = PROBLEM_DOMAIN_HERO_ART["linear-algebra"];

function earliestDateByTranslationGroup(rows: Array<{ translationGroupId: string; createdAt: Date }>) {
  const dates = new Map<string, Date>();
  for (const row of rows) {
    const current = dates.get(row.translationGroupId);
    if (!current || row.createdAt < current) dates.set(row.translationGroupId, row.createdAt);
  }
  return dates;
}

export default async function ProfilePage({
  params,
  searchParams
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ view?: string; page?: string }>;
}) {
  const { username } = await params;
  const [t, interfaceLocale] = await Promise.all([getTranslations(), getInterfaceLocale()]);
  const { view: requestedView, page: requestedPage } = await searchParams;
  const view =
    requestedView === "solved" || requestedView === "favorites" || requestedView === "achievements" ||
    requestedView === "problems" || requestedView === "concepts" || requestedView === "solutions"
      ? requestedView
      : "overview";
  const currentUser = await getCurrentUser();
  const preferredLanguage = await getPreferredContentLanguage();
  const user = await prisma.user.findFirst({
    where: publicProfileLookupWhere(username),
    include: {
      _count: {
        select: {
          problems: true,
          conceptsCreated: true,
          posts: true,
          favorites: true
        }
      }
    }
  });

  if (!user) notFound();
  const pageNumber = Number(requestedPage);
  const desiredPage = Number.isSafeInteger(pageNumber) && pageNumber > 1 ? pageNumber : 1;
  if (normalizeUsernameLookup(username) !== normalizeUsernameLookup(user.profileSlug)) {
    const pageParam = desiredPage > 1 ? `&page=${desiredPage}` : "";
    redirect(profilePath(user, view === "overview" ? "" : `?view=${view}${pageParam}`));
  }

  // Page after grouping translations. Only load the fields used for the links,
  // never hundreds of full problem statements or revision snapshots.
  const publishedByUser = { ...publicArticle, OR: [{ authorId: user.id }, { contributors: { some: { id: user.id } } }] };
  const linkFields = {
    id: true, slug: true, title: true, language: true, translationGroupId: true,
    translatedFromProblemId: true, createdAt: true
  } as const;
  const [
    problemRows,
    articles,
    articleCount,
    revisions,
    solvedRows,
    favoriteRows,
    achievementUnlocks,
    currentUserSolved,
    reputation,
    friendship,
    conceptRows,
    solutionRows,
    contestSubmissions
  ] = await Promise.all([
    prisma.problem.findMany({
      where: { authorId: user.id, status: "PUBLISHED" },
      select: linkFields,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    }),
    canAccessArticles(currentUser) ? prisma.explorationArticle.findMany({
      where: publishedByUser, select: articleLink, orderBy: { publishedAt: "desc" }, take: 10
    }) : [],
    canAccessArticles(currentUser) ? prisma.explorationArticle.count({ where: publishedByUser }) : 0,
    prisma.pageRevision.findMany({
      where: { editedById: user.id, pageType: { in: ["CONCEPT", "PROBLEM"] } },
      select: { id: true, pageType: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 10
    }),
    prisma.problemAttempt.findMany({
      where: { userId: user.id, status: "SOLVED" },
      select: { id: true, problemId: true, problem: { select: linkFields } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }]
    }),
    prisma.problemFavorite.findMany({
      where: { userId: user.id, problem: { authorId: { not: user.id } } },
      select: { problemId: true, problem: { select: linkFields } },
      orderBy: [{ createdAt: "desc" }, { problemId: "desc" }]
    }),
    prisma.achievementUnlock.findMany({
      where: { userId: user.id },
      orderBy: { unlockedAt: "desc" }
    }),
    currentUser
      ? prisma.problemAttempt.findMany({
          where: { userId: currentUser.id, status: "SOLVED" },
          select: { problemId: true }
        })
      : [],
    getUserReputation(user.id),
    currentUser && currentUser.id !== user.id
      ? prisma.friendship.findFirst({
          where: {
            OR: [
              { requesterId: currentUser.id, addresseeId: user.id },
              { requesterId: user.id, addresseeId: currentUser.id }
            ]
          }
        })
      : null,
    prisma.concept.findMany({
      where: {
        status: { not: ConceptStatus.MISSING },
        OR: [
          { createdById: user.id },
          { mergeContributors: { some: { userId: user.id } } }
        ]
      },
      select: {
        id: true,
        slug: true,
        title: true,
        language: true,
        translationGroupId: true,
        translatedFromConceptId: true,
        createdAt: true,
        createdById: true,
        mergeContributors: {
          where: { userId: user.id },
          select: { creditedAt: true }
        }
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    }),
    prisma.problemProof.findMany({
      where: { authorId: user.id, problem: { status: "PUBLISHED" } },
      select: {
        id: true,
        translationGroupId: true,
        translatedFromProofId: true,
        createdAt: true,
        problem: {
          select: {
            slug: true,
            title: true,
            language: true,
            translatedFromProblemId: true
          }
        }
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }]
    }),
    prisma.problemContestSubmission.findMany({
      where: { userId: user.id, ...publicContestAchievementWhere() },
      include: { contest: { select: { startDateKey: true, titleFr: true, titleEn: true } } },
      orderBy: { contest: { startDateKey: "desc" } }
    })
  ]);

  const problemDates = earliestDateByTranslationGroup(problemRows);
  const conceptDates = earliestDateByTranslationGroup(conceptRows.map((concept) => ({
    translationGroupId: concept.translationGroupId,
    createdAt: concept.createdById === user.id
      ? concept.createdAt
      : concept.mergeContributors[0]?.creditedAt ?? concept.createdAt
  })));
  const solutionDates = earliestDateByTranslationGroup(solutionRows);
  const problems = selectContentTranslationsByGroup(
    problemRows.map((problem) => ({
      ...problem,
      isSource: problem.translatedFromProblemId === null
    })),
    preferredLanguage
  ).map((problem) => ({
    ...problem,
    contributionDate: problemDates.get(problem.translationGroupId) ?? problem.createdAt
  })).sort((left, right) => right.contributionDate.getTime() - left.contributionDate.getTime());
  const allSolved = selectContentTranslationsByGroup(
    solvedRows.map((attempt) => ({
      ...attempt,
      translationGroupId: attempt.problem.translationGroupId,
      language: attempt.problem.language,
      isSource: attempt.problem.translatedFromProblemId === null
    })),
    preferredLanguage
  );
  const allFavorites = selectContentTranslationsByGroup(
    favoriteRows.map((favorite) => ({
      ...favorite,
      translationGroupId: favorite.problem.translationGroupId,
      language: favorite.problem.language,
      isSource: favorite.problem.translatedFromProblemId === null
    })),
    preferredLanguage
  );
  const concepts = selectContentTranslationsByGroup(
    conceptRows.map((concept) => ({
      ...concept,
      isSource: concept.translatedFromConceptId === null
    })),
    preferredLanguage
  ).map((concept) => ({
    ...concept,
    contributionDate: conceptDates.get(concept.translationGroupId) ?? concept.createdAt
  })).sort((left, right) => right.contributionDate.getTime() - left.contributionDate.getTime());
  const solutions = selectContentTranslationsByGroup(
    solutionRows.map((solution) => ({
      ...solution,
      language: solution.problem.language,
      isSource: solution.translatedFromProofId === null
    })),
    preferredLanguage
  ).map((solution) => ({
    ...solution,
    contributionDate: solutionDates.get(solution.translationGroupId) ?? solution.createdAt
  })).sort((left, right) => right.contributionDate.getTime() - left.contributionDate.getTime());
  const authoredProblemCount = problems.length;
  const solvedCount = allSolved.length;
  const externalFavoriteCount = allFavorites.length;
  const collections = { problems, solutions, concepts, solved: allSolved, favorites: allFavorites };
  const pageSize = 24;
  const total = view === "overview" || view === "achievements" ? 0 : collections[view].length;
  const pageCount = Math.ceil(total / pageSize);
  const page = Math.max(1, Math.min(desiredPage, pageCount));
  const offset = (page - 1) * pageSize;
  const visible = <T,>(rows: T[]) => view === "overview" ? rows.slice(0, 3) : rows.slice(offset, offset + pageSize);
  const solved = visible(allSolved);
  const favorites = visible(allFavorites);
  const authored = [
    ["problems", t.profile.problems],
    ["solutions", "Solutions"],
    ["concepts", t.nav.concepts]
  ] as const;
  const collectionTitle = (key: typeof authored[number][0], label: string) => (
    <h2 className="profile-collection-title">
      {label}
      {view === "overview" && collections[key].length > 3 && (
        <Link prefetch={false} href={profilePath(user, `?view=${key}`)}>
          {interfaceLocale === "fr" ? "Tout voir" : "View all"} →
        </Link>
      )}
    </h2>
  );
  const isSelf = currentUser?.id === user.id;
  const currentUserSolvedIds = new Set(currentUserSolved.map((attempt) => attempt.problemId));
  const achievementUnlockMap = new Map(achievementUnlocks.map((unlock) => [unlock.key, unlock]));
  const achievements = achievementsForLocale(interfaceLocale);
  const contestStats = contestAchievementStatsByUser(contestSubmissions).get(user.id) ?? {
    wins: 0
  };
  const heroAchievement = avatarAchievementFromStats(contestStats, t.contestAchievements);
  const contributionDateLabel = (date: Date) => date.toLocaleDateString(interfaceLocale, {
    day: "numeric",
    month: "long",
    year: "numeric"
  });
  const friendshipActions = friendship?.status === FriendshipStatus.ACCEPTED ? (
    <>
      <Link href={`/chat/${user.username}` as never} className="button">
        {t.profile.message}
      </Link>
      <form action={removeFriendAction.bind(null, friendship.id)}>
        <button type="submit" className="secondary">
          {t.profile.removeFriend}
        </button>
      </form>
    </>
  ) : friendship?.status === FriendshipStatus.PENDING && friendship.addresseeId === currentUser?.id ? (
    <>
      <form action={acceptFriendRequestAction.bind(null, friendship.id)}>
        <button type="submit">{t.profile.acceptFriendRequest}</button>
      </form>
      <form action={declineFriendRequestAction.bind(null, friendship.id)}>
        <button type="submit" className="secondary">
          {t.social.decline}
        </button>
      </form>
    </>
  ) : friendship?.status === FriendshipStatus.PENDING ? (
    <form action={cancelFriendRequestAction.bind(null, friendship.id)}>
      <button type="submit" className="secondary">
        {t.profile.friendRequestSent}
      </button>
    </form>
  ) : currentUser ? (
    <>
      <AddFriendDialog username={user.username} displayName={displayNameForUser(user)} labels={t.social.addFriendDialog} />
      {/* Not friends yet: the chat page sends the message together with a friend request. */}
      <Link href={`/chat/${user.username}` as never} className="button secondary">
        {t.profile.message}
      </Link>
    </>
  ) : null;
  const profileActions = isSelf ? (
    <Link href={profilePath(user, "/edit")} className="button secondary">
      {t.profile.editProfile}
    </Link>
  ) : currentUser ? (
    <div className="flex flex-wrap gap-2">
      <ProblemChallengeDialog
        labels={t.social.challenge}
        recipientAvatarBackground={user.avatarBackground}
        recipientAvatarUrl={user.avatarUrl}
        recipientName={displayNameForUser(user)}
        recipientProfileSlug={user.profileSlug}
      />
      {friendshipActions}
    </div>
  ) : null;

  return (
    <ForestPageLayout
      className="member-profile"
      title={
        <span className="profile-hero-title">
          <UserAvatar user={user} size="xl" className="profile-hero-avatar" achievement={heroAchievement} />
          <span>{displayNameForUser(user)}</span>
        </span>
      }
      heroImage={SOCIAL_HERO_ART.src}
      heroAlt={SOCIAL_HERO_ART.alt}
      description={
        <>
          {t.users.roles[user.role]} · {t.profile.reputation}{" "}
          <span title={reputation >= 1_000 ? String(reputation) : undefined}>{formatCompactNumber(reputation)}</span>
        </>
      }
      actions={profileActions}
    >
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <article className="profile-main">
        <nav className="profile-stats" aria-label={t.profile.contributions}>
          {authored.map(([key, label]) => (
            <Link key={key} href={profilePath(user, `?view=${key}`)} prefetch={false}
              aria-current={view === key ? "page" : undefined}>
              <strong>{collections[key].length}</strong>{label}
            </Link>
          ))}
        </nav>
        <nav className="profile-tabs mb-6 flex flex-wrap gap-2 text-sm">
          <Link prefetch={false} aria-current={view === "overview" ? "page" : undefined} href={profilePath(user)} className="rounded border border-line px-3 py-2">
            {t.profile.overview}
          </Link>
          <Link prefetch={false} aria-current={view === "solved" ? "page" : undefined} href={profilePath(user, "?view=solved")} className="rounded border border-line px-3 py-2">
            {t.profile.solved} {"\u00b7"} {solvedCount}
          </Link>
          <Link prefetch={false} aria-current={view === "favorites" ? "page" : undefined} href={profilePath(user, "?view=favorites")} className="rounded border border-line px-3 py-2">
            {interfaceLocale === "fr" ? "Favoris" : "Favorites"} · {externalFavoriteCount}
          </Link>
          <Link prefetch={false} aria-current={view === "achievements" ? "page" : undefined} href={profilePath(user, "?view=achievements")} className="rounded border border-line px-3 py-2">
            {t.profile.achievements} · {achievementUnlocks.length}
          </Link>
        </nav>

        {view === "overview" && (
            <section className="panel mb-6 p-5">
              <h2 className="mb-3 font-semibold">{t.profile.bio}</h2>
              {user.mathLevel && <p className="muted mb-2 text-sm">{t.auth.mathLevels[user.mathLevel]}</p>}
              <p className="whitespace-pre-wrap">{user.bio || t.profile.noBio}</p>
            </section>
        )}

        {(view === "overview" || view === "problems") && (
            <section className="mb-6">
              {collectionTitle("problems", t.profile.problems)}
              <div className="grid gap-3">
                {visible(problems).map((problem) => (
                  <Link
                    key={problem.id}
                    href={`/problems/${problem.slug}`}
                    className={problemLinkClass("panel block p-4", currentUserSolvedIds.has(problem.id))}
                  >
                    <AsyncMarkdownInline markdown={problem.title} />
                    <ContentLanguageFallback language={problem.language} expectedLanguage={preferredLanguage} />
                    <time dateTime={problem.contributionDate.toISOString()} className="muted mt-1 block text-sm">
                      {t.profile.problemPostedOn(contributionDateLabel(problem.contributionDate))}
                    </time>
                  </Link>
                ))}
                {problems.length === 0 && <p className="muted panel p-5">{t.profile.noPublicProblems}</p>}
              </div>
            </section>
        )}

        {(view === "overview" || view === "solutions") && (
            <section className="mb-6">
              {collectionTitle("solutions", t.profile.solutionsWritten)}
              <div className="grid gap-3">
                {visible(solutions).map((solution) => (
                  <Link
                    key={solution.id}
                    href={`/problems/${solution.problem.slug}#solution-${solution.id}`}
                    className="panel block p-4"
                  >
                    <AsyncMarkdownInline markdown={solution.problem.title} />
                    <ContentLanguageFallback language={solution.language} expectedLanguage={preferredLanguage} />
                    <time dateTime={solution.contributionDate.toISOString()} className="muted mt-1 block text-sm">
                      {t.profile.solutionWrittenOn(contributionDateLabel(solution.contributionDate))}
                    </time>
                  </Link>
                ))}
                {solutions.length === 0 && <p className="muted panel p-5">{t.profile.noSolutionsWritten}</p>}
              </div>
            </section>
        )}

        {(view === "overview" || view === "concepts") && (
            <section className="mb-6">
              {collectionTitle("concepts", t.profile.conceptsWritten)}
              <div className="grid gap-3">
                {visible(concepts).map((concept) => (
                  <Link key={concept.id} href={`/concepts/${concept.slug}`} className="panel block p-4">
                    <AsyncMarkdownInline markdown={concept.title} />
                    <ContentLanguageFallback language={concept.language} expectedLanguage={preferredLanguage} />
                    <time dateTime={concept.contributionDate.toISOString()} className="muted mt-1 block text-sm">
                      {t.profile.conceptCreatedOn(contributionDateLabel(concept.contributionDate))}
                    </time>
                  </Link>
                ))}
                {concepts.length === 0 && <p className="muted panel p-5">{t.profile.noConceptsWritten}</p>}
              </div>
            </section>
        )}

        {view === "overview" && articles.length > 0 && <section>
              <h2 className="mb-3 font-semibold">{t.profile.playlists}</h2>
              <div className="grid gap-3">
                {articles.map((article) => (
                  <Link key={article.id} href={articleUrl(article) as never} className="panel block p-4">
                    <AsyncMarkdownInline markdown={article.title} /><ContentLanguageFallback language={article.language} expectedLanguage={preferredLanguage} />
                  </Link>
                ))}
              </div>
            </section>}

        {view === "solved" && (
          <section>
            <h2 className="mb-3 font-semibold">{t.profile.solvedProblems}</h2>
            <div className="grid gap-3">
              {solved.map((attempt) => (
                <Link
                  key={attempt.id}
                  href={`/problems/${attempt.problem.slug}`}
                  className={problemLinkClass("panel block p-4", currentUserSolvedIds.has(attempt.problemId))}
                >
                  <AsyncMarkdownInline markdown={attempt.problem.title} />
                  <ContentLanguageFallback language={attempt.language} expectedLanguage={preferredLanguage} />
                </Link>
              ))}
              {solved.length === 0 && <p className="muted panel p-5">{t.profile.noSolvedProblems}</p>}
            </div>
          </section>
        )}

        {view === "favorites" && (
          <section>
            <h2 className="mb-3 font-semibold">{t.profile.favoriteProblems}</h2>
          <div className="grid gap-3">
              {favorites.map((favorite) => (
                <Link
                  key={favorite.problemId}
                  href={`/problems/${favorite.problem.slug}`}
                  className={problemLinkClass("panel block p-4", currentUserSolvedIds.has(favorite.problemId))}
                >
                  <AsyncMarkdownInline markdown={favorite.problem.title} />
                  <ContentLanguageFallback language={favorite.language} expectedLanguage={preferredLanguage} />
              </Link>
            ))}
              {favorites.length === 0 && <p className="muted panel p-5">{t.profile.noFavoriteProblems}</p>}
          </div>
        </section>
        )}

        {view === "achievements" && (
          <section>
            <h2 className="mb-3 font-semibold">{t.profile.achievements}</h2>
            <div className="achievement-grid">
              {achievements.map((achievement) => {
                const unlock = achievementUnlockMap.get(achievement.key);

                return (
                  <article
                    key={achievement.key}
                    className={`achievement-card${unlock ? "" : " achievement-card-locked"}`}
                  >
                    <div>
                      <strong>{achievement.title}</strong>
                      <p>{achievement.description}</p>
                    </div>
                    <span>{unlock ? unlock.unlockedAt.toLocaleDateString(interfaceLocale) : t.profile.locked}</span>
                  </article>
                );
              })}
            </div>
          </section>
        )}
        {pageCount > 1 && (
          <nav className="pagination" aria-label={t.concepts.paginationLabel}>
            {page > 1 && <Link prefetch={false} href={profilePath(user, `?view=${view}&page=${page - 1}`)} aria-label={t.concepts.previousPage}>←</Link>}
            <span>{t.concepts.pageStatus(page, pageCount)}</span>
            {page < pageCount && <Link prefetch={false} href={profilePath(user, `?view=${view}&page=${page + 1}`)} aria-label={t.concepts.nextPage}>→</Link>}
          </nav>
        )}
      </article>

      <aside className="grid content-start gap-5">
        {(user.affiliation || user.websiteUrl || user.mathematicalDomains.length > 0 || user.openToCollaboration) && (
          <section className="panel mathematician-profile-details p-5">
            <h2 className="mb-3 font-semibold">{t.profile.mathematicalProfile}</h2>
            {user.affiliation && <p><strong>{t.profile.affiliation}</strong><span>{user.affiliation}</span></p>}
            {user.websiteUrl && (
              <p>
                <strong>{t.profile.website}</strong>
                <a href={user.websiteUrl} target="_blank" rel="noreferrer">{t.profile.visitWebsite} <ExternalLink size={14} /></a>
              </p>
            )}
            {user.mathematicalDomains.length > 0 && (
              <div className="mathematician-domains">
                {user.mathematicalDomains.map((domain) => <span className="tag" key={domain}>{t.home.domainLabels[domain]}</span>)}
              </div>
            )}
            {user.openToCollaboration && <div className="mathematician-profile-collaboration"><Handshake size={16} /> {t.profile.openToCollaboration}</div>}
          </section>
        )}
        <section className="panel p-5">
          <h2 className="mb-3 font-semibold">{t.profile.contributions}</h2>
          <div className="grid gap-2 text-sm">
            <div className="flex justify-between gap-3">
              <span>{t.profile.problems}</span>
              <span>{authoredProblemCount}</span>
            </div>
            {articleCount > 0 && <div className="flex justify-between gap-3">
              <span>{t.profile.playlists}</span>
              <span>{articleCount}</span>
            </div>}
            <div className="flex justify-between gap-3">
              <span>{t.profile.conceptsWritten}</span>
              <span>{concepts.length}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>{t.profile.solutionsWritten}</span>
              <span>{solutions.length}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>{t.profile.discussionPosts}</span>
              <span>{user._count.posts}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>{t.profile.solved}</span>
              <span>{solvedCount}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span>{t.profile.favorites}</span>
              <span>{externalFavoriteCount}</span>
            </div>
          </div>
        </section>

        {contestSubmissions.length > 0 && (
          <section className="panel p-5" id="palmares">
            <h2 className="mb-3 font-semibold">{t.contestAchievements.recordTitle}</h2>
            <div className="grid gap-2 text-sm">
              {contestStats.wins > 0 && (
                <div className="flex justify-between gap-3">
                  <span>{t.contestAchievements.winnerBadgeLabel}</span>
                  <span>{contestStats.wins}</span>
                </div>
              )}
            </div>
            <div className="profile-contest-record-list">
              {contestSubmissions.map((submission) => {
                const contestTitle = interfaceLocale === "fr" ? submission.contest.titleFr : submission.contest.titleEn;
                return (
                  <Link key={submission.id} href={`/contest?week=${submission.contest.startDateKey}` as Route}
                    title={t.contestAchievements.winnerBadgeLabel}>
                    <Trophy size={14} aria-hidden="true" />
                    <span>{contestDateLabel(submission.contest.startDateKey, interfaceLocale)}</span>
                    <strong>{contestTitle}</strong>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        <section className="panel p-5">
          <h2 className="mb-3 font-semibold">{t.profile.recentEdits}</h2>
          <div className="grid gap-3 text-sm">
            {revisions.map((revision) => (
              <div key={revision.id}>
                <div className="font-medium">{revision.pageType.toLowerCase()} revision {revision.id}</div>
                <div className="muted">{revision.createdAt.toLocaleString(interfaceLocale)}</div>
              </div>
            ))}
            {revisions.length === 0 && <p className="muted">{t.profile.noEdits}</p>}
          </div>
        </section>
      </aside>
    </div>
    </ForestPageLayout>
  );
}
