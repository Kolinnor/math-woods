import assert from "node:assert/strict";
import test from "node:test";
import { NotificationType } from "@prisma/client";
import {
  ACTION_NOTIFICATION_TYPES,
  notificationCategory,
  notificationCategoryWhere,
  parseNotificationCategory
} from "../lib/notification-categories.ts";

test("requests and conversations stay under the bell", () => {
  for (const type of [
    NotificationType.PROBLEM_EDIT_PROPOSED,
    NotificationType.DISCUSSION_POSTED,
    NotificationType.VERIFICATION_REQUESTED,
    NotificationType.FRIEND_REQUEST
  ]) {
    assert.equal(notificationCategory({ type, title: "" }), "action", type);
  }
});

test("status changes are actions but ordinary edits are community activity", () => {
  assert.equal(notificationCategory({ type: NotificationType.PROBLEM_EDITED, title: "Problem status changed" }), "action");
  assert.equal(notificationCategory({ type: NotificationType.CONCEPT_EDITED, title: "Concept status changed" }), "action");
  assert.equal(notificationCategory({ type: NotificationType.PROBLEM_EDITED, title: "Problem edited" }), "community");
  assert.equal(notificationCategory({ type: NotificationType.CONCEPT_EDITED, title: "Concept edited" }), "community");
});

test("informational activity goes to the community menu", () => {
  for (const type of [
    NotificationType.PROBLEM_LIKED,
    NotificationType.PROBLEM_SOLVED,
    NotificationType.CONTENT_REVIEWED,
    NotificationType.ACHIEVEMENT_UNLOCKED,
    NotificationType.CONTEST_UPDATE
  ]) {
    assert.equal(notificationCategory({ type, title: "" }), "community", type);
  }
});

test("database filters for both categories are complementary", () => {
  const action = notificationCategoryWhere("action");
  assert.deepEqual(notificationCategoryWhere("community"), { NOT: action });
  assert.deepEqual(action.OR[0], { type: { in: ACTION_NOTIFICATION_TYPES } });
  assert.equal(parseNotificationCategory("community"), "community");
  assert.equal(parseNotificationCategory("anything"), "action");
});
