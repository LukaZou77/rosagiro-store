"use client";

import { useActionState, useId, useState } from "react";
import { useAdminLanguage } from "@/components/AdminLanguageProvider";
import styles from "@/app/admin/ofertas/offers.module.css";
import { parsePromotionPackagePrice, type adminPromotionIneligibleReason, type PromotionSaveState } from "@/lib/admin-promotion";
import { money } from "@/lib/money";
import { formatPlainBrl } from "@/lib/product-price-adjustment";
import { resolveProductPromotionPricing } from "@/lib/product-promotion";
import { wholesaleReferenceUnitPriceCents } from "@/lib/wholesale-order";

type AdminPromotionFormProps = {
  action: (previous: PromotionSaveState | null, formData: FormData) => Promise<PromotionSaveState>;
  updatedAt: string;
  promotionEnabled: boolean;
  promotionPackagePriceCents: number | null;
  regularPackagePriceCents: number | null;
  packagePieces: number | null;
  ineligible: ReturnType<typeof adminPromotionIneligibleReason>;
};

export function AdminPromotionForm({
  action,
  updatedAt,
  promotionEnabled,
  promotionPackagePriceCents,
  regularPackagePriceCents,
  packagePieces,
  ineligible
}: AdminPromotionFormProps) {
  const { t } = useAdminLanguage();
  const feedbackId = useId();
  const [initialVersion] = useState(updatedAt);
  const [enabled, setEnabled] = useState(promotionEnabled);
  const [price, setPrice] = useState(promotionPackagePriceCents === null ? "" : formatPlainBrl(promotionPackagePriceCents));
  const [state, submit, pending] = useActionState<PromotionSaveState | null, FormData>(async (previous, formData) => {
    const result = await action(previous, formData);
    if (result.status === "saved" || result.status === "paused") {
      setEnabled(result.status === "saved");
      setPrice(result.promotionPackagePriceCents == null ? "" : formatPlainBrl(result.promotionPackagePriceCents));
    }
    return result;
  }, null);

  const copy = {
    hidden: t("Produto oculto no catálogo.", "商品已隐藏。"),
    consultation: t("Este produto está sob consulta.", "此商品需要先咨询。"),
    package: t("Defina o preço e a quantidade da embalagem no cadastro do produto.", "请先在商品资料中设置包价和包装件数。"),
    invalidPrice: t("Informe um preço válido acima de zero, como 95,90.", "请输入大于零的有效价格，例如 95,90。"),
    notDiscounted: t("O preço promocional precisa ser menor que o preço normal da embalagem.", "特价必须低于常规包价。"),
    stale: t("Os dados do produto mudaram. Recarregue esta página e confira os dados antes de salvar.", "商品资料已更新。请刷新页面，核对资料后再保存。"),
    unavailable: t("Este produto foi movido para a lixeira ou removido.", "商品已移入回收站或被移除。"),
    failed: t("Não foi possível salvar a oferta. Tente novamente.", "保存失败，请重试。"),
    saved: t("Oferta salva.", "特价已保存。"),
    paused: t("Oferta pausada. O último preço promocional ficou salvo.", "促销已暂停，上次的特价已保留。")
  };
  const preview = enabled && !ineligible
    ? resolveProductPromotionPricing(parsePromotionPackagePrice(price), regularPackagePriceCents)
    : null;
  const priceError = state?.status === "invalidPrice" || state?.status === "notDiscounted";
  const success = state?.status === "saved" || state?.status === "paused";
  const statusText = !pending && state ? copy[state.status] : "";
  const canSave = !ineligible || (promotionEnabled && !enabled);

  return (
    <form className={styles.form} action={submit} aria-busy={pending}>
      <input type="hidden" name="updatedAt" value={state?.updatedAt || initialVersion} />
      <fieldset disabled={pending}>
        <label className={styles.checkbox}>
          <input
            type="checkbox"
            name="promotionEnabled"
            checked={enabled}
            disabled={Boolean(ineligible) && !enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          {t("Selecionar para oferta", "参与特价促销")}
        </label>
        {ineligible ? <p className={styles.ineligible}>{copy[ineligible]}</p> : null}
        <div className={styles.priceControls}>
          <label className={styles.control}>
            {t("Preço promocional por embalagem (R$)", "整包装特价（R$）")}
            <input
              name="promotionPackagePrice"
              inputMode="decimal"
              value={price}
              maxLength={32}
              placeholder="95,90"
              disabled={!enabled || Boolean(ineligible)}
              aria-invalid={priceError || undefined}
              aria-describedby={priceError ? feedbackId : undefined}
              onChange={(event) => setPrice(event.target.value)}
            />
          </label>
          <button className="button primary" type="submit" disabled={!canSave}>
            {pending ? t("Salvando…", "正在保存…") : t("Salvar", "保存")}
          </button>
        </div>
      </fieldset>

      {preview && packagePieces ? (
        <p className={styles.preview}>
          {t(
            `Aprox. ${money(wholesaleReferenceUnitPriceCents(preview.promotionPackagePriceCents, packagePieces))}/un. · Economia de ${money(preview.regularPackagePriceCents - preview.promotionPackagePriceCents)} por embalagem`,
            `参考单价约 ${money(wholesaleReferenceUnitPriceCents(preview.promotionPackagePriceCents, packagePieces))} · 每包省 ${money(preview.regularPackagePriceCents - preview.promotionPackagePriceCents)}`
          )}
        </p>
      ) : null}
      {statusText ? (
        <p id={feedbackId} className={success ? styles.saved : styles.error} role={success ? "status" : "alert"}>
          {statusText}
        </p>
      ) : null}
    </form>
  );
}
