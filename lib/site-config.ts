import { combinedFreightCopy } from "@/lib/freight-copy";
import { money } from "@/lib/money";

const whatsappPhone = "5511970792390";
export const wholesaleMinimumOrderCents = 50000;
export const wholesaleMinimumOrderLabel = money(wholesaleMinimumOrderCents).replace(/\u00a0/g, " ");
export const wholesaleMinimumOrderShortLabel = wholesaleMinimumOrderLabel.replace(/,00$/, "");

export const siteConfig = {
  name: "RosaGiro",
  tagline: "Atacado de cosméticos em São Paulo",
  description: `Cosméticos no atacado para lojistas e revendedores, com venda por embalagem fechada, pedido mínimo de ${wholesaleMinimumOrderLabel}, entrega no Brasil e atendimento pelo WhatsApp.`,
  defaultUrl: "http://localhost:3000",
  supportEmail: "rosagiroatacado@gmail.com",
  businessIdentity: {
    legalName: "Silluna Variedades LTDA",
    taxId: "62.288.085/0001-02",
    relationship: "A RosaGiro é operada por Silluna Variedades LTDA.",
    legalAddress: {
      streetAddress: "Rua Conselheiro Dantas, 408, Loja 2088",
      district: "Canindé",
      city: "São Paulo",
      state: "SP",
      postalCode: "03032-020",
      country: "BR"
    },
    operatingAddressLabel: "Endereço operacional",
    saoPauloLocationLabel: "Endereço cadastral da empresa"
  },
  pickupLocation: {
    name: "LA BELLA",
    streetAddress: "Rua Paula Sousa, 529, Box A01",
    postalCode: "01027-001",
    city: "São Paulo",
    state: "SP",
    country: "BR",
    note: "Retirada somente com agendamento e confirmação pelo WhatsApp. Aguarde a confirmação de que seu pedido está pronto antes de ir ao local."
  },
  brandAssets: {
    avatar: "/brand/rosagiro-avatar.webp",
    headerImage: "/brand/rosagiro-logo-header.webp",
    icon64: "/brand/rosagiro-icon-64.png",
    icon180: "/brand/rosagiro-icon-180.png",
    icon512: "/brand/rosagiro-icon-512.png",
    ogImage: "/brand/rosagiro-og.png"
  },
  whatsapp: {
    phone: whatsappPhone,
    displayNumber: "+55 11 97079-2390",
    baseHref: `https://wa.me/${whatsappPhone}`,
    label: "WhatsApp",
    serviceLabel: "Atendimento WhatsApp",
    productCta: "Consultar no WhatsApp",
    productSecondaryCta: "Tirar dúvida",
    cartCta: "Ajuda pelo WhatsApp",
    messages: {
      generalGreeting: "Oi, tudo bem? Vi a RosaGiro e gostaria de comprar cosméticos no atacado.",
      generalQuestion: "Pode me ajudar a ver os produtos em estoque e a melhor forma de entrega ou retirada?",
      productGreeting: "Oi, tudo bem? Vi este produto no site da RosaGiro e gostaria de consultar no atacado.",
      productQuestion: "Pode confirmar se tem em estoque e me orientar sobre condição para volume?",
      cartGreeting: "Oi, tudo bem? Montei uma lista no site da RosaGiro e gostaria de seguir com a compra no atacado.",
      cartQuestion: "Pode revisar disponibilidade e me orientar sobre entrega ou retirada?"
    }
  },
  marketplace: "Brasil",
  wholesale: {
    minimumOrderCents: wholesaleMinimumOrderCents,
    minimumOrderLabel: wholesaleMinimumOrderLabel,
    minimumOrderShortLabel: wholesaleMinimumOrderShortLabel,
    minimumOrderTitle: "Pedido mínimo",
    minimumOrderText: `Pedido mínimo ${wholesaleMinimumOrderLabel} para compras no atacado. Produtos vendidos somente na embalagem fechada original, sem escolha de cores.`,
    headerStrip: `PEDIDO MÍNIMO ${wholesaleMinimumOrderLabel} - EMBALAGEM FECHADA - ENTREGA PARA TODO O BRASIL`,
    storeTrust: "Dados comerciais, atendimento e políticas reunidos para uma compra mais segura.",
    nationalDeliveryLabel: "Entrega para todo o Brasil",
    nationalDeliveryText: combinedFreightCopy ? "Enviamos para todo o Brasil. Consulte o frete e o prazo pelo CEP no carrinho." : "Enviamos para todo o Brasil, com frete calculado e cobrado separadamente pelo atendimento.",
    nationalDeliveryNote: combinedFreightCopy ? "Quando houver cotação, o total do pedido inclui os produtos e o frete." : "O frete não faz parte do pagamento no site e só é cobrado separadamente após a aprovação do cliente.",
    deliveryModes: [
      combinedFreightCopy ? "Frete e prazo pelo CEP no carrinho" : "Frete calculado pelo atendimento e cobrado separadamente após sua aprovação",
      "Retirada local mediante confirmação",
      "Transportadora própria ou excursão sob consulta"
    ]
  },
  hero: {
    eyebrow: "Atacado de cosméticos em São Paulo",
    title: "Cosméticos no atacado para revenda",
    body: "Maquiagens, skincare, perfumes, produtos para cabelo e acessórios para abastecer sua loja.",
    primaryCta: "Ver catálogo"
  },
  homeSections: {
    categoriesEyebrow: "Categorias",
    categoriesTitle: "Entre rápido na prateleira certa",
    brandsEyebrow: "Multimarcas",
    brandsTitle: "Marcas para combinar em kits, vitrines e reposições.",
    featuredEyebrow: "No catálogo",
    featuredTitle: "Produtos com boa saída para testar pedidos"
  },
  homePromotions: {
    searchPlaceholder: "Buscar serum, batom, perfume, pincel...",
    stats: {
      productsLabel: "produtos ativos",
      categoriesLabel: "categorias de beleza",
      brandsLabel: "marcas no catálogo"
    },
    trustPoints: [
      "Embalagens fechadas, sem escolha de cores ou fracionamento",
      "Pix, cartão de crédito com parcelamento e transferência bancária"
    ],
    quickActions: [
      {
        label: "Ofertas",
        description: "Produtos selecionados, disponibilidade e oportunidades para revenda.",
        href: "/promocoes"
      },
      {
        label: "Menor preço",
        description: "Itens de menor preço para compras de oportunidade.",
        href: "/categoria/all?sort=price-asc"
      },
      {
        label: "Reposição",
        description: "Rosto, lábios, cabelos e corpo para completar prateleira.",
        href: "/categoria/all"
      },
      {
        label: "Revenda",
        description: "Combine produtos por rotina, marca e categoria.",
        href: "/categoria/rosto"
      }
    ],
    wholesaleBand: {
      eyebrow: "Compra com volume",
      title: "Monte seu pedido multimarcas",
      body: "Combine produtos de diferentes marcas em um só pedido. Confirme a disponibilidade com o atendimento antes de comprar.",
      primaryCta: "Ver todos os produtos",
      secondaryCta: "Falar no WhatsApp"
    },
    shelfNote: "Confira estoque e combinações pelo WhatsApp antes de fechar pedidos de reposição."
  },
  promotionsPage: {
    eyebrow: "Destaques",
    title: "Produtos em destaque para montar pedido de atacado com agilidade.",
    body: "Uma vitrine direta para encontrar itens de menor preço, campeões de venda e produtos em estoque para reposição.",
    primaryCta: "Ver destaques",
    secondaryCta: "Falar no WhatsApp",
    heroBadge: "Destaque multimarcas",
    dealShelfTitle: "Produtos em destaque",
    dealShelfBody: "Seleção de itens para reposição, giro de prateleira e composição de pedido no atacado.",
    emptyDealTitle: "Nenhum destaque ativo no momento.",
    emptyDealBody: "Novos produtos entram aqui quando forem selecionados para reposição ou giro de prateleira.",
    emptyStockTitle: "Nenhum produto nesta seleção.",
    emptyStockBody: "Novos itens de reposição aparecem aqui quando forem publicados no catálogo.",
    lowPriceTitle: "Menor preço para completar pedido",
    hotShelfTitle: "Mais procurados para revenda",
    stockShelfTitle: "Opções para reposição",
    shelfNote: "Os destaques usam campos atuais do produto: tags, marca, categoria e organização da vitrine.",
    signals: [
      `Pedido mínimo ${wholesaleMinimumOrderShortLabel}`,
      "Produtos selecionados para reposição",
      "Produtos multimarcas para revenda",
      "Entrega para todo o Brasil",
      "Pix, CEP e WhatsApp visíveis"
    ],
    tiles: [
      {
        label: "Preço direto",
        text: "A vitrine trabalha com preço real de atacado e leitura simples para compra."
      },
      {
        label: "Compra rápida",
        text: "Atalhos por menor preço, disponibilidade e oportunidade para montar carrinho."
      },
      {
        label: "Atacado local",
        text: combinedFreightCopy ? "Confira o frete e o prazo no carrinho. Para retirada, transportadora ou excursão, fale com a gente pelo WhatsApp." : "Pedido mínimo, entrega nacional, retirada, transportadora e excursão continuam visíveis; o frete é cobrado separadamente após a aprovação do cliente."
      }
    ]
  },
  productConversion: {
    priceLabel: "Preço unitário aproximado",
    minimumLabel: "Pedido mínimo",
    minimumNote: "Pode combinar produtos diferentes; cada item é vendido em embalagem fechada.",
    stockLabel: "Disponibilidade",
    freightLabel: "Entrega",
    freightText: combinedFreightCopy ? "Calcule o frete pelo CEP no carrinho" : "Frete calculado e pago separadamente",
    cardMinimumHint: `${wholesaleMinimumOrderShortLabel} mínimo`,
    detailPanelTitle: "Compra no atacado",
    detailPanelNote: "Confira o total e a quantidade da embalagem antes de comprar. O preço por unidade é uma referência; cores e variações seguem a composição original da embalagem.",
    bundlePrompt: "Quer comprar em volume? Envie este item pelo WhatsApp e informe sua cidade/UF.",
    wholesaleInfoEyebrow: "Compra para revenda",
    wholesaleInfoTitle: "Detalhes para atacado",
    wholesaleInfoNote: "Use estas informações para conferir embalagem fechada, lote e condição de atacado. Para volume maior, confirme validade/lote e entrega pelo WhatsApp.",
    unavailableCta: "Consultar disponibilidade",
    completionEyebrow: "Completar pedido",
    completionTitle: "Combine para fechar pedido mínimo",
    completionBody: "Sugestões com estoque para ajudar a montar uma lista de atacado mais completa.",
    completionReachedTitle: "Produtos para combinar",
    completionReachedBody: "Inclua itens de reposição ou revenda antes de finalizar.",
    completionAddCta: "Adicionar",
    completionAddedCta: "Adicionado",
    galleryRichHint: "Use a galeria para ver embalagem, textura, frente, verso e detalhes antes de montar sua lista.",
    galleryLeanHint: "Consulte fotos do lote, validade e embalagem pelo WhatsApp antes de comprar em volume.",
    deliveryTitle: "Entrega e atendimento",
    deliveryBody: combinedFreightCopy ? "Informe o CEP no carrinho para ver o frete, o prazo estimado e o total do pedido. Para retirada, transportadora ou excursão, consulte o atendimento." : "O checkout recebe somente o pagamento dos produtos. O frete é calculado pelo atendimento conforme o pacote real e cobrado separadamente após a aprovação do cliente; retirada, transportadora ou excursão continuam sob consulta."
  },
  mobilePurchase: {
    filterTitle: "Filtrar e ordenar",
    filterHint: "Ajuste busca, marca e prioridade.",
    productCta: "Adicionar ao pedido",
    productWhatsAppCta: "WhatsApp",
    checkoutBarLabel: "Total no site (produtos)",
    checkoutSubmit: "Finalizar"
  },
  checkout: {
    stepperLabel: "Etapas do checkout",
    completedLabel: "Completo",
    editCta: "Editar",
    nextCta: "Continuar",
    backCta: "Voltar",
    finalCta: "Ir para o pagamento",
    mobile: {
      editingLabel: "Preenchendo dados"
    },
    steps: {
      contact: {
        title: "Contato",
        summary: "Nome ou razão social, e-mail, WhatsApp e CPF ou CNPJ."
      },
      address: {
        title: "Endereço de entrega",
        summary: combinedFreightCopy ? "Informe o CEP e confira o frete antes de finalizar." : "Endereço completo para calcular o frete depois da compra."
      },
      payment: {
        title: "Pagamento",
        summary: "Pix ou cartão de crédito com parcelamento pelo Mercado Pago; transferência bancária com atendimento."
      }
    },
    validation: {
      name: "Informe seu nome ou razão social para continuar.",
      email: "Informe um e-mail válido.",
      phone: "Informe seu WhatsApp com DDD.",
      cep: "Informe um CEP com 8 dígitos.",
      state: "Escolha o estado.",
      city: "Informe a cidade.",
      street: "Informe a rua.",
      number: "Informe o número.",
      district: "Informe o bairro.",
      payment: "Escolha uma forma de pagamento.",
      freightSeparateAccepted: "Confirme que entendeu e concorda com a cobrança separada do frete."
    }
  }
};

const pickup = siteConfig.pickupLocation;
export const pickupAddressLine = `${pickup.streetAddress}, ${pickup.city} - ${pickup.state}`;

export const orderTrackingPath = "/acompanhar-pedido";

export const storefrontLinks = [
  { href: "/categoria/all", label: "Categorias" },
  { href: "/marcas", label: "Marcas" },
  { href: "/promocoes", label: "Ofertas" },
  { href: "/guias", label: "Guias" },
  { href: "/entrega", label: "Entrega" },
  { href: "/trocas-e-devolucoes", label: "Trocas" },
  { href: "/contato", label: "Contato" }
];

export const legalLinks = [
  { href: "/politica-de-privacidade", label: "Privacidade" },
  { href: "/termos-de-uso", label: "Termos" },
  { href: "/trocas-e-devolucoes", label: "Trocas e devoluções" },
  { href: "/entrega", label: "Entrega" }
];

export type InfoPageContent = {
  slug: string;
  href: string;
  eyebrow: string;
  title: string;
  description: string;
  sections: { title: string; body: string }[];
};

export const infoPages = {
  privacy: {
    slug: "politica-de-privacidade",
    href: "/politica-de-privacidade",
    eyebrow: "Política",
    title: "Política de privacidade",
    description: "Resumo editável sobre como a RosaGiro trata dados de contato, entrega e pedidos.",
    sections: [
      {
        title: "Dados coletados",
        body: "Ao adicionar produtos ou iniciar o checkout podemos solicitar nome e WhatsApp para atendimento e compra no atacado. No checkout também coletamos e-mail, CPF e endereço para criar o pedido e organizar a entrega."
      },
      {
        title: "Uso das informações",
        body: "Os dados são usados para atendimento via WhatsApp, organização de clientes, processamento de pedidos e validação operacional. A primeira versão não cria senha nem área pública de cliente."
      },
      {
        title: "Dados de navegação e métricas",
        body: "Para entender o uso da loja e melhorar o atendimento, registramos páginas visitadas, origem, tipo de dispositivo, localização aproximada e cliques de saída para o WhatsApp. O endereço IP não é armazenado: ele é transformado em identificador irreversível. Detalhes de navegação e cliques são mantidos por até 90 dias; registros diários pseudonimizados são mantidos por até 25 meses para comparações, e totais sem identificadores podem ser preservados para relatórios históricos. O rastreamento respeita sinais DNT e GPC."
      },
      {
        title: "Ajustes antes do lancamento",
        body: "Este texto deve ser mantido atualizado com os dados reais da empresa, canais de suporte e políticas LGPD aplicáveis."
      }
    ]
  },
  terms: {
    slug: "termos-de-uso",
    href: "/termos-de-uso",
    eyebrow: "Termos",
    title: "Termos de uso",
    description: "Condições iniciais para navegação, pedidos e uso da loja RosaGiro.",
    sections: [
      {
        title: "Uso da loja",
        body: "A RosaGiro organiza produtos multimarcas de beleza para compras no atacado, reposição e revenda, com atendimento de apoio pelo WhatsApp."
      },
      {
        title: "Catálogo e preços",
        body: "Produtos, marcas, estoque e preços podem variar. A confirmação final de disponibilidade e entrega pode ser feita pelo atendimento antes da conclusão da compra."
      },
      {
        title: "Contato",
        body: "Dúvidas comerciais, suporte e solicitações devem usar os canais oficiais exibidos na página de contato."
      }
    ]
  },
  returns: {
    slug: "trocas-e-devolucoes",
    href: "/trocas-e-devolucoes",
    eyebrow: "Pós-compra",
    title: "Trocas e devoluções",
    description: "Base editável para uma política clara de troca, arrependimento e produtos avariados.",
    sections: [
      {
        title: "Prazo de arrependimento",
        body: "Reserve este bloco para a regra final de arrependimento em compras online, incluindo prazos, canais e condições do produto."
      },
      {
        title: "Produto com avaria",
        body: "Oriente o cliente a guardar embalagem, nota e fotos do item. A regra final deve definir como o atendimento aprova troca ou reembolso."
      },
      {
        title: "Itens de beleza",
        body: "Por higiene e segurança, produtos abertos podem ter condições específicas. Ajuste esta política antes de operar vendas reais."
      }
    ]
  },
  shipping: {
    slug: "entrega",
    href: "/entrega",
    eyebrow: "Entrega",
    title: "Entrega e frete",
    description: combinedFreightCopy ? "Consulte o frete e o prazo pelo CEP no carrinho e veja como combinar a retirada." : "Informações sobre entrega nacional e cobrança separada do frete para pedidos no Brasil.",
    sections: [
      {
        title: "Modalidades",
        body: combinedFreightCopy ? "Enviamos para todo o Brasil. Para combinar retirada, transportadora ou excursão, fale com a gente pelo WhatsApp antes de finalizar o pedido." : "Enviamos para todo o Brasil. O checkout coleta o endereço, mas recebe somente o pagamento dos produtos; o frete é calculado e cobrado separadamente pelo atendimento. Retirada local, transportadora e excursão continuam sob consulta pelo WhatsApp."
      },
      {
        title: "Cálculo e cobrança do frete",
        body: combinedFreightCopy ? "Informe seu CEP no carrinho. Quando houver cotação, você verá o frete e o total a pagar pelos produtos e pela entrega. O frete não conta para o pedido mínimo." : "Após a compra, o atendimento calcula o frete conforme o peso e as dimensões reais do pacote. O valor é informado ao cliente e cobrado fora do site somente depois de sua aprovação."
      },
      {
        title: "Cobertura e prazo",
        body: combinedFreightCopy ? "O valor e o prazo estimado dependem do CEP e dos itens do pedido. Se mudar o endereço ou o carrinho, confira a nova cotação. Se ela não aparecer, fale com a gente pelo WhatsApp." : "Cobertura, prazo e valor dependem do CEP, do peso, das dimensões e dos serviços disponíveis. O envio só é contratado depois que o cliente aprova o frete calculado pelo atendimento."
      }
    ]
  },
  contact: {
    slug: "contato",
    href: "/contato",
    eyebrow: "Atendimento",
    title: "Contato",
    description: "Canais para atendimento, dúvidas sobre estoque, pedidos e compras no atacado.",
    sections: [
      {
        title: "E-mail",
        body: "Use rosagiroatacado@gmail.com para suporte, dúvidas de pedido e contato comercial."
      },
      {
        title: "WhatsApp",
        body: "O WhatsApp é o canal principal para confirmar estoque, montar lista de compra, combinar retirada ou tirar dúvidas de entrega."
      },
      {
        title: "Compra no atacado",
        body: "Informe sua cidade/UF e se a compra é para revenda, reposição ou uso profissional para receber uma orientação mais rápida."
      }
    ]
  }
} satisfies Record<string, InfoPageContent>;

export const allInfoPages = Object.values(infoPages);

export function siteUrl(path = "") {
  const base = process.env.NEXT_PUBLIC_SITE_URL || siteConfig.defaultUrl;
  return new URL(path, base).toString();
}
