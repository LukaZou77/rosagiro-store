import "server-only";

import { createHmac } from "node:crypto";
import { prisma } from "@/lib/db";
import { listOrderRefunds } from "@/lib/order-refund-list";
import { Prisma } from "@/src/generated/prisma/client";
import {
  expectedRecoveryProof,
  newRecoveryToken,
  readOrderRecoveryProof,
  recoveryMobileFromLegacySender,
  recoveryPhoneDigits,
  recoveryTokenHash,
  recoveryWhatsAppHref,
  RECOVERY_PAGE_SIZE,
  RECOVERY_SECONDS,
  type RecoveryState
} from "@/lib/order-recovery-core";
import type { YCloudInboundMessageData } from "@/lib/ycloud-webhook";

const startLimit = 16;

export function orderRecoverySecret() {
  const secret = process.env.SESSION_SECRET?.trim();
  return process.env.YCLOUD_WEBHOOK_SECRET?.trim() && secret ? secret : null;
}

export async function allowRecoveryStart(clientIp: string, secret: string) {
  const keyHash = createHmac("sha256", secret).update("order-recovery-start:v1\n").update(clientIp).digest("hex");
  const rows = await prisma.$queryRaw<{ attempts: number }[]>`
    INSERT INTO "AdminLoginRateLimitBucket" AS bucket
      ("scope", "keyHash", "attempts", "revision", "expiresAt")
    VALUES
      ('order-recovery-start', ${keyHash}, 1, 1, clock_timestamp() + make_interval(secs => ${RECOVERY_SECONDS}::double precision))
    ON CONFLICT ("scope", "keyHash") DO UPDATE SET
      "attempts" = CASE WHEN bucket."expiresAt" <= clock_timestamp() THEN 1
        ELSE LEAST(bucket."attempts", ${startLimit}) + 1 END,
      "revision" = bucket."revision" + 1,
      "expiresAt" = CASE WHEN bucket."expiresAt" <= clock_timestamp()
        THEN EXCLUDED."expiresAt" ELSE bucket."expiresAt" END
    RETURNING "attempts"
  `;
  return (rows[0]?.attempts ?? Infinity) <= startLimit;
}

export async function startOrderRecovery(whatsappDigits: string, secret: string, previousToken?: string) {
  const token = newRecoveryToken();
  const tokenHash = recoveryTokenHash(token);
  if (!tokenHash) throw new Error("Unable to create a recovery token.");
  const expiresAt = new Date(Date.now() + RECOVERY_SECONDS * 1000);

  const previous = recoveryTokenHash(previousToken);
  await prisma.$transaction(async (transaction) => {
    if (previous) await transaction.orderRecoveryChallenge.deleteMany({ where: { tokenHash: previous } });
    await transaction.orderRecoveryChallenge.create({
      data: { tokenHash, codeHash: expectedRecoveryProof(token, secret), whatsappDigits, expiresAt }
    });
  });

  const state: RecoveryState = {
    state: "pending",
    expiresAt: expiresAt.toISOString(),
    whatsappHref: recoveryWhatsAppHref(token, secret)
  };
  return { token, state };
}

async function loadChallenge(token?: string) {
  const tokenHash = recoveryTokenHash(token);
  if (!tokenHash) return null;
  return prisma.orderRecoveryChallenge.findFirst({
    where: { tokenHash, expiresAt: { gt: new Date() } },
    select: { whatsappDigits: true, expiresAt: true, verifiedAt: true }
  });
}

type OrderReference = { orderNumber: string; createdAt: Date };

function orderPhonePredicate(whatsappDigits: string) {
  const [countryNumber, nationalNumber] = recoveryPhoneDigits(whatsappDigits);
  // Match the number captured on the order, including older checkout formatting.
  return Prisma.sql`regexp_replace("customerPhone", '[^0-9]', '', 'g') IN (${countryNumber}, ${nationalNumber})`;
}

async function findMatchingOrderReference(orderNumber: string, phone: Prisma.Sql) {
  return (await prisma.$queryRaw<OrderReference[]>`
    SELECT "orderNumber", "createdAt" FROM "Order"
    WHERE "orderNumber" = ${orderNumber} AND ${phone}
  `)[0];
}

export async function consultOrderRecovery(
  token: string | undefined,
  secret: string,
  { cursor, orderNumber }: { cursor: string | null; orderNumber: string | null }
): Promise<RecoveryState | { orderNumber: string }> {
  const challenge = await loadChallenge(token);
  if (!challenge || !token) return { state: "idle" };
  if (!challenge.verifiedAt) {
    return {
      state: "pending",
      expiresAt: challenge.expiresAt.toISOString(),
      whatsappHref: recoveryWhatsAppHref(token, secret)
    };
  }

  const phone = orderPhonePredicate(challenge.whatsappDigits);
  const requested = orderNumber ? await findMatchingOrderReference(orderNumber, phone) : null;
  if (requested) return { orderNumber: requested.orderNumber };

  const anchor = cursor ? await findMatchingOrderReference(cursor, phone) : null;
  const before = anchor
    ? Prisma.sql`AND ("createdAt", "orderNumber") < (${anchor.createdAt}, ${anchor.orderNumber})`
    : Prisma.empty;
  const orders = await prisma.$queryRaw<Array<OrderReference & { id: string }>>`
    SELECT "id", "orderNumber", "createdAt" FROM "Order"
    WHERE ${phone} ${before}
    ORDER BY "createdAt" DESC, "orderNumber" DESC
    LIMIT ${RECOVERY_PAGE_SIZE + 1}
  `;
  const page = orders.slice(0, RECOVERY_PAGE_SIZE);
  const refunds = await listOrderRefunds(page.map(order => order.id));
  return {
    state: "verified",
    orders: page.map(order => ({
      orderNumber: order.orderNumber, createdAt: order.createdAt.toISOString(),
      refundLabel: refunds.get(order.id)?.view?.label
    })),
    nextCursor: orders.length > page.length ? page.at(-1)?.orderNumber ?? null : null
  };
}

export async function canOpenRecoveredOrder(token: string | undefined, orderNumber: string) {
  const challenge = await loadChallenge(token);
  if (!challenge?.verifiedAt) return false;
  return Boolean(await findMatchingOrderReference(orderNumber, orderPhonePredicate(challenge.whatsappDigits)));
}

export async function verifyInboundOrderRecovery(message: YCloudInboundMessageData) {
  const proof = readOrderRecoveryProof(message);
  if (!proof) return false;
  if (proof.whatsappDigits) {
    const sender = proof.whatsappDigits;
    const mobile = recoveryMobileFromLegacySender(sender);
    // Keep the challenge bound to the number entered at checkout. If both
    // spellings have orders, only an exact sender match can grant access.
    const fallback = mobile ? Prisma.sql`
      OR ("whatsappDigits" = ${mobile}
        AND NOT EXISTS (SELECT 1 FROM "Order" WHERE ${orderPhonePredicate(sender)}))
    ` : Prisma.empty;
    await prisma.$executeRaw`
      UPDATE "OrderRecoveryChallenge"
      SET "verifiedAt" = statement_timestamp() AT TIME ZONE 'UTC'
      WHERE "codeHash" = ${proof.codeHash}
        AND "verifiedAt" IS NULL
        AND "expiresAt" > (statement_timestamp() AT TIME ZONE 'UTC')
        AND ("whatsappDigits" = ${sender} ${fallback})
    `;
  }
  // Verification replies belong to the recovery flow and do not create support inbox entries.
  return true;
}

export function deleteExpiredOrderRecoveryChallenges() {
  return prisma.$executeRaw`
    WITH expired AS (
      SELECT "tokenHash"
      FROM "OrderRecoveryChallenge"
      WHERE "expiresAt" <= clock_timestamp()
      ORDER BY "expiresAt"
      LIMIT 1000
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM "OrderRecoveryChallenge" AS challenge
    USING expired
    WHERE challenge."tokenHash" = expired."tokenHash"
      AND challenge."expiresAt" <= clock_timestamp()
  `;
}
