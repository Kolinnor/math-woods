import { ForumComposer } from "@/components/forum/ForumComposer";
import { createForumTopicAction } from "@/lib/actions/forum-actions";
import { requireForumUser } from "@/lib/forum";
import { forumCopy } from "@/lib/forum-copy";
import { getInterfaceLocale } from "@/lib/i18n/server";

export default async function NewForumTopic() {
  const user = await requireForumUser();
  const locale = await getInterfaceLocale();
  const copy = forumCopy[locale];
  return <><header className="forum-heading"><div><h1>{copy.newTopic}</h1><p className="muted">{copy.localDiscussion}</p></div></header>
    <ForumComposer action={createForumTopicAction} locale={locale} userId={user.id} draftId="new" topicFields submitLabel={copy.publish} />
  </>;
}
