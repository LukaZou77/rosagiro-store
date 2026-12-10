export const shoppingStages = {
  search_match: ["Busca com resultado", "搜索有结果"],
  search_empty: ["Busca sem resultado", "搜索无结果"],
  add_identification_open: ["Identificação aberta para adicionar", "加购时打开身份填写窗口"],
  add_identification_complete: ["Identificação concluída para adicionar", "加购时完成身份填写"],
  cart_add: ["Produto adicionado", "已添加商品"],
  checkout_open: ["Checkout com carrinho válido", "有效购物车进入结账"],
  checkout_after_add: ["Checkout após adicionar nesta sessão", "同一会话加购后进入结账"],
  address_incomplete: ["Endereço incompleto ou inválido", "地址未填全或格式有误"],
  cep_not_found: ["CEP não encontrado", "未查到 CEP"],
  cep_unavailable: ["Consulta de CEP indisponível", "CEP 查询失败或超时"],
  payment_ready: ["Pagamento disponível no Mercado Pago", "可以前往 Mercado Pago 付款"],
  payment_init_pending: ["Pedido salvo com pagamento pendente de inicialização", "已建单，支付初始化待确认"],
  recovery_requested: ["Verificação do WhatsApp solicitada", "发起 WhatsApp 查单验证"],
  recovered_order_open: ["Pedido recuperado e aberto", "成功找回并打开订单"],
  order_help_click: ["Clique para falar com o atendimento sobre o pedido", "点击订单客服入口"]
} as const;

export type ShoppingStage = keyof typeof shoppingStages;

export function isShoppingStage(value: unknown): value is ShoppingStage {
  return typeof value === "string" && Object.hasOwn(shoppingStages, value);
}
