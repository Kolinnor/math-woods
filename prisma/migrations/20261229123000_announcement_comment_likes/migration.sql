CREATE TABLE "AnnouncementCommentLike" (
    "userId" INTEGER NOT NULL,
    "commentId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AnnouncementCommentLike_pkey" PRIMARY KEY ("userId", "commentId"),
    CONSTRAINT "AnnouncementCommentLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "AnnouncementCommentLike_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "AnnouncementComment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AnnouncementCommentLike_commentId_idx" ON "AnnouncementCommentLike"("commentId");
