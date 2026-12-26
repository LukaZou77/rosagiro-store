import assert from "node:assert/strict";
import test from "node:test";
import { combinedFreightCopy, publicShippingNote, separateDeliveryCopy } from "./freight-copy";
import { publicDeliveryPage, publicFreightGuide, shippingGuideSlug } from "./freight-public-content";
import { procurementGuideArticles } from "./procurement-guide-content";
import { infoPages, siteConfig } from "./site-config";
import { separateFreightNotice } from "./freight-policy";

const previousNote = "Enviamos para todo o Brasil com cotação por CEP. Algumas regiões podem exigir confirmação de cobertura, prazo, seguro ou taxa adicional pelo WhatsApp.";

test("retira a antiga cobrança do cadastro e do SEO sem perder orientações adicionais", () => {
  const extra = "Consulte a política de trocas e devoluções.";
  const saved = separateFreightNotice + "\n" + extra;
  const source = { ...infoPages.shipping, description: "Entrega para todo o Brasil. O pagamento no site inclui somente os produtos; o frete é calculado e cobrado separadamente após sua aprovação.",
    sections: [{title: "Frete calculado e cobrado separadamente", body:separateFreightNotice}, { title:"Trocas", body:extra }] };
  const result = publicDeliveryPage(source);
  assert.equal(publicShippingNote(saved), combinedFreightCopy ? extra : saved);
  assert.equal(result.description, combinedFreightCopy ? infoPages.shipping.description : source.description);
  assert.ok(result.sections.some(s => s.body === extra));
  assert.equal(result.sections.some(s => s.body === separateFreightNotice), !combinedFreightCopy);
  assert.deepEqual(publicDeliveryPage(result), result);
});
const custom = { title: "Modalidades", body: "Na retirada, a loja cobra somente os produtos. Traga o número do pedido." };
const storedPage = {
  ...infoPages.shipping,
  title: "Entrega da RosaGiro",
  description: "Horários de retirada e instruções para receber o pedido.",
  sections: [
    { title: "Cotacao por CEP", body: "O checkout consulta a Melhor Envio em tempo real, com origem em Sao Paulo, e inclui o frete escolhido no total antes do pagamento." },
    { title: "Confirmação de cobertura", body: "Algumas regiões podem exigir confirmação de cobertura, prazo, seguro, imposto ou taxa adicional pelo WhatsApp antes do envio." },
    custom
  ]
};

test("exibe as condições atuais sem perder detalhes da loja ou duplicar seções", () => {
  const page = publicDeliveryPage(storedPage);
  assert.equal(page.title, storedPage.title);
  assert.equal(page.description, storedPage.description);
  assert.ok(page.sections.includes(custom));
  assert.deepEqual(publicDeliveryPage(page), page);
  assert.equal(publicShippingNote(custom.body), custom.body);
  if (!combinedFreightCopy) {
    assert.deepEqual(page, storedPage);
    assert.equal(publicShippingNote(previousNote), previousNote);
    return;
  }
  assert.equal(publicShippingNote(previousNote), "");
  const text = page.sections.map(section => section.body).join(" ");
  assert.doesNotMatch(text, /Melhor Envio|taxa adicional|antes de finalizar o pedido/);
  assert.match(text, /J&T.*produtos e o frete juntos no site/);
  assert.match(text, /transporte por sua conta.*só os produtos.*pague o frete diretamente/);
  assert.match(text, /Depois de comprar.*WhatsApp.*antes da retirada/);
  assert.match(siteConfig.wholesale.nationalDeliveryNote, /J&T.*produtos e o frete juntos/);
});

test("substitui apenas o modelo de frete antigo em /entrega", () => {
  const legacy = {
    ...storedPage,
    description: separateDeliveryCopy.description,
    sections: [{ title: "Modalidades", body: separateDeliveryCopy.methods }]
  };
  assert.deepEqual(publicDeliveryPage(legacy), combinedFreightCopy
    ? { ...infoPages.shipping, title: legacy.title }
    : legacy);
  const edited = { ...storedPage, sections: [custom] };
  assert.deepEqual(publicDeliveryPage(edited), edited);
});

test("o guia explica quem recebe o frete e preserva a orientação de retirada", () => {
  const guide = procurementGuideArticles.find(article => article.slug === shippingGuideSlug)!;
  const page = publicFreightGuide(guide);
  if (!combinedFreightCopy) {
    assert.deepEqual(page, guide);
    return;
  }
  assert.match(page.body, /J&T Express.*produtos e o frete juntos/);
  assert.match(page.body, /pague o frete diretamente/);
  assert.match(page.body, /A retirada pode ser feita na LA BELLA/);
  assert.doesNotMatch(page.body, /cobrança separada|fora do site/);
  assert.deepEqual(publicFreightGuide(page), page);
});
