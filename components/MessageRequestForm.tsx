"use client";

import { Send } from "lucide-react";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { LazyMarkdownEditor } from "@/components/markdown/LazyMarkdownEditor";
import { sendMessageWithFriendRequestFormAction } from "@/lib/actions/social-actions";

type MessageRequestFormLabels = {
  title: string;
  description: string;
  send: string;
  sending: string;
  required: string;
};

const initialState = { ok: false, message: null as string | null };

function SendButton({ labels }: { labels: MessageRequestFormLabels }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="message-request-send" disabled={pending}>
      <Send size={16} aria-hidden="true" />
      {pending ? labels.sending : labels.send}
    </button>
  );
}

/** Lets a member write to someone who is not a friend yet: the message is sent with a friend request. */
export function MessageRequestForm({
  username,
  labels
}: {
  username: string;
  labels: MessageRequestFormLabels;
}) {
  const [state, formAction] = useActionState(sendMessageWithFriendRequestFormAction.bind(null, username), initialState);
  const [hasMessage, setHasMessage] = useState(false);
  const [showRequired, setShowRequired] = useState(false);

  return (
    <form
      action={formAction}
      className="message-request-form panel grid gap-3 p-5"
      onSubmit={(event) => {
        if (hasMessage) return;
        event.preventDefault();
        setShowRequired(true);
      }}
    >
      <h2 className="text-lg font-semibold">{labels.title}</h2>
      <p className="muted">{labels.description}</p>
      <LazyMarkdownEditor
        name="introMessage"
        minHeight="9rem"
        lineNumbers={false}
        imageUploadEnabled={false}
        onValueChange={(value: string) => setHasMessage(value.trim().length > 0)}
      />
      {showRequired && !hasMessage && (
        <p className="form-error" role="alert">{labels.required}</p>
      )}
      {!state.ok && state.message && (
        <p className="form-error" role="alert">{state.message}</p>
      )}
      <div>
        <SendButton labels={labels} />
      </div>
    </form>
  );
}
