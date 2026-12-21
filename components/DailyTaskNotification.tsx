import { BellOff } from "lucide-react";
import { muteDailyContentTaskAction } from "@/lib/actions/notification-actions";
import { notificationOpenHref } from "@/lib/notification-lifecycle";

export function DailyTaskNotification({ id, title, body, muteLabel }: {
  id: number;
  title: string;
  body: string;
  muteLabel: string;
}) {
  return (
    <div className="notification-item notification-unread daily-task-notification">
      <a href={notificationOpenHref(id)}>
        <strong>{title}</strong>
        <p>{body}</p>
      </a>
      <form action={muteDailyContentTaskAction}>
        <button type="submit" className="notification-close-button" aria-label={muteLabel} title={muteLabel}>
          <BellOff size={16} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
