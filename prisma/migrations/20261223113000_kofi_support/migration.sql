CREATE TABLE "KofiConnection" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "tokenDigest" TEXT NOT NULL,
    "live" BOOLEAN NOT NULL DEFAULT false,
    "testedAt" TIMESTAMP(3),
    CONSTRAINT "KofiConnection_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "KofiConnection_singleton" CHECK ("id" = 1)
);

CREATE TABLE "KofiPayment" (
    "transactionKey" TEXT NOT NULL,
    "messageKey" TEXT NOT NULL,
    "donorKey" TEXT,
    "year" INTEGER NOT NULL,
    "euroCents" INTEGER,
    CONSTRAINT "KofiPayment_pkey" PRIMARY KEY ("transactionKey"),
    CONSTRAINT "KofiPayment_positive" CHECK ("euroCents" > 0)
);

CREATE UNIQUE INDEX "KofiPayment_messageKey_key" ON "KofiPayment"("messageKey");
CREATE INDEX "KofiPayment_year_idx" ON "KofiPayment"("year");
CREATE INDEX "KofiPayment_donorKey_idx" ON "KofiPayment"("donorKey");

CREATE TABLE "SupportCredit" (
    "userId" INTEGER NOT NULL,
    "linkProfile" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportCredit_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "SupportCredit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE
);
