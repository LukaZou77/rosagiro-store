BEGIN;

-- Repair only historical confirmed winner payments whose saved live response
-- proves a partial refund. No Order/Payment row or existing issue is rewritten.
-- updatedAt is the saved observation time, not a claimed bank-credit/refund date.
WITH evidence AS (
  SELECT payment."orderId", payment."providerPaymentId", payment."updatedAt",
    orders."totalCents", payment."amountCents", payment."providerPayload" AS payload,
    CASE WHEN jsonb_typeof(payment."providerPayload" -> 'transaction_amount') = 'number'
      THEN (payment."providerPayload" ->> 'transaction_amount')::numeric END AS amount,
    CASE WHEN jsonb_typeof(payment."providerPayload" -> 'transaction_amount_refunded') = 'number'
      THEN (payment."providerPayload" ->> 'transaction_amount_refunded')::numeric END AS refunded,
    CASE WHEN jsonb_typeof(payment."providerPayload" -> 'id') = 'number'
      THEN (payment."providerPayload" ->> 'id')::numeric END AS numeric_id
  FROM "Payment" AS payment
  JOIN "Order" AS orders ON orders."id" = payment."orderId"
  WHERE payment."provider" = 'MERCADO_PAGO'
    AND payment."status" = 'PAID' AND payment."paidAt" IS NOT NULL
    AND payment."providerStatus" = 'approved' AND payment."syncError" IS NULL
    AND payment."updatedAt" >= payment."createdAt"
    AND payment."updatedAt" >= payment."paidAt"
    AND payment."updatedAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
    AND orders."orderNumber" ~ '^RG-[A-Z0-9-]{1,60}$'
    AND payment."providerPaymentId" ~ '^[1-9][0-9]{0,29}$'
    AND jsonb_typeof(payment."providerPayload") = 'object'
    AND jsonb_typeof(payment."providerPayload" -> 'id') IN ('string', 'number')
    AND payment."providerPayload" ->> 'id' = payment."providerPaymentId"
    AND payment."providerPayload" -> 'external_reference' = to_jsonb(orders."orderNumber")
    AND payment."providerPayload" -> 'currency_id' = '"BRL"'::jsonb
    AND payment."providerPayload" -> 'live_mode' = 'true'::jsonb
    AND payment."providerPayload" -> 'status' = '"approved"'::jsonb
    AND payment."providerPayload" -> 'status_detail' = '"partially_refunded"'::jsonb
), verified AS (
  SELECT * FROM evidence
  WHERE (jsonb_typeof(payload -> 'id') = 'string' OR numeric_id <= 9007199254740991)
    AND "totalCents" > 0 AND "amountCents" = "totalCents"
    AND amount * 100 = "totalCents"
    AND refunded > 0 AND refunded < amount
    AND refunded * 100 = trunc(refunded * 100)
    AND CASE WHEN jsonb_typeof(payload -> 'refunds') = 'array'
      THEN jsonb_array_length(payload -> 'refunds') > 0 ELSE false END
)
INSERT INTO "PaymentReviewIssue" (
  "id", "orderId", "kind", "providerPaymentId", "providerStatus",
  "expectedCents", "observedCents", "firstSeenAt", "lastSeenAt"
)
SELECT 'legacy-partial-refund-' || md5(verified."orderId" || ':' || verified."providerPaymentId"),
  verified."orderId", 'PAYMENT_DISPUTE', verified."providerPaymentId", 'approved',
  verified."totalCents", verified."totalCents", verified."updatedAt", verified."updatedAt"
FROM verified
WHERE NOT EXISTS (
  SELECT 1 FROM "PaymentReviewIssue" AS issue
  WHERE issue."orderId" = verified."orderId" AND issue."kind" = 'PAYMENT_DISPUTE'
    AND issue."providerPaymentId" = verified."providerPaymentId"
)
ON CONFLICT ("orderId", "kind", "providerPaymentId") DO NOTHING;

COMMIT;
