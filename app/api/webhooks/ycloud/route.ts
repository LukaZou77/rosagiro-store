import { after } from "next/server";
import { scheduleRgInboxWebPush } from "@/lib/rg-inbox-webpush";
import { receiveYCloudWebhook } from "@/lib/ycloud-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const INBOX_WRITE_LOCK = 0x59434c4f5544n;

export function POST(request: Request) {
  return receiveYCloudWebhook(request, process.env.YCLOUD_WEBHOOK_SECRET, async message => {
    const { verifyInboundOrderRecovery } = await import("@/lib/order-recovery");
    if (await verifyInboundOrderRecovery(message)) return;
    const { prisma } = await import("@/lib/db");
    const added = await prisma.$transaction(async transaction => {
      // Allocate each inbox ID in commit order so an ID-based reader cannot skip a late commit.
      await transaction.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(${INBOX_WRITE_LOCK}::bigint)`;
      return transaction.yCloudInboundMessage.createMany({ data: message, skipDuplicates: true });
    });
    if (added.count > 0) scheduleRgInboxWebPush(message, after);
  });
}
