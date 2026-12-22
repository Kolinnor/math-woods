"use client";

import Link from "next/link";
import { ArrowLeft, ExternalLink, Search, Send, SlidersHorizontal, X } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AddFriendDialog } from "@/components/AddFriendDialog";
import { setOnlineVisibilityAction } from "@/lib/actions/social-actions";
import { AutoClosingDetails } from "@/components/AutoClosingDetails";
import { ChatImageAttachmentInput } from "@/components/ChatImageAttachmentInput";
import { ChatMessageEditor, type EditedChatMessage } from "@/components/ChatMessageEditor";
import { ChatMessageAttachment } from "@/components/ChatMessageAttachment";
import { ChatMessageReactions } from "@/components/ChatMessageReactions";
import { ChatScrollToBottomButton } from "@/components/ChatScrollToBottomButton";
import { ChatReplyComposerPreview, ChatReplyQuote } from "@/components/ChatReplyQuote";
import { ProblemChallengeDialog } from "@/components/ProblemChallengeDialog";
import { UserAvatar } from "@/components/UserAvatar";
import { useChatScroll } from "@/components/useChatScroll";
import { shouldSendChatOnEnter } from "@/lib/chat-compose";
import {
  applyChatMessageDeletions,
  applyChatMessageUpdates,
  type ChatMessageUpdate
} from "@/lib/chat-message-updates";
import {
  applyChatReactionUpdates,
  type ChatReactionSummary,
  type ChatReactionUpdate
} from "@/lib/chat-reactions";
import { CHAT_READ_EVENT, chatUnreadDocumentTitle, shouldAcknowledgeChat } from "@/lib/chat-unread";
import { readMiniChatDraft, writeMiniChatDraft } from "@/lib/chat-drafts";
import { chatDayKey, formatChatDay, formatChatTime } from "@/lib/chat-dates";
import { CONTENT_LIMITS } from "@/lib/content-limits";
import type { DirectChatMessage } from "@/lib/direct-chat";
import type { ChatReplyPreview } from "@/lib/chat-replies";
import type { FriendsMenuData } from "@/lib/friends-menu";
import { readJsonResponse } from "@/lib/json-response";
import {
  DEFAULT_FRIENDS_MENU_PREFERENCES,
  friendsForMenu,
  menuSearchFilter,
  readFriendsMenuPreferences,
  writeFriendsMenuPreferences,
  type FriendsMenuPreferences
} from "@/lib/friends-menu-preferences";

const FRIENDS_MENU_POLL_MS = 5000;
const CHAT_POLL_MS = 3000;

type MenuFriend = FriendsMenuData["friends"][number];

export function FriendsMenuClient({ initialData }: { initialData: FriendsMenuData }) {
  const [data, setData] = useState(initialData);
  const [preferences, setPreferences] = useState<FriendsMenuPreferences>(DEFAULT_FRIENDS_MENU_PREFERENCES);
  const [friendSearch, setFriendSearch] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState<MenuFriend | null>(null);
  const [messages, setMessages] = useState<DirectChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [replyingTo, setReplyingTo] = useState<ChatReplyPreview | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [hasChatImage, setHasChatImage] = useState(false);
  const [imageResetSignal, setImageResetSignal] = useState(0);
  const highlightTimerRef = useRef<number | null>(null);
  const latestMessageIdRef = useRef(0);
  const reactionCursorRef = useRef(0);
  const summaryRef = useRef<HTMLElement>(null);
  const friendsMenuOpenRef = useRef(false);
  const refreshMenu = useRef<() => void>(() => {});
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [visibilityError, setVisibilityError] = useState(false);
  const isAtBottomRef = useRef(true);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const {
    isAtBottom,
    newMessagesBelow,
    noteNewMessages,
    resetScroll,
    scrollToBottom
  } = useChatScroll(threadRef, selectedFriend?.username);
  const visibleFriends = friendsForMenu(data.friends, preferences, data.locale, friendSearch);
  const members = (data.otherMembers ?? []).filter(menuSearchFilter(friendSearch));
  const offlineStart = visibleFriends.findIndex((friend) => !friend.online && !friend.unreadCount);
  const split = offlineStart < 0 || !members.length ? visibleFriends.length : offlineStart;

  async function changeVisibility(hidden: boolean) {
    setSavingVisibility(true);
    setVisibilityError(false);
    try {
      await setOnlineVisibilityAction(hidden);
      setData((current) => ({ ...current, hideOnlineFromNonFriends: hidden }));
      refreshMenu.current();
    } catch {
      setVisibilityError(true);
    } finally {
      setSavingVisibility(false);
    }
  }

  useEffect(() => {
    isAtBottomRef.current = isAtBottom;
  }, [isAtBottom]);

  useEffect(() => {
    setPreferences(readFriendsMenuPreferences(() => window.localStorage));
  }, []);

  function updatePreferences(next: FriendsMenuPreferences) {
    setPreferences(next);
    writeFriendsMenuPreferences(() => window.localStorage, next);
  }

  useEffect(() => {
    function updateTitle() {
      const nextTitle = chatUnreadDocumentTitle(document.title, data.unreadChatCount);
      if (document.title !== nextTitle) document.title = nextTitle;
    }

    updateTitle();
    const observer = new MutationObserver(updateTitle);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });

    return () => observer.disconnect();
  }, [data.unreadChatCount]);

  useEffect(() => {
    let stopped = false;
    let timeoutId: number | undefined;
    let controller: AbortController | null = null;

    async function refresh() {
      if (stopped) return;
      const previousController = controller;
      const requestController = new AbortController();
      controller = requestController;

      try {
        previousController?.abort();
        const url = friendsMenuOpenRef.current ? "/api/friends/menu?members=1" : "/api/friends/menu";
        const response = await fetch(url, {
          cache: "no-store",
          signal: requestController.signal
        });
        if (response.ok) {
          const nextData = await readJsonResponse<FriendsMenuData>(response);
          if (!stopped && !requestController.signal.aborted && controller === requestController && nextData) setData(nextData);
        }
      } catch {
        // Cancellation, a failed request or an unavailable response body must
        // leave the last known state intact. The next poll will try again.
      } finally {
        if (!stopped && controller === requestController) {
          timeoutId = window.setTimeout(refresh, FRIENDS_MENU_POLL_MS);
        }
      }
    }

    function refreshNow() {
      if (timeoutId) window.clearTimeout(timeoutId);
      timeoutId = undefined;
      void refresh();
    }

    function refreshOnVisible() {
      if (document.visibilityState === "visible") refreshNow();
    }

    function refreshAfterChatRead() {
      refreshNow();
    }

    refreshMenu.current = refreshNow;
    // The native details element can be opened before React hydrates.
    if (summaryRef.current?.closest("details")?.open) {
      friendsMenuOpenRef.current = true;
      refreshNow();
    } else {
      timeoutId = window.setTimeout(refresh, FRIENDS_MENU_POLL_MS);
    }
    document.addEventListener("visibilitychange", refreshOnVisible);
    window.addEventListener(CHAT_READ_EVENT, refreshAfterChatRead);

    return () => {
      stopped = true;
      try { controller?.abort(); } catch { /* Cleanup must not crash the page. */ }
      if (timeoutId) window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", refreshOnVisible);
      window.removeEventListener(CHAT_READ_EVENT, refreshAfterChatRead);
    };
  }, []);

  useEffect(() => {
    if (!selectedFriend) return;
    const updated = data.friends.find((friend) => friend.id === selectedFriend.id);
    if (!updated) {
      setSelectedFriend(null);
      return;
    }
    if (updated.name !== selectedFriend.name || updated.online !== selectedFriend.online) {
      setSelectedFriend(updated);
    }
  }, [data.friends, selectedFriend]);

  useEffect(() => {
    if (!selectedFriend) return;
    let stopped = false;
    let timeoutId: number | undefined;
    const controller = new AbortController();
    latestMessageIdRef.current = 0;
    reactionCursorRef.current = 0;
    setMessages([]);
    setHasChatImage(false);
    setImageResetSignal((current) => current + 1);
    setDraft(readMiniChatDraft(() => window.localStorage, data.currentUserId, selectedFriend.id));
    setReplyingTo(null);
    setChatError(null);
    setChatLoading(true);
    resetScroll();

    async function refresh(initial = false) {
      if (document.visibilityState === "hidden") {
        if (!stopped) timeoutId = window.setTimeout(() => void refresh(false), CHAT_POLL_MS);
        return;
      }

      try {
        const afterId = initial ? 0 : latestMessageIdRef.current;
        const markRead = shouldAcknowledgeChat({
          conversationOpen: friendsMenuOpenRef.current,
          documentVisible: document.visibilityState === "visible",
          isAtBottom: isAtBottomRef.current
        }) ? "&markRead=1" : "";
        const response = await fetch(
          `/api/chat/${encodeURIComponent(selectedFriend!.username)}/messages?afterId=${afterId}`
            + `&reactionsAfter=${reactionCursorRef.current}${markRead}`,
          { cache: "no-store", signal: controller.signal }
        );
        const result = await readJsonResponse<{
          error?: string;
          messages?: DirectChatMessage[];
          deletedMessageIds?: number[];
          messageUpdates?: ChatMessageUpdate[];
          reactionCursor?: number;
          reactionUpdates?: ChatReactionUpdate[];
        }>(response);
        if (!response.ok || !result) throw new Error(result?.error || data.labels.conversationLoadError);

        if (
          !stopped
          && (
            (Array.isArray(result.messages) && result.messages.length > 0)
            || (Array.isArray(result.deletedMessageIds) && result.deletedMessageIds.length > 0)
            || (Array.isArray(result.messageUpdates) && result.messageUpdates.length > 0)
            || (Array.isArray(result.reactionUpdates) && result.reactionUpdates.length > 0)
          )
        ) {
          const newMessages = result.messages ?? [];
          setMessages((current) => {
            const seen = new Set(current.map((message) => message.id));
            const withNewMessages = [
              ...current,
              ...(result.messages ?? []).filter((message) => !seen.has(message.id))
            ];
            return applyChatMessageDeletions(
              applyChatReactionUpdates(
                applyChatMessageUpdates(withNewMessages, result.messageUpdates ?? []),
                result.reactionUpdates ?? []
              ),
              result.deletedMessageIds ?? []
            );
          });
          latestMessageIdRef.current = result.messages?.at(-1)?.id ?? latestMessageIdRef.current;
          if (initial || newMessages.length > 0) {
            noteNewMessages(
              newMessages.filter((message) => message.authorId !== data.currentUserId).length,
              initial || newMessages.some((message) => message.authorId === data.currentUserId)
            );
          }
        }
        if (!stopped && typeof result.reactionCursor === "number") {
          reactionCursorRef.current = result.reactionCursor;
        }
        if (!stopped && (initial || (result.messages?.length ?? 0) > 0)) {
          window.dispatchEvent(new Event(CHAT_READ_EVENT));
        }
        if (!stopped) setChatError(null);
      } catch (error) {
        if (!controller.signal.aborted && !stopped) {
          setChatError(error instanceof Error ? error.message : data.labels.conversationLoadError);
        }
      } finally {
        if (!stopped) {
          setChatLoading(false);
          timeoutId = window.setTimeout(() => void refresh(false), CHAT_POLL_MS);
        }
      }
    }

    void refresh(true);
    return () => {
      stopped = true;
      try { controller.abort(); } catch { /* Cleanup must not crash the page. */ }
      if (timeoutId) window.clearTimeout(timeoutId);
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
  }, [data.currentUserId, noteNewMessages, resetScroll, selectedFriend?.username]);

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFriend || (!draft.trim() && !hasChatImage) || chatSending) return;
    setChatSending(true);
    setChatError(null);

    try {
      const payload = new FormData(event.currentTarget);
      payload.set("bodyMarkdown", draft);
      if (replyingTo) payload.set("replyToId", String(replyingTo.id));
      const response = await fetch(`/api/chat/${encodeURIComponent(selectedFriend.username)}/messages`, {
        method: "POST",
        body: payload
      });
      const result = await readJsonResponse<{ error?: string; message?: DirectChatMessage }>(response);
      if (!response.ok || !result?.message) throw new Error(result?.error || data.labels.messageSendError);
      setMessages((current) => current.some((message) => message.id === result.message!.id)
        ? current
        : [...current, result.message!]);
      latestMessageIdRef.current = Math.max(latestMessageIdRef.current, result.message.id);
      writeMiniChatDraft(() => window.localStorage, data.currentUserId, selectedFriend.id, "");
      setDraft("");
      setHasChatImage(false);
      setImageResetSignal((current) => current + 1);
      setReplyingTo(null);
      noteNewMessages(0, true);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : data.labels.messageSendError);
    } finally {
      setChatSending(false);
    }
  }

  function submitOnShortcut(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!shouldSendChatOnEnter({
      key: event.key,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      isComposing: event.nativeEvent.isComposing,
      keyCode: event.nativeEvent.keyCode
    })) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  function updateMessageReactions(messageId: number, reactions: ChatReactionSummary[]) {
    setMessages((current) => applyChatReactionUpdates(current, [{ messageId, reactions }]));
  }

  function updateMessageContent(update: EditedChatMessage) {
    const { messageId, ...changes } = update;
    setMessages((current) => current.map((message) => (
      message.id === messageId ? { ...message, ...changes } : message
    )));
  }

  function deleteMessage(messageId: number) {
    setMessages((current) => applyChatMessageDeletions(current, [messageId]));
    if (replyingTo?.id === messageId) setReplyingTo(null);
  }

  function replyPreviewFor(message: DirectChatMessage): ChatReplyPreview {
    return {
      id: message.id,
      authorId: message.authorId,
      authorName: message.authorName,
      bodyMarkdown: message.bodyMarkdown,
      hasImage: Boolean(message.imageUrl)
    };
  }

  function scrollToMessage(messageId: number) {
    const message = threadRef.current?.querySelector<HTMLElement>(`[data-chat-message-id="${messageId}"]`);
    if (!message) return;
    message.scrollIntoView({ behavior: "smooth", block: "center" });
    message.classList.remove("is-reply-highlighted");
    window.requestAnimationFrame(() => message.classList.add("is-reply-highlighted"));
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      message.classList.remove("is-reply-highlighted");
      highlightTimerRef.current = null;
    }, 1800);
  }

  function renderFriend(friend: MenuFriend) {
    return (
      <button key={friend.id} type="button" className="friends-menu-row" onClick={() => setSelectedFriend(friend)}>
        <span className="friends-menu-avatar-wrap">
          <UserAvatar user={{ ...friend, displayName: friend.name }} size="sm" />
          <i className={friend.online ? "friend-online-dot" : "friend-offline-dot"} aria-hidden="true" />
        </span>
        <span>{friend.name}</span>
        {friend.unreadCount > 0 ? (
          <small
            className="friends-menu-unread-count"
            aria-label={friend.unreadLabel ?? undefined}
            title={friend.unreadLabel ?? undefined}
          >
            {friend.unreadCount > 99 ? "99+" : friend.unreadCount}
          </small>
        ) : (
          <small className={friend.online ? "friend-presence-label is-online" : "friend-presence-label is-offline"}>
            {friend.online ? data.labels.online : data.labels.offline}
          </small>
        )}
      </button>
    );
  }

  return (
    <AutoClosingDetails
      className="friends-menu"
      onOpenChange={(open) => {
        friendsMenuOpenRef.current = open;
        if (open) return refreshMenu.current();
        setSelectedFriend(null);
        setSettingsOpen(false);
        setFriendSearch("");
      }}
    >
      <summary ref={summaryRef} title={data.labels.onlineShort} data-tour-target="chat">
        {data.hasOthersOnline && <span className="friend-online-dot" aria-hidden="true" />}
        <span className="friends-menu-full-label">{data.labels.onlineShort}</span>
        <span hidden className="friends-menu-short-label" aria-label={data.labels.onlineShort}>
          {data.labels.compactPresence}
        </span>
        {data.actionCount > 0 && <strong>{Math.min(data.actionCount, 99)}</strong>}
      </summary>
      <div className={selectedFriend ? "friends-menu-popover is-chat-open" : "friends-menu-popover"}>
        {selectedFriend ? (
          <div className="friends-mini-chat">
            <header className="friends-mini-chat-header">
              <button
                type="button"
                className="icon-button secondary"
                onClick={() => setSelectedFriend(null)}
                title={data.labels.backToFriends}
                aria-label={data.labels.backToFriends}
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <Link
                  href={`/profile/${selectedFriend.profileSlug}` as never}
                  className="friends-mini-chat-person"
                  onClick={(event) => {
                    setSelectedFriend(null);
                    const details = event.currentTarget.closest("details");
                    if (details) details.open = false;
                  }}
                >
                  <UserAvatar user={{ ...selectedFriend, displayName: selectedFriend.name }} size="sm" />
                  <strong>{selectedFriend.name}</strong>
                </Link>
                <span className={`friends-mini-chat-status ${selectedFriend.online ? "is-online" : "is-offline"}`}>
                  <i className={selectedFriend.online ? "friend-online-dot" : "friend-offline-dot"} aria-hidden="true" />
                  {selectedFriend.online ? data.labels.online : data.labels.offline}
                </span>
              </div>
              <ProblemChallengeDialog
                buttonClassName="secondary"
                iconOnly
                labels={data.labels.challenge}
                recipientAvatarBackground={selectedFriend.avatarBackground}
                recipientAvatarUrl={selectedFriend.avatarUrl}
                recipientName={selectedFriend.name}
                recipientProfileSlug={selectedFriend.profileSlug}
              />
              <Link
                href={`/chat/${selectedFriend.username}` as never}
                className="button icon-button secondary"
                title={data.labels.openFullChat}
                aria-label={data.labels.openFullChat}
                onClick={(event) => {
                  setSelectedFriend(null);
                  const details = event.currentTarget.closest("details");
                  if (details) details.open = false;
                }}
              >
                <ExternalLink size={16} />
              </Link>
              <button
                type="button"
                className="icon-button secondary"
                title={data.labels.closeChat}
                aria-label={data.labels.closeChat}
                onClick={(event) => {
                  setSelectedFriend(null);
                  const details = event.currentTarget.closest("details");
                  if (details) details.open = false;
                }}
              >
                <X size={16} />
              </button>
            </header>

            <div className="friends-mini-chat-thread-wrap">
              <div className="friends-mini-chat-thread" ref={threadRef} aria-live="polite">
              {!chatLoading && messages.length === 0 && !chatError && <p>{data.labels.noMessagesYet}</p>}
              {messages.map((message, index) => {
                const dayKey = chatDayKey(message.createdAt, data.timeZone);
                const startsNewDay = index === 0
                  || chatDayKey(messages[index - 1].createdAt, data.timeZone) !== dayKey;
                return (
                  <Fragment key={message.id}>
                    {startsNewDay && (
                      <div className="chat-day-separator" role="separator">
                        <time dateTime={dayKey}>{formatChatDay(message.createdAt, data.locale, data.timeZone)}</time>
                      </div>
                    )}
                    <article
                      className={message.authorId === data.currentUserId ? "friends-mini-message is-own" : "friends-mini-message"}
                      data-chat-message-id={message.id}
                    >
                      {message.replyTo && (
                        <ChatReplyQuote
                          replyTo={message.replyTo}
                          imageLabel={data.labels.chatImage}
                          onNavigate={scrollToMessage}
                        />
                      )}
                      <ChatMessageEditor
                        bodyHtml={message.bodyHtml}
                        bodyMarkdown={message.bodyMarkdown}
                        canDelete={message.authorId === data.currentUserId}
                        canEdit={message.authorId === data.currentUserId && Boolean(message.bodyMarkdown)}
                        labels={data.labels}
                        messageId={message.id}
                        onChange={updateMessageContent}
                        onDelete={deleteMessage}
                        onReply={() => setReplyingTo(replyPreviewFor(message))}
                        otherUsername={selectedFriend.username}
                      />
                      <ChatMessageAttachment
                        alt={data.labels.chatImage}
                        height={message.imageHeight}
                        url={message.imageUrl}
                        width={message.imageWidth}
                      />
                      <ChatMessageReactions
                        labels={data.labels.reactions}
                        messageId={message.id}
                        onChange={updateMessageReactions}
                        otherUsername={selectedFriend.username}
                        reactions={message.reactions}
                      />
                      <span className="friends-mini-message-time">
                        <time dateTime={message.createdAt}>
                          {formatChatTime(message.createdAt, data.locale, data.timeZone)}
                        </time>
                        {message.editedAt && <>{" \u00b7 "}{data.labels.edited}</>}
                      </span>
                    </article>
                  </Fragment>
                );
              })}
              </div>
              {!isAtBottom && (
                <ChatScrollToBottomButton
                  newMessageLabel={data.labels.newMessagesBelow}
                  newMessages={newMessagesBelow}
                  onClick={() => scrollToBottom()}
                  scrollLabel={data.labels.scrollToLatestMessages}
                />
              )}
            </div>

            {chatError && <p className="friends-mini-chat-error" role="alert">{chatError}</p>}
            <form className="friends-mini-chat-composer" onSubmit={sendMessage}>
              {replyingTo && (
                <ChatReplyComposerPreview
                  labels={{
                    cancelReply: data.labels.cancelReply,
                    image: data.labels.chatImage,
                    replyingTo: data.labels.replyingTo
                  }}
                  onCancel={() => setReplyingTo(null)}
                  replyTo={replyingTo}
                />
              )}
              <input type="hidden" name="replyToId" value={replyingTo?.id ?? ""} />
              <textarea
                name="bodyMarkdown"
                value={draft}
                maxLength={CONTENT_LIMITS.discussionPost}
                onChange={(event) => {
                  const nextDraft = event.target.value;
                  setDraft(nextDraft);
                  writeMiniChatDraft(() => window.localStorage, data.currentUserId, selectedFriend.id, nextDraft);
                }}
                onKeyDown={submitOnShortcut}
                placeholder={data.labels.writeMessage}
                aria-label={data.labels.writeMessage}
                rows={2}
              />
              {data.chatImagesEnabled && (
                <ChatImageAttachmentInput
                  compact
                  labels={data.labels}
                  onSelectionChange={setHasChatImage}
                  resetSignal={imageResetSignal}
                />
              )}
              <button
                type="submit"
                className="icon-button"
                disabled={chatSending || (!draft.trim() && !hasChatImage)}
                title={chatSending ? data.labels.sending : data.labels.send}
                aria-label={chatSending ? data.labels.sending : data.labels.send}
              >
                <Send size={16} />
              </button>
            </form>
          </div>
        ) : (
          <div className="friends-menu-list-view">
            <div className="friends-menu-list-controls">
            <div className="friends-menu-heading">
              <Link href={"/friends" as never} className="friends-menu-title">
                {data.labels.friends}
              </Link>
              <div className="friends-menu-heading-actions">
                {data.totalOnlineCount !== null && (
                  <span className="friends-menu-total-online">Total online: {data.totalOnlineCount}</span>
                )}
                <button
                  type="button"
                  className={settingsOpen ? "friends-menu-settings-button is-active" : "friends-menu-settings-button"}
                  aria-expanded={settingsOpen}
                  aria-label={data.labels.friendsMenuSettings}
                  title={data.labels.friendsMenuSettings}
                  onClick={() => setSettingsOpen((open) => !open)}
                >
                  <SlidersHorizontal size={15} />
                </button>
                <button
                  type="button"
                  className="friends-menu-settings-button"
                  aria-label={data.labels.closeFriendsMenu}
                  title={data.labels.closeFriendsMenu}
                  onClick={(event) => {
                    setSettingsOpen(false);
                    const details = event.currentTarget.closest("details");
                    if (details) details.open = false;
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            {settingsOpen && (
              <div className="friends-menu-settings">
                <label>
                  <span>{data.labels.sortBy}</span>
                  <select
                    value={preferences.sort}
                    onChange={(event) => updatePreferences({
                      ...preferences,
                      sort: event.target.value === "alphabetical" ? "alphabetical" : "recent"
                    })}
                  >
                    <option value="recent">{data.labels.sortRecent}</option>
                    <option value="alphabetical">{data.labels.sortAlphabetical}</option>
                  </select>
                </label>
                <label className="friends-menu-offline-setting">
                  <input
                    type="checkbox"
                    checked={preferences.showOffline}
                    onChange={(event) => updatePreferences({
                      ...preferences,
                      showOffline: event.target.checked
                    })}
                  />
                  <span>{data.labels.showOfflineUsers}</span>
                </label>
                <label className="friends-menu-offline-setting">
                  <input
                    type="checkbox"
                    checked={data.hideOnlineFromNonFriends}
                    disabled={savingVisibility}
                    onChange={(event) => void changeVisibility(event.target.checked)}
                  />
                  <span>{data.labels.hideOnline}</span>
                </label>
                {visibilityError && <p role="alert">{data.labels.visibilityError}</p>}
              </div>
            )}
            {data.unreadChatCount > 0 && data.labels.unreadMessages && (
              <Link href={"/friends" as never} className="friends-menu-request">
                {data.labels.unreadMessages}
              </Link>
            )}
            <label className="friends-menu-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={friendSearch}
                onChange={(event) => setFriendSearch(event.target.value)}
                placeholder={data.labels.searchFriends}
                aria-label={data.labels.searchFriends}
              />
            </label>
            </div>
            <div className="friends-menu-list">
              {visibleFriends.slice(0, split).map(renderFriend)}
              {members.length > 0 && (
                <section className="friends-menu-members">
                  <h3>{data.labels.otherMembers}</h3>
                  {members.map((member) => (
                    <div className="friends-menu-member" key={member.id}>
                      <Link
                        className="friends-menu-row"
                        href={`/profile/${member.profileSlug}` as never}
                        prefetch={false}
                        data-close-details
                      >
                        <span className="friends-menu-avatar-wrap">
                          <UserAvatar user={{ ...member, displayName: member.name }} size="sm" />
                          <i className="friend-online-dot" aria-hidden="true" />
                        </span>
                        <span>{member.name}</span>
                      </Link>
                      {member.canInvite && (
                        <AddFriendDialog
                          compact
                          username={member.username}
                          displayName={member.name}
                          labels={data.labels.addFriendDialog}
                          onSent={refreshMenu.current}
                        />
                      )}
                    </div>
                  ))}
                  {split < visibleFriends.length && <h3>{data.labels.friends} · {data.labels.offline}</h3>}
                </section>
              )}
              {visibleFriends.slice(split).map(renderFriend)}
              {!visibleFriends.length && !members.length && (
                <p>{!data.friends.length && !friendSearch ? data.labels.noFriendsYet : data.labels.noFriendsToShow}</p>
              )}
            </div>
            {data.incomingCount > 0 && data.labels.pendingRequests && (
              <Link href={"/friends" as never} className="friends-menu-request">
                {data.labels.pendingRequests}
              </Link>
            )}
          </div>
        )}
      </div>
    </AutoClosingDetails>
  );
}
