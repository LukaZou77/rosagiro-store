import "server-only";
import { confirmedFreight, normalizeFreight, type FreightInput } from "./proposal-freight";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "./wholesale-order";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { canUseProposal, isProposalToken, matchesProposal, proposalSummary, proposalTotal, validateProposalLines } from "./proposal-core";
import type { Prisma } from "@/src/generated/prisma/client";
import type { Profiles } from "./jt-profiles";
import { productWholesaleOrderQuantityLimit } from "./product-wholesale";

export async function createProposal(input: unknown, enabled: boolean, days: number) {
  if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error("Validade inválida.");
  const lines = validateProposalLines(input);
  const { token } = await prisma.assistedProposal.create({
    data: {
      token: randomBytes(32).toString("base64url"), lines, enabled,
      expiresAt: new Date(Date.now() + days * 86400000), subtotalCents: proposalTotal(lines),
      pieces: lines.reduce((n, l) => n + l.quantity, 0), lineCount: lines.length
    },
    select: {token: true}
  });
  return token;
}

export async function changeProposal(token: string, action: "enable" | "revoke") {
  if (!isProposalToken(token) || !["enable", "revoke"].includes(action)) return false;
  const activate = action === "enable";
  const {count} = await prisma.assistedProposal.updateMany({
    where: {token, expiresAt: {gt: new Date()}, revokedAt: null, orderNumber: null, ...(activate ? {enabled: false} : {})},
    data: activate ? {enabled:true} : {enabled:false, revokedAt:new Date()}
  });
  return count === 1;
}

export async function saveManualFreight(token: string, input: FreightInput | null, adminId: string) {
  if (!isProposalToken(token) || !adminId?.trim()) return false;
  const parsed = input === null ? null : normalizeFreight(input);
  if (input !== null && !parsed) return false;
  const now = new Date();
  const { count } = await prisma.assistedProposal.updateMany({
    where: {
      token, orderNumber: null, revokedAt: null, expiresAt: { gt: now },
      subtotalCents: { lte: MAX_WHOLESALE_ORDER_TOTAL_CENTS - (parsed?.freteCentavos ?? 0) }
    },
    data: {
      freightCep: parsed?.cep ?? null, freightCents: parsed?.freteCentavos ?? null, freightDays: parsed?.prazoDias ?? null,
      freightApprovedAt: parsed ? now : null, freightApprovedBy: parsed ? adminId : null
    }
  });
  return count === 1;
}

export async function listProposals() {
  const rows = await prisma.assistedProposal.findMany({
    orderBy: {createdAt:"desc"}, take:100,
    select:{token:true, createdAt:true, expiresAt:true, enabled:true, revokedAt:true, orderNumber:true, subtotalCents:true, lineCount:true, pieces:true,
      freightCep:true, freightCents:true, freightDays:true, freightApprovedAt:true}
  });
  return rows.map(row => ({ ...row, manualFreight: confirmedFreight(row) }));
}

export async function readProposal(token: string, db: Prisma.TransactionClient = prisma) {
  if (!isProposalToken(token)) return null;
  const row = await db.assistedProposal.findUnique({where:{token}});
  if (!row || row.revokedAt || row.orderNumber || row.expiresAt.getTime() <= Date.now()) return null;
  const lines = validateProposalLines(row.lines);
  const summary = proposalSummary(lines);
  if (row.subtotalCents !== summary.subtotalCents || row.lineCount !== lines.length ||
      row.pieces !== lines.reduce((sum,l) => sum+l.quantity,0)) return null;
  return {row, lines, summary, manualFreight: confirmedFreight(row)};
}

// Never accept prices, freight profiles or product descriptions from a public request.
// Checkout acquires the row lock inside the very transaction which creates the order.
export async function reviewProposal(token:string, items:{slug:string;quantity:number}[], subtotal:number, tx?:Prisma.TransactionClient) {
  if (!isProposalToken(token)) return null;
  if (tx) await tx.$queryRaw`SELECT "token" FROM "AssistedProposal" WHERE "token" = ${token} FOR UPDATE`;
  const result = await readProposal(token, tx);
  if (!result || (tx && !canUseProposal(result.row)) || !matchesProposal(result.summary,items,subtotal)) return null;
  const {lines, summary} = result;
  const slugs = lines.flatMap(l => l.productSlug ? [l.productSlug] : []);
  const products = slugs.length ? await (tx ?? prisma).product.findMany({
    where:{slug:{in:slugs}, active:true, deletedAt:null}, include:{skus:true, inventory:true}
  }) : [];
  const mapped = new Map(products.map(p=>[p.slug,p]));
  if (lines.some(l=> {
    if (!l.productSlug) return false;
    const product = mapped.get(l.productSlug);
    return !product || productWholesaleOrderQuantityLimit(product) < l.quantity;
  })) return null;
  const profiles: Profiles = Object.create(null);
  const orderLines = lines.map((line,i) => {
    const {slug, priceCents, packageCount, lineTotalCents} = summary.lines[i];
    const product = mapped.get(slug);
    const profile = {
      name: line.name, volume:line.volume ?? "", subcategory:line.subcategory ?? "",
      grams:line.weightGrams ?? null, pieces:line.packagePieces
    };
    profiles[slug]={...profile,version:createHash("sha256").update(JSON.stringify([slug,profile])).digest("hex")};
    return {
      productId:product?.id ?? null, productSkuId:null, productSlug:slug,
      productName:line.name, productBrand:line.brand, productSkuCode:line.code, productSkuName:null,
      productImage:line.image.startsWith("data:") || !line.image ? "/brand/rosagiro-avatar.webp" : line.image,
      quantity:line.quantity, packagePieces:line.packagePieces, packagePriceCents:line.packagePriceCents,
      unitPriceCents:priceCents, packageCount, lineTotalCents
    };
  });
  return {orderLines,profiles,manualFreight:result.manualFreight};
}
