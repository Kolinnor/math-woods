import type { TargetType } from "@prisma/client";
import type { DiscussionTarget } from "@/lib/discussion-follow-policy";

export const messageTypes = {
  problem: "POST",
  proof: "PROOF_COMMENT",
  concept: "CONCEPT_TALK_POST"
} as const satisfies Record<DiscussionTarget["kind"], TargetType>;

export type DiscussionLocale = "fr" | "en";
export type PublishMessage = (data: FormData) => Promise<number>;
export type EditMessage = {
  markdown: string;
  update: (data: FormData) => Promise<void>;
  remove: () => Promise<void>;
};
