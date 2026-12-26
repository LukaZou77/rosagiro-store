import assert from "node:assert/strict";
import test from "node:test";
import {
  ADMIN_LOCALE_COOKIE,
  adminLocaleLabel,
  createAdminTranslator,
  normalizeAdminLocale
} from "@/lib/admin-i18n";
import {
  adminPaymentStatusLabel,
  localizeLaunchSignal,
  localizePaymentCheck,
  localizeReadinessItem
} from "@/lib/admin-i18n-content";
import { buildLaunchReadinessSnapshot } from "@/lib/launch-readiness";
import { getPrelaunchSteps } from "@/lib/prelaunch-checklist";
import { formatAdminDateTime } from "@/lib/date-format";

test("normaliza o idioma do painel sem aceitar valores arbitrarios", () => {
  assert.equal(normalizeAdminLocale("zh-CN"), "zh-CN");
  assert.equal(normalizeAdminLocale("pt-BR"), "pt-BR");
  assert.equal(normalizeAdminLocale("en-US"), "pt-BR");
  assert.equal(normalizeAdminLocale(undefined), "pt-BR");
});

test("traduz apenas a interface administrativa selecionada", () => {
  assert.equal(createAdminTranslator("pt-BR")("Pedidos", "订单"), "Pedidos");
  assert.equal(createAdminTranslator("zh-CN")("Pedidos", "订单"), "订单");
  assert.equal(adminLocaleLabel("pt-BR"), "PT-BR");
  assert.equal(adminLocaleLabel("zh-CN"), "中文");
  assert.equal(ADMIN_LOCALE_COOKIE, "rosagiro_admin_locale");
});

test("traduz estados dinamicos do painel sem alterar a versao em portugues", () => {
  const signal = {
    key: "shipping-rates",
    group: "Logística",
    label: "Frete cobrado separadamente",
    status: "READY",
    severity: "low",
    message: "O checkout cobra somente os produtos; o frete é cobrado separadamente.",
    actionHref: "/admin/frete"
  };
  assert.equal(localizeLaunchSignal(signal, "pt-BR"), signal);
  assert.equal(localizeLaunchSignal(signal, "zh-CN").label, "运费单独收取");
  assert.equal(adminPaymentStatusLabel("WARNING", "simulated", "zh-CN"), "当前为模拟模式");
});

test("alinha os avisos de frete e o checklist à modalidade do checkout nos dois idiomas", () => {
  const item = { itemKey: "shipping-melhor-envio", group: "Logística", title: "Melhor Envio", description: "Frete separado" };
  const input = {
    env: { NODE_ENV: "test" as const }, profile: null, policyPageCount: 0, readinessDoneCount: 0, readinessTotalCount: 0,
    productQuality: {
      total: 0, readyCount: 0, reviewCount: 0, actionRequiredCount: 0, activeCount: 0, localUploadCount: 0,
      svgDemoCount: 0, defaultWeightCount: 0, wholesaleIssueCount: 0, issueCounts: [], items: []
    }
  };
  const shipping = (freightMode: "jt" | "unavailable" | "separate") =>
    buildLaunchReadinessSnapshot({ ...input, freightMode }).signals.find((entry) => entry.key === "shipping-rates");
  const signal = shipping("jt");
  const unavailable = shipping("unavailable");
  assert.ok(signal);
  assert.ok(unavailable);
  assert.equal(signal.status, "READY");
  assert.equal(unavailable.status, "ACTION_REQUIRED");
  assert.equal(shipping("separate")?.status, "READY");
  for (const locale of ["pt-BR", "zh-CN"] as const) {
    const manual = localizeReadinessItem(item, locale, "jt");
    const steps = getPrelaunchSteps(locale, "jt");
    assert.match(manual.title, /J&T/);
    assert.match(manual.description, locale === "pt-BR" ? /retirada.*transporte.*apenas dos produtos/ : /自提.*自行安排运输.*只收商品款/);
    assert.equal(steps.find((step) => step.index === 6)?.summary, manual.description);
    assert.match(localizeLaunchSignal(signal, locale).message, locale === "pt-BR" ? /frete entra no total/ : /计入订单总额/);
    assert.match(localizeLaunchSignal(unavailable, locale).label, locale === "pt-BR" ? /indisponível/ : /暂不可用/);
    assert.match(localizeReadinessItem(item, locale, "unavailable").description, locale === "pt-BR" ? /Restabeleça/ : /恢复结账/);
    assert.match(getPrelaunchSteps(locale, "separate")[5].summary, locale === "pt-BR" ? /frete separado/ : /运费另收/);
  }
});

test("traduz diagnostico e checklist administrativo por chaves estaveis", () => {
  const check = {
    key: "access-token",
    label: "Access token Mercado Pago",
    status: "READY",
    severity: "high",
    message: "Token existe no ambiente atual; valor não é exibido."
  };
  assert.equal(localizePaymentCheck(check, "mercado_pago_live", "zh-CN").label, "Mercado Pago 访问令牌");
  const item = {
    itemKey: "store-legal-identity",
    group: "Loja",
    title: "Dados legais da loja",
    description: "Descrição original"
  };
  assert.equal(localizeReadinessItem(item, "zh-CN").title, "店铺法定资料");
  assert.equal(localizeReadinessItem(item, "pt-BR"), item);
});

test("formata datas no idioma escolhido mantendo o fuso de Sao Paulo", () => {
  const date = new Date("2026-07-12T03:00:00.000Z");
  const portuguese = formatAdminDateTime(date, "Sem registro", "pt-BR");
  const chinese = formatAdminDateTime(date, "未记录", "zh-CN");
  assert.match(portuguese, /2026/);
  assert.match(chinese, /2026/);
  assert.notEqual(portuguese, chinese);
});
