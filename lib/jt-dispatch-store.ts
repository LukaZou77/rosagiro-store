import type { PrismaClient } from "@/src/generated/prisma/client";
import { settledJtSql } from "./jt-dispatch-ledger";
import { readJtDispatch } from "./jt-dispatch";

export function recordJtDispatch(db: PrismaClient, form: FormData, adminId: string, simulation: boolean) {
  const orderNumber = String(form.get("orderNumber") || "").trim();
  return db.$transaction(async tx => {
    // Shares the lock used by settlement, disputes, stock checks and cancellation.
    await tx.$queryRaw`SELECT id FROM "Order" WHERE "orderNumber" = ${orderNumber} FOR UPDATE`;
    // After waiting for the order lock, read a fresh snapshot. A single join
    // avoids overlapping relation queries on the same transaction connection.
    const [order] = await tx.$queryRaw<Array<{
      id: string; status: string; trackingCode: string | null; fulfillmentCarrier: string | null;
      version: number | null; actualCostCents: number | null; previousCode: string | null;
    }>>`
      SELECT o.id, o.status::text, o."trackingCode", o."fulfillmentCarrier",
        d.version, d."actualCostCents", d."trackingCode" AS "previousCode"
      FROM "Order" o JOIN "Payment" p ON p."orderId" = o.id
      LEFT JOIN "JtDispatch" d ON d."orderId" = o.id
      WHERE o."orderNumber" = ${orderNumber} AND ${settledJtSql(simulation)}
      FOR UPDATE OF p
    `;
    if (!order) return "unavailable" as const;
    if (form.get("orderId") !== order.id || form.get("expectedStatus") !== order.status) return "stale" as const;
    const previous = order.version === null ? null : {
      version: order.version, actualCostCents: order.actualCostCents, trackingCode: order.previousCode
    };
    const data = readJtDispatch(form, previous);
    if (data.error) return data.error;
    const shipped = form.get("shipped") === "1" && (order.status === "PAID" || order.status === "FULFILLING");
    const changed = shipped || !previous || previous.trackingCode !== data.trackingCode || previous.actualCostCents !== data.actualCostCents;
    if (changed) {
      const version = (previous?.version ?? 0) + 1;
      const entry = { ...data, version };
      if (previous) await tx.jtDispatch.update({ where: { orderId: order.id }, data: entry });
      else await tx.jtDispatch.create({ data: { ...entry, orderId: order.id } });
      await tx.jtDispatchRevision.create({ data: { ...entry, orderId: order.id, adminId } });
    }
    if (shipped || order.trackingCode !== data.trackingCode || order.fulfillmentCarrier !== "J&T Express") {
      await tx.order.update({
        where: { id: order.id },
        data: { trackingCode: data.trackingCode, fulfillmentCarrier: "J&T Express", ...(shipped ? { status: "SHIPPED" as const } : {}) }
      });
    }
    return null;
  }).catch((error: unknown) => {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return "duplicate" as const;
    throw error;
  });
}
