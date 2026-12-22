import { FriendshipStatus, NotificationType } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChatMessageForm } from "@/components/ChatMessageForm";
import { ChatReplyProvider } from "@/components/ChatReplyContext";
import { DeleteConversationButton } from "@/components/DeleteConversationButton";
import { ForestPageLayout } from "@/components/ForestPageLayout";
import { LiveChatThread, type LiveChatMessage } from "@/components/LiveChatThread";
import { MarkdownBlock } from "@/components/MarkdownBlock";
import { MessageRequestForm } from "@/components/MessageRequestForm";
import { ProblemChallengeDialog } from "@/components/ProblemChallengeDialog";
import { UserAvatar } from "@/components/UserAvatar";
import {
  acceptFriendRequestAction,
  cancelFriendRequestAction,
  declineFriendRequestAction
} from "@/lib/actions/social-actions";
import { requireVerifiedUser } from "@/lib/auth";
import { chatImageUrl } from "@/lib/chat-image-config";
import { chatImagesEnabled } from "@/lib/chat-images";
import { formatUserShortDateTime } from "@/lib/date-format";
import { prisma } from "@/lib/db";
import { directChatPair, directChatReplyPreview } from "@/lib/direct-chat";
import { summarizeChatReactions } from "@/lib/chat-reactions";
import { dictionaryForLocale, getInterfaceLocale } from "@/lib/i18n/server";
import { renderMarkdown } from "@/lib/markdown";
import { markNotificationsReadForHref } from "@/lib/notification-lifecycle";
import { PROBLEM_DOMAIN_HERO_ART } from "@/lib/problem-hero-art";
import { getRequestTimeZone } from "@/lib/server-time-zone";
import { displayNameForUser } from "@/lib/user-display";
import { usernameLookupFilter } from "@/lib/usernames";

export const dynamic = "force-dynamic";
const SOCIAL_HERO_ART = PROBLEM_DOMAIN_HERO_ART["linear-algebra"];

export default async function ChatPage({ params }: { params: Promise<{ username: string }> }) {
  const user = await requireVerifiedUser();
  const [locale, timeZone] = await Promise.all([getInterfaceLocale(), getRequestTimeZone()]);
  const t = dictionaryForLocale(locale);
  const { username } = await params;
  const otherUser = await prisma.user.findFirst({
    where: { username: usernameLookupFilter(username) },
    select: {
      id: true,
      username: true,
      profileSlug: true,
      displayName: true,
      avatarUrl: true,
      avatarBackground: true,
      deletedAt: true
    }
  });

  if (!otherUser || otherUser.deletedAt || otherUser.id === user.id) notFound();
  await markNotificationsReadForHref(user.id, `/chat/${otherUser.username}`, [
    NotificationType.CHAT_MESSAGE,
    NotificationType.FRIEND_REQUEST
  ]);

  const friendship = await prisma.friendship.findFirst({
    where: {
      OR: [
        { requesterId: user.id, addresseeId: otherUser.id },
        { requesterId: otherUser.id, addresseeId: user.id }
      ]
    },
    include: {
      requester: {
        select: { id: true, username: true, profileSlug: true, displayName: true, avatarUrl: true, avatarBackground: true }
      },
      addressee: {
        select: { id: true, username: true, profileSlug: true, displayName: true, avatarUrl: true, avatarBackground: true }
      }
    }
  });

  if (friendship?.status === FriendshipStatus.PENDING && friendship.addresseeId === user.id) {
    const introHtml = friendship.introMessage ? await renderMarkdown(friendship.introMessage) : null;
    return (
      <ForestPageLayout
        title={displayNameForUser(otherUser)}
        eyebrow={t.social.privateChat}
        heroImage={SOCIAL_HERO_ART.src}
        heroAlt={SOCIAL_HERO_ART.alt}
        description={t.social.privateChatDescription}
        workspaceClassName="forest-page-workspace-narrow"
        actions={
          <Link href={"/friends" as never} className="button secondary">
            {t.social.friends}
          </Link>
        }
      >
        <div className="chat-page">
          <section className="chat-thread panel p-5">
            <article className="chat-message">
              <UserAvatar user={friendship.requester} size="sm" />
              <div>
                <p className="meta">
                  <Link href={`/profile/${friendship.requester.profileSlug}`}>{displayNameForUser(friendship.requester)}</Link>
                  {" · "}
                  <time dateTime={friendship.createdAt.toISOString()}>
                    {formatUserShortDateTime(friendship.createdAt, timeZone)}
                  </time>
                </p>
                {introHtml ? (
                  <MarkdownBlock html={introHtml} />
                ) : (
                  <p className="muted">{t.social.friendRequestNoMessage}</p>
                )}
              </div>
            </article>
          </section>
          <div className="quality-banner friend-request-banner">
            <span>{t.social.friendRequestBanner(displayNameForUser(friendship.requester))}</span>
            <div className="flex flex-wrap gap-2">
              <form action={acceptFriendRequestAction.bind(null, friendship.id)}>
                <button type="submit">{t.social.accept}</button>
              </form>
              <form action={declineFriendRequestAction.bind(null, friendship.id)}>
                <button type="submit" className="secondary">
                  {t.social.decline}
                </button>
              </form>
            </div>
          </div>
        </div>
      </ForestPageLayout>
    );
  }

  if (friendship?.status !== FriendshipStatus.ACCEPTED) {
    // A request already sent by the current user: show the message waiting for an answer.
    const sentRequest = friendship?.status === FriendshipStatus.PENDING && friendship.requesterId === user.id ? friendship : null;
    const sentIntroHtml = sentRequest?.introMessage ? await renderMarkdown(sentRequest.introMessage) : null;
    const otherName = displayNameForUser(otherUser);
    return (
      <ForestPageLayout
        title={displayNameForUser(otherUser)}
        eyebrow={t.social.privateChat}
        heroImage={SOCIAL_HERO_ART.src}
        heroAlt={SOCIAL_HERO_ART.alt}
        description={t.social.privateChatDescription}
        workspaceClassName="forest-page-workspace-narrow"
        actions={
          <Link href={"/friends" as never} className="button secondary">
            {t.social.friends}
          </Link>
        }
      >
        {sentRequest ? (
          <div className="chat-page">
            {sentIntroHtml && (
              <section className="chat-thread panel p-5">
                <article className="chat-message">
                  <UserAvatar user={sentRequest.requester} size="sm" />
                  <div>
                    <p className="meta">
                      {displayNameForUser(sentRequest.requester)}
                      {" · "}
                      <time dateTime={sentRequest.createdAt.toISOString()}>
                        {formatUserShortDateTime(sentRequest.createdAt, timeZone)}
                      </time>
                    </p>
                    <MarkdownBlock html={sentIntroHtml} />
                  </div>
                </article>
              </section>
            )}
            <div className="quality-banner friend-request-banner">
              <span>{t.social.messageRequestPending(otherName)}</span>
              <form action={cancelFriendRequestAction.bind(null, sentRequest.id)}>
                <button type="submit" className="secondary">{t.social.messageRequestCancel}</button>
              </form>
            </div>
          </div>
        ) : (
          <MessageRequestForm
            username={otherUser.username}
            labels={{
              title: t.social.messageRequestTitle(otherName),
              description: t.social.messageRequestDescription(otherName),
              send: t.social.messageRequestSend,
              sending: t.social.sending,
              required: t.social.messageRequestRequired
            }}
          />
        )}
      </ForestPageLayout>
    );
  }

  const pair = directChatPair(user.id, otherUser.id);
  const chatCleared = await prisma.directChat.findUnique({
    where: { userAId_userBId: pair },
    select: { userACleared: true, userBCleared: true }
  });
  const clearedAt = pair.userAId === user.id ? chatCleared?.userACleared : chatCleared?.userBCleared;

  const chat = await prisma.directChat.findUnique({
    where: { userAId_userBId: pair },
    include: {
      messages: {
        where: { deletedAt: null, ...(clearedAt ? { createdAt: { gt: clearedAt } } : {}) },
        include: {
          author: {
            select: {
              id: true,
              username: true,
              profileSlug: true,
              displayName: true,
              avatarUrl: true,
              avatarBackground: true
            }
          },
          reactions: {
            select: {
              reaction: true,
              userId: true
            }
          },
          replyTo: {
            select: {
              id: true,
              authorId: true,
              bodyMarkdown: true,
              imageKey: true,
              author: {
                select: {
                  username: true,
                  displayName: true
                }
              }
            }
          }
        },
        orderBy: { createdAt: "desc" },
        take: 101
      }
    }
  });
  const hasOlderMessages = (chat?.messages.length ?? 0) > 100;
  const recentMessages = chat?.messages.slice(0, 100).reverse() ?? [];
  const messages: LiveChatMessage[] =
    recentMessages.map((message) => ({
      id: message.id,
      authorId: message.authorId,
      authorUsername: message.author.username,
      authorProfileSlug: message.author.profileSlug,
      authorName: displayNameForUser(message.author),
      authorAvatarBackground: message.author.avatarBackground,
      authorAvatarUrl: message.author.avatarUrl,
      bodyMarkdown: message.bodyMarkdown,
      bodyHtml: message.bodyHtml,
      createdAt: message.createdAt.toISOString(),
      editedAt: message.editedAt?.toISOString() ?? null,
      imageUrl: chatImageUrl(otherUser.username, message.id, Boolean(message.imageKey)),
      imageWidth: message.imageWidth,
      imageHeight: message.imageHeight,
      replyTo: directChatReplyPreview(message.replyTo),
      reactions: summarizeChatReactions(message.reactions, user.id)
    })) ?? [];
  const ownMessageResetSignal = messages.filter((message) => message.authorId === user.id).at(-1)?.id ?? 0;

  return (
    <ForestPageLayout
      title={displayNameForUser(otherUser)}
      eyebrow={t.social.privateChat}
      heroImage={SOCIAL_HERO_ART.src}
      heroAlt={SOCIAL_HERO_ART.alt}
      description={t.social.privateChatDescription}
      meta={<UserAvatar user={otherUser} size="xl" />}
      workspaceClassName="forest-page-workspace-narrow"
      actions={
        <>
          <Link href={"/friends" as never} className="button secondary">
            {t.social.friends}
          </Link>
          <Link href={`/profile/${otherUser.profileSlug}`} className="button secondary">
            {t.social.profile}
          </Link>
          <ProblemChallengeDialog
            labels={t.social.challenge}
            recipientAvatarBackground={otherUser.avatarBackground}
            recipientAvatarUrl={otherUser.avatarUrl}
            recipientName={displayNameForUser(otherUser)}
            recipientProfileSlug={otherUser.profileSlug}
          />
          <DeleteConversationButton
            otherUsername={otherUser.username}
            labels={{
              delete: t.social.deleteConversation,
              deleting: t.social.deletingConversation,
              confirm: t.social.confirmDeleteConversation
            }}
          />
        </>
      }
    >
      <ChatReplyProvider>
        <div className="chat-page">
          <LiveChatThread
            key={otherUser.username}
            currentUserId={user.id}
            initialHasOlderMessages={hasOlderMessages}
            otherUsername={otherUser.username}
            initialMessages={messages}
            locale={locale}
            timeZone={timeZone}
            labels={{
              live: t.social.live,
              livePaused: t.social.livePaused,
              scrollToLatestMessages: t.social.scrollToLatestMessages,
              newMessagesBelow: t.social.newMessagesBelowLabel,
              noMessagesYet: t.social.noMessagesYet,
              cancel: t.social.cancel,
              confirmDeleteMessage: t.social.confirmDeleteMessage,
              deleteMessage: t.social.deleteMessage,
              deleteMessageError: t.social.deleteMessageError,
              deletingMessage: t.social.deletingMessage,
              editMessage: t.social.editMessage,
              editMessageError: t.social.editMessageError,
              reply: t.social.reply,
              edited: t.social.edited,
              saveChanges: t.social.saveChanges,
              chatImage: t.social.chatImage,
              reactions: {
                addReaction: t.social.addReaction,
                saveError: t.social.reactionSaveError,
                reactionNames: t.social.reactionNames
              }
            }}
          />

          <ChatMessageForm
            editorDraftKey={`chat:${otherUser.id}:message`}
            editorResetSignal={ownMessageResetSignal}
            imagesEnabled={chatImagesEnabled()}
            labels={{
              attachImage: t.social.attachImage,
              imageRequirements: t.social.imageRequirements,
              removeImage: t.social.removeImage,
              message: t.social.message,
              cancelReply: t.social.cancelReply,
              chatImage: t.social.chatImage,
              replyingTo: t.social.replyingTo,
              send: t.social.send,
              sending: t.social.sending
            }}
            otherUsername={otherUser.username}
          />
        </div>
      </ChatReplyProvider>
    </ForestPageLayout>
  );
}
