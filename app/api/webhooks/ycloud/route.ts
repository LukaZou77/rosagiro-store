import { receiveYCloudWebhook } from "@/lib/ycloud-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const INBOX_WRITE_LOCK = 0x59434c4f5544n;

export function POST(request: Request) {
  return receiveYCloudWebhook(request, process.env.YCLOUD_WEBHOOK_SECRET, async message => {
    const { prisma } = await import("@/lib/db");
    await prisma.$transaction(async transaction => {
      // Allocate each inbox ID in commit order so an ID-based reader cannot skip a late commit.
      await transaction.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(${INBOX_WRITE_LOCK}::bigint)`;
      await transaction.yCloudInboundMessage.createMany({ data: message, skipDuplicates: true });
    });
  });
}
