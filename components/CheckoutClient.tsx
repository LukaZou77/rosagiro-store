"use client";

import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type FocusEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { JtDelivery, JtDeliverySupport, savedDeliveryCep, useDeliveryCep, useJtRate } from "./JtDelivery";
import { DeliveryChoice, useDeliveryMode, chooseDelivery, deliveryName, savedDeliveryMode } from "./DeliveryChoice";
import { AssistedTransfer } from "@/components/AssistedTransfer";
import { cartLineKey, readCart, recordPackages, useCart, writeCart, type CartLine } from "@/components/CartCount";
import { checking, useChecking } from "@/components/PendingAdditions";
import { CartCompletionRecommendations } from "@/components/CartCompletionRecommendations";
import { CopyOrderNumber } from "@/components/CopyOrderNumber";
import { useCustomerSession } from "@/components/CustomerSession";
import { MercadoPagoPaymentRecovery } from "@/components/MercadoPagoPaymentRecovery";
import { MinimumOrderNotice } from "@/components/MinimumOrderNotice";
import { StoreTrustSignals } from "@/components/StoreTrustSignals";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { useWhatsAppPhone } from "@/components/WhatsAppProvider";
import { invalidBrazilianDocumentMessage, parseBrazilianDocument } from "@/lib/brazilian-document";
import type { CartSummary } from "@/lib/cart-summary";
import { postCartReview } from "@/lib/jt-client-summary";
import type { EarlyQuote } from "@/lib/early-cart";
import { isStoreSalesLot } from "@/lib/store-sales-lot";
import {
  cartAfterCheckout, cartRecoveryStore, getServerCheckoutRecovery, proposalRecoveryStore,
  submitCheckoutAttempt, type CheckoutAttempt
} from "@/lib/checkout-attempt-client";
import { CheckoutInProgress } from "@/lib/checkout-browser-store";
import { cepDigits, formatCep, lookupCep } from "@/lib/cep";
import { cleanCustomerName, normalizeBrazilWhatsapp } from "@/lib/customer-session";
import { money } from "@/lib/money";
import { checkoutPaymentActionHeader, checkoutPaymentProviderHeader, checkoutPaymentStatusHeader, paymentMethodsForCheckout, type PaymentMethodValue } from "@/lib/payments";
import { separateFreightNotice, type DeliveryMode } from "@/lib/freight-policy";
import { orderTrackingPath, siteConfig } from "@/lib/site-config";
import { buildCartWhatsAppHref, buildGeneralWhatsAppHref, buildWhatsAppBaseHref } from "@/lib/whatsapp";
import { checkoutPriceChangedNotice } from "@/lib/wholesale-order";
import { readAttribution } from "@/lib/commerce-analytics";
import { trackShoppingStage } from "@/lib/shopping-journey-client";

const states = ["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"];
const manualCepMessage = "Preencha manualmente se o CEP não trouxer todos os dados.";
const completeCepMessage = "Digite os 8 números do CEP para buscar o endereço.";
const addressSearchPrompt = "Digite rua, bairro ou cidade para buscar sugestões.";
const addressLookupPendingMessage = "Aguarde a consulta do endereço para continuar.";
const checkoutStepOrder = ["contact", "address", "payment"] as const;
const summaryUnavailableMessage = "Não foi possível carregar o resumo do pedido.";
const recoveryUnavailableMessage = "Não foi possível guardar a recuperação do pedido neste navegador. Abra a loja no Chrome ou Safari atualizado ou fale com o atendimento.";
const checkoutInProgressMessage = "Já estamos conferindo este pedido em outra aba. Aguarde um instante.";
const recoveryVerificationUnavailableMessage = "Não foi possível verificar o pedido neste navegador. Fale com o atendimento antes de enviar outro pedido.";
const paymentStatusMessages = new Map([
  ["PENDING", "Aguardando pagamento."],
  ["PAID", "Pagamento confirmado."],
  ["CANCELED", "Pedido cancelado."],
]);
const checkoutEditingFieldSelector = 'input:not([type="checkbox"]):not([type="radio"]), select, textarea';
const checkoutMobileMedia = "(max-width: 959px)";
const checkoutKeyboardInset = 120;

type CheckoutStep = (typeof checkoutStepOrder)[number];
type ContactField = "name" | "phone" | "email" | "cpf";

type CepStatus = "idle" | "loading" | "success" | "not-found" | "error";
type AddressSearchStatus = "idle" | "loading" | "success" | "empty" | "disabled" | "error";

type AddressState = {
  cep: string;
  state: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
};

const emptyAddress: AddressState = { cep: "", state: "", street: "", number: "", complement: "", district: "", city: "" };
const emptyContact = { name: "", phone: "", email: "", cpf: "" };

type CepAutofillField = "state" | "street" | "district" | "city";
type CepLookupRequest = { digits: string; editedFields: Set<CepAutofillField> };

type AddressSuggestion = {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
};

type AddressAutocompleteResponse = {
  status: "OK" | "DISABLED" | "ERROR";
  suggestions: AddressSuggestion[];
  message?: string;
};

type AddressDetailsResponse = {
  status: "OK" | "DISABLED" | "ERROR";
  formattedAddress?: string;
  address?: Partial<AddressState>;
  message?: string;
};

function makeAddressSessionToken() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function addressSearchReadiness(value: string, address: Pick<AddressState, "state" | "city">) {
  if (value.trim().length < 3) return "Digite pelo menos 3 caracteres para buscar sugestões.";
  if (!address.state || address.city.trim().length < 3) return "Informe UF e cidade para buscar por rua.";
  return "";
}

function emailLooksValid(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function stepIndex(step: CheckoutStep) {
  return checkoutStepOrder.indexOf(step);
}

type CheckoutOptions = {
  trustSignals: string[];
  testPayments: boolean;
  jtEnabled?: boolean;
  previewOnly?: boolean;
  allowCreditCard?: boolean;
};

type Proposal = { token: string; summary: CartSummary; onBack: () => void; freightConfirmed?: boolean; freightExpired?: boolean };
type RecoveryOnly = { token: string; fallback: ReactNode; summary?: never };

export function CheckoutClient({ proposal, ...options }: CheckoutOptions & { proposal?: Proposal }) {
  return proposal
    ? <ProposalCheckout key={proposal.token} {...options} proposal={proposal} />
    : <CartCheckout {...options} />;
}

function CartCheckout(options: CheckoutOptions) {
  const cart = useCart();
  const checkingAdd = useChecking();
  const mode = useDeliveryMode(!!options.jtEnabled);
  return <CheckoutForm {...options} cart={cart} checkingAdd={checkingAdd} mode={mode}
    chooseDelivery={chooseDelivery} recoveryStore={cartRecoveryStore} />;
}

// A consumed link may have lost its first response. Only the browser holding
// the matching recovery record can verify that order, never start a new one.
export function ProposalCheckoutRecovery({ token, fallback, ...options }: CheckoutOptions & RecoveryOnly) {
  return <ProposalCheckout key={token} {...options} proposal={{ token, fallback }} />;
}

function ProposalCheckout({ proposal, ...options }: CheckoutOptions & { proposal: Proposal | RecoveryOnly }) {
  const [store, setStore] = useState<typeof cartRecoveryStore | null>();
  const [mode, setMode] = useState<DeliveryMode>("JT");
  const cart = useMemo(() => proposal.summary?.lines.map(({ slug, quantity }) => ({ slug, quantity })) ?? [], [proposal.summary]);
  useEffect(() => {
    let active = true;
    void proposalRecoveryStore(proposal.token).then(
      next => { if (active) setStore(next); },
      () => { if (active) setStore(null); }
    );
    return () => { active = false; };
  }, [proposal.token]);
  if (store === undefined) return <p role="status">Verificando seu pedido…</p>;
  if (!store) return "fallback" in proposal ? proposal.fallback : (
    <section className="checkout-shell empty-checkout-shell">
      <div className="cart-panel empty-checkout-card">
        <p role="alert">{recoveryUnavailableMessage}</p>
        <button type="button" className="button secondary" onClick={proposal.onBack}>Voltar aos produtos</button>
      </div>
    </section>
  );
  return <CheckoutForm {...options} proposal={proposal} cart={cart} checkingAdd={false}
    mode={mode} chooseDelivery={setMode} recoveryStore={store} />;
}

function CheckoutForm({
  trustSignals, jtEnabled = false, allowCreditCard = true, previewOnly: proposalPreview,
  cart, checkingAdd, mode, chooseDelivery, recoveryStore, proposal
}: CheckoutOptions & {
  cart: CartLine[];
  checkingAdd: boolean;
  mode: DeliveryMode;
  chooseDelivery: (mode: DeliveryMode) => void;
  recoveryStore: typeof cartRecoveryStore;
  proposal?: Proposal | RecoveryOnly;
}) {
  const {
    getCheckoutRecovery, subscribeCheckoutRecovery, saveCheckoutRecovery, clearCheckoutRecovery,
    confirmCheckoutRecovery, startSharedCheckoutAttempt, withCheckoutRecoveryLock, checkoutRecoveryRequest
  } = recoveryStore;
  const whatsappPhone = useWhatsAppPhone();
  const cartKey = useMemo(() => JSON.stringify(cart), [cart]);
  const { customer, requireCustomerSession } = useCustomerSession();
  const testPayments = false;
  const previewOnly = Boolean(proposal && proposalPreview);
  const [contact, setContact] = useState(emptyContact);
  const [contactTouched, setContactTouched] = useState({ name: false, phone: false });
  const [activeStep, setActiveStep] = useState<CheckoutStep>("contact");
  const [stepError, setStepError] = useState<{ message: string; fieldName?: string } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodValue | "">("PIX");
  const [freightSeparateAccepted, setFreightSeparateAccepted] = useState(false);
  const [address, setAddress] = useState(() => emptyAddress);
  // Keep delivery and billing drafts separate and in memory for this checkout only.
  const drafts = useRef<{ delivery?: AddressState; billing?: AddressState }>({});
  const [cepLookup, setCepLookup] = useState<CepLookupRequest | null>(null);
  const [cepStatus, setCepStatus] = useState<CepStatus>("idle");
  const [cepMessage, setCepMessage] = useState(manualCepMessage);
  const [addressSearch, setAddressSearch] = useState("");
  const [addressSuggestions, setAddressSuggestions] = useState<AddressSuggestion[]>([]);
  const [addressSearchStatus, setAddressSearchStatus] = useState<AddressSearchStatus>("idle");
  const [addressSearchMessage, setAddressSearchMessage] = useState(addressSearchPrompt);
  const [loadingAddressDetails, setLoadingAddressDetails] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [mobileFieldFocused, setMobileFieldFocused] = useState(false);
  const [mobileKeyboardOpen, setMobileKeyboardOpen] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [openingPaymentFor, setOpeningPaymentFor] = useState("");
  const [paymentPendingMessage, setPaymentPendingMessage] = useState("");
  const [paymentState, setPaymentState] = useState<{
    href: string;
    status: string;
    mercadoPago: boolean;
    assistedTransfer: boolean;
    paymentHoldVersion: number;
  } | null>(null);
  const [cartCleanupFailed, setCartCleanupFailed] = useState(false);
  const { recovery, persisted: recoveryPersisted, ready: recoveryReady } = useSyncExternalStore(
    subscribeCheckoutRecovery, getCheckoutRecovery, getServerCheckoutRecovery
  );
  const [summaryState, setSummaryState] = useState<{ key: string; data: CartSummary } | null>(null);
  const [summaryError, setSummaryError] = useState<{ key: string; message: string } | null>(null);
  const [summaryRetry, setSummaryRetry] = useState(0);
  const summaryRate = useRef<EarlyQuote | null>(null);
  const addressSessionToken = useRef(makeAddressSessionToken());
  const formRef = useRef<HTMLFormElement>(null);
  const recoveryHeadingRef = useRef<HTMLHeadingElement>(null);
  const submittingRef = useRef(false);
  const composingRef = useRef(false);
  const compositionEnterRef = useRef(false);
  const currentCepDigits = useRef(cepDigits(address.cep));
  const currentCepLookup = useRef<CepLookupRequest | null>(null);
  const restoreCep = useCallback((cep: string) => {
    if (!jtEnabled || savedDeliveryMode() !== "JT" || currentCepDigits.current || getCheckoutRecovery().recovery) return;
    const digits = cepDigits(cep);
    currentCepDigits.current = digits;
    if (digits.length === 8) {
      const pending: CepLookupRequest = {digits, editedFields:new Set()};
      currentCepLookup.current = pending;
      setCepLookup(pending);
      setCepStatus("loading");
      setCepMessage("Buscando CEP...");
    }
    setAddress(current => current.cep ? current : { ...current, cep });
  }, [jtEnabled, getCheckoutRecovery]);
  const delivery = useDeliveryCep(restoreCep, !proposal);
  const addressAutocompleteController = useRef<AbortController | null>(null);
  const addressDetailsController = useRef<AbortController | null>(null);
  const selectedAddressSearch = useRef("");
  const recoveryStatus = recovery?.status;
  const confirmedOrder = recovery?.status === "confirmed" ? recovery.order : null;
  const orderHref = confirmedOrder ? `/pedido/${encodeURIComponent(confirmedOrder.orderNumber)}` : "";
  const paymentHref = orderHref ? `${orderHref}/pagamento` : "";
  const savedPaymentState = paymentState?.href === paymentHref ? paymentState : null;
  const paymentStatus = savedPaymentState?.status || "";
  const mercadoPagoPayment = savedPaymentState?.mercadoPago ?? confirmedOrder?.externalRedirect;
  const localSimulation = false;
  const simulationPath = confirmedOrder ? `/pagamento-simulado/${confirmedOrder.orderNumber}` : "";
  // A recovered order may only carry its receipt path. Offer the local test screen
  // after the existing, authenticated HEAD request confirms it is still pending.
  const localPaymentHref = confirmedOrder?.redirectTo === simulationPath || (localSimulation && paymentStatus === "PENDING")
    ? simulationPath : "";
  const canRetryCheckout = recovery?.status === "resume" || (recovery?.status === "pending" && !recovery.conflict &&
    (!localSimulation || recovery.shared === true));
  const openingPayment = openingPaymentFor === confirmedOrder?.orderNumber;

  useEffect(() => {
    if (!openingPayment) return;
    // If navigation is blocked or the browser restores this page, resume the saved order.
    const showReceipt = () => setOpeningPaymentFor("");
    const timer = window.setTimeout(showReceipt, 8_000);
    window.addEventListener("pageshow", showReceipt);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", showReceipt);
    };
  }, [openingPayment]);

  useEffect(() => {
    if (recoveryStatus) recoveryHeadingRef.current?.focus();
  }, [recoveryStatus, canRetryCheckout]);

  useEffect(() => {
    if (!paymentHref || openingPayment) return;
    let controller: AbortController;

    function refreshPaymentStatus() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;

      function clearUnverifiedTransfer() {
        if (!signal.aborted) {
          setPaymentState((previous) => previous?.href === paymentHref && previous.assistedTransfer ? null : previous);
        }
      }

      fetch(paymentHref, { method: "HEAD", cache: "no-store", redirect: "error", signal })
        .then((response) => {
          if (signal.aborted) return;
          if (!response.ok) return clearUnverifiedTransfer();
          const status = response.headers.get(checkoutPaymentStatusHeader) || "";
          setPaymentState((previous) => ({
            href: paymentHref,
            status,
            mercadoPago: response.headers.get(checkoutPaymentProviderHeader) === "MERCADO_PAGO" || status === "MERCADO_PAGO",
            assistedTransfer: response.headers.get(checkoutPaymentActionHeader) === "WHATSAPP",
            paymentHoldVersion: (previous?.paymentHoldVersion ?? 0) + (status === "REVIEW" || status === "PROCESSING" ? 1 : 0)
          }));
        })
        .catch(clearUnverifiedTransfer);
    }

    refreshPaymentStatus();
    window.addEventListener("focus", refreshPaymentStatus);
    window.addEventListener("pageshow", refreshPaymentStatus);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", refreshPaymentStatus);
      window.removeEventListener("pageshow", refreshPaymentStatus);
    };
  }, [paymentHref, openingPayment]);

  useEffect(() => {
    if (proposal || !cart.length) {
      return;
    }

    const controller = new AbortController();
    postCartReview({ items: cart }, controller.signal, jtEnabled && !getCheckoutRecovery().recovery ? summaryRate : undefined)
      .then(({ ok, data }) => {
        if (controller.signal.aborted) return;
        if (!ok || !Array.isArray(data?.lines)) {
          const message = !jtEnabled && typeof data?.error === "string" && data.error ? data.error : summaryUnavailableMessage;
          setSummaryError({ key: cartKey, message });
          return;
        }
        recordPackages(data.lines);
        setSummaryState({ key: cartKey, data });
        setSummaryError(null);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setSummaryError({ key: cartKey, message: summaryUnavailableMessage });
      });

    return () => controller.abort();
  }, [cart, cartKey, summaryRetry, jtEnabled, proposal, getCheckoutRecovery]);

  function refreshDelivery() {
    if (proposal) return rate.retry();
    setSummaryState(null);
    setSummaryError(null);
    setSummaryRetry(current => current + 1);
  }

  const summary = proposal ? proposal.summary : cart.length && summaryState?.key === cartKey ? summaryState.data : null;
  const summaryLoadError = cart.length && summaryError?.key === cartKey ? summaryError.message : "";
  const summaryLoading = cart.length > 0 && !summary && !summaryLoadError;
  const items = useMemo(
    () => (summary?.lines ?? []).filter((line) => line.available && line.packageValid && line.quantity > 0),
    [summary]
  );
  const subtotal = summary?.subtotalCents || 0;
  const minimumReached = summary?.minimumReached ?? subtotal >= siteConfig.wholesale.minimumOrderCents;
  const packageReady = summary?.packageReady ?? false;
  const recommendations = summary?.recommendations || [];
  const checkoutPaymentMethods = useMemo(
    () => paymentMethodsForCheckout({ testPayments, allowCreditCard })
      .filter(method => !jtEnabled || !testPayments || method.value === "SIMULATED"),
    [testPayments, allowCreditCard, jtEnabled]
  );
  const assignedFreight = proposal && "summary" in proposal && proposal.summary && proposal.freightConfirmed;
  const shipping = jtEnabled && mode === "JT";
  const collecting = jtEnabled && !shipping;
  const addressTitle = collecting ? "Endereço de cadastro" : siteConfig.checkout.steps.address.title;
  const totalLabel = collecting ? "Total dos produtos" : "Total com frete";
  const rate = useJtRate(shipping && packageReady && !recovery && !(assignedFreight && proposal?.summary && proposal.freightExpired), address.cep, cart, subtotal, summaryRate, proposal?.token);
  const [acceptedDelivery, setAcceptedDelivery] = useState<string | null>(null);
  const currentDelivery = shipping && rate.quote
    ? JSON.stringify([mode, rate.quote.cep, rate.quote.freteCentavos, rate.quote.prazoDias, subtotal, cart])
    : null;
  const needsReview = shipping && !recovery && activeStep === "payment" && !!currentDelivery &&
    currentDelivery !== acceptedDelivery;
  const changedDeliveryText = "O frete ou o prazo mudou. Confira os dados de entrega antes de continuar.";
  useEffect(() => {
    if (!needsReview) return;
    const frame = window.requestAnimationFrame(() => {
      setActiveStep("address");
      setStepError({ message: changedDeliveryText });
      window.requestAnimationFrame(() => scrollToCheckoutStep("address"));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [needsReview]);
  const freightReady = jtEnabled ? collecting || !!rate.quote : freightSeparateAccepted;
  const total = (summary?.totalCents ?? subtotal) + (rate.quote?.freteCentavos ?? 0);
  const amountLabel = shipping && !rate.quote ? "—" : money(total);
  const emptyCheckoutWhatsAppHref = useMemo(() => buildGeneralWhatsAppHref("checkout sem itens", whatsappPhone), [whatsappPhone]);
  const recoveryWhatsAppHref = `${buildWhatsAppBaseHref(whatsappPhone)}?text=${encodeURIComponent("Oi, preciso de ajuda para concluir um pedido na RosaGiro.")}`;
  const checkoutWhatsAppItems = useMemo(
    () =>
      items.map((item) => ({
        slug: item.slug,
        quantity: item.quantity,
        packagePieces: item.packagePieces,
        lineTotalCents: item.lineTotalCents,
        product: {
          name: item.name,
          priceCents: item.priceCents,
          brand: { name: item.brandName }
        }
      })),
    [items]
  );
  const checkoutWhatsAppHref = useMemo(
    () => proposal ? recoveryWhatsAppHref : buildCartWhatsAppHref(checkoutWhatsAppItems, subtotal, whatsappPhone, summary?.lines),
    [proposal, recoveryWhatsAppHref, checkoutWhatsAppItems, subtotal, whatsappPhone, summary?.lines]
  );
  const contactValue = useMemo(
    () => ({
      name: contactTouched.name ? contact.name : contact.name || customer?.name || "",
      phone: contactTouched.phone ? contact.phone : contact.phone || customer?.whatsapp || "",
      email: contact.email,
      cpf: contact.cpf
    }),
    [contact, contactTouched, customer]
  );
  const contactNameLength = cleanCustomerName(contactValue.name).length;
  const contactDocument = parseBrazilianDocument(contactValue.cpf);
  const contactWhatsApp = normalizeBrazilWhatsapp(contactValue.phone);
  const contactComplete =
    contactNameLength >= 2 && contactNameLength <= 80 &&
    emailLooksValid(contactValue.email) &&
    Boolean(contactWhatsApp && contactDocument);
  const addressLookupPending = cepStatus === "loading" || loadingAddressDetails;
  const addressComplete =
    (!jtEnabled || freightReady) && !addressLookupPending &&
    cepDigits(address.cep).length === 8 &&
    Boolean(address.state) &&
    address.city.trim().length > 0 &&
    address.street.trim().length > 0 &&
    address.number.trim().length > 0 &&
    address.district.trim().length > 0;
  const paymentAvailable = checkoutPaymentMethods.some((method) => method.value === paymentMethod);
  const paymentComplete = contactComplete && addressComplete && paymentAvailable && freightReady;
  const stepComplete: Record<CheckoutStep, boolean> = {
    contact: contactComplete,
    address: addressComplete,
    payment: paymentComplete
  };
  const paymentLabel = checkoutPaymentMethods.find((method) => method.value === paymentMethod)?.label || "Pagamento";

  const checkoutOpen = recoveryReady && !recovery && Boolean(items.length && summary && minimumReached && packageReady);
  useEffect(() => {
    if (checkoutOpen) trackShoppingStage("checkout_open");
  }, [checkoutOpen]);
  const stepSummaries: Record<CheckoutStep, string> = {
    contact: contactComplete
      ? `${contactValue.name.trim()} · ${contactValue.phone.trim()}`
      : siteConfig.checkout.steps.contact.summary,
    address: addressComplete
      ? `${address.city.trim()}/${address.state} · ${address.cep}`
      : collecting ? "Informe o endereço de faturamento."
      : jtEnabled ? "Confira o CEP e complete o endereço." : siteConfig.checkout.steps.address.summary,
    payment: jtEnabled ? `${paymentLabel} · ${amountLabel}` : `${paymentLabel} · frete pago separadamente`
  };
  const currentStepIndex = stepIndex(activeStep);
  const checkoutStepCards = checkoutStepOrder.map((step, index) => ({
    id: step,
    number: index + 1,
    title: step === "address" ? addressTitle : siteConfig.checkout.steps[step].title,
    summary: stepSummaries[step],
    complete: stepComplete[step],
    active: activeStep === step,
    unlocked: index === 0 || checkoutStepOrder.slice(0, index).every((previousStep) => stepComplete[previousStep])
  }));
  const paysOnline = !previewOnly && paymentAvailable && paymentMethod !== "SIMULATED" && allowCreditCard;
  const submitLabel = previewOnly ? "Só conferência" : paysOnline ? siteConfig.checkout.finalCta : "Criar pedido";
  const mobileCheckoutActionLabel =
    activeStep === "payment" ? submitLabel : siteConfig.checkout.nextCta;
  const hideMobileCheckoutBar = mobileFieldFocused && mobileKeyboardOpen !== false;

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!mobileFieldFocused || !viewport || !window.matchMedia(checkoutMobileMedia).matches) return;

    const update = () => {
      const layoutHeight = document.documentElement.clientHeight;
      const open = layoutHeight - viewport.height * viewport.scale > checkoutKeyboardInset;
      // Focus is the fallback until a keyboard resize can be observed.
      setMobileKeyboardOpen((previous) => previous === null && !open ? previous : open);
    };

    viewport.addEventListener("resize", update);
    update();
    return () => viewport.removeEventListener("resize", update);
  }, [mobileFieldFocused]);

  const prefillContactFromCustomer = useCallback((nextCustomer: { name: string; whatsapp: string }) => {
    setContact((current) => ({
      ...current,
      name: current.name || nextCustomer.name,
      phone: current.phone || nextCustomer.whatsapp
    }));
  }, []);

  useEffect(() => {
    if (proposal || !recoveryReady || recovery || !items.length || !minimumReached || !packageReady || customer) return;
    requireCustomerSession({ intent: "checkout", onSuccess: prefillContactFromCustomer });
  }, [proposal, customer, items.length, minimumReached, packageReady, prefillContactFromCustomer, recovery, recoveryReady, requireCustomerSession]);

  function updateContact(field: ContactField, value: string) {
    setContact((current) => ({ ...current, [field]: value }));
    if (field === "name" || field === "phone") {
      setContactTouched((current) => ({ ...current, [field]: true }));
    }
  }

  function scrollToCheckoutStep(step: CheckoutStep) {
    const target = document.querySelector(`[data-checkout-step="${step}"]`);
    const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    target?.scrollIntoView({ block: "start", behavior });
  }

  function focusCheckoutField(name: string) {
    const field = formRef.current?.querySelector<HTMLElement>(`[name="${name}"]`);
    const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    field?.scrollIntoView({ block: "center", behavior });
    field?.focus({ preventScroll: true });
  }

  function failStep(step: CheckoutStep, message: string, fieldName?: string) {
    if (step === "address" && fieldName) trackShoppingStage("address_incomplete");
    setActiveStep(step);
    setStepError({ message, fieldName });
    window.setTimeout(() => {
      if (fieldName) {
        focusCheckoutField(fieldName);
        return;
      }
      scrollToCheckoutStep(step);
    }, 0);
    return false;
  }

  function fieldErrorAttributes(name: string, hintId?: string) {
    const invalid = stepError?.fieldName === name;
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby": [hintId, invalid ? "checkout-step-error" : null].filter(Boolean).join(" ") || undefined
    };
  }

  function handleCheckoutChange(event: FormEvent<HTMLFormElement>) {
    const target = event.target as HTMLInputElement | HTMLSelectElement;
    if (stepError?.fieldName === target.name) setStepError(null);
  }

  function captureCheckoutKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    const composingEnter = event.key === "Enter" && (composingRef.current || event.nativeEvent.isComposing);
    // The delivery preview is independent of contact validation.
    if (event.key === "Enter" && !composingEnter && event.keyCode !== 229 &&
        event.target instanceof HTMLInputElement && event.target.id === "rg-delivery-cep") {
      event.preventDefault();
      event.target.blur();
      return;
    }
    if (!composingEnter && event.keyCode !== 229) return;
    // Let the IME commit the text, but ignore an implicit submit from that key event.
    compositionEnterRef.current = true;
    window.setTimeout(() => { compositionEnterRef.current = false; }, 0);
  }

  function handleCheckoutFocus(event: FocusEvent<HTMLFormElement>) {
    if (event.target instanceof HTMLElement && event.target.matches(checkoutEditingFieldSelector)) {
      if (!mobileFieldFocused) setMobileKeyboardOpen(null);
      setMobileFieldFocused(true);
    }
  }

  function handleCheckoutBlur(event: FocusEvent<HTMLFormElement>) {
    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof HTMLElement &&
      event.currentTarget.contains(nextTarget) &&
      nextTarget.matches(checkoutEditingFieldSelector)
    ) {
      return;
    }

    window.setTimeout(() => {
      const activeElement = document.activeElement;
      setMobileFieldFocused(
        activeElement instanceof HTMLElement &&
          Boolean(formRef.current?.contains(activeElement)) &&
          activeElement.matches(checkoutEditingFieldSelector)
      );
    }, 0);
  }

  function validateCheckoutStep(step: CheckoutStep) {
    if (step === "contact") {
      if (contactNameLength < 2) return failStep("contact", siteConfig.checkout.validation.name, "name");
      if (contactNameLength > 80) return failStep("contact", "Use até 80 caracteres para o nome ou razão social.", "name");
      if (!emailLooksValid(contactValue.email)) return failStep("contact", siteConfig.checkout.validation.email, "email");
      if (!contactWhatsApp) return failStep("contact", siteConfig.checkout.validation.phone, "phone");
      if (!contactDocument) return failStep("contact", invalidBrazilianDocumentMessage, "cpf");
    }

    if (step === "address") {
      if (addressLookupPending) return failStep("address", addressLookupPendingMessage);
      if (cepDigits(address.cep).length !== 8) return failStep("address", siteConfig.checkout.validation.cep, "cep");
      if (shipping && rate.quote && !rate.validForSubmission()) {
        rate.retry();
        return failStep("address", "Estamos atualizando o frete. Confira o valor antes de continuar.", "cep");
      }
      if (shipping && !rate.quote) return failStep("address", rate.loading ? "Aguarde o cálculo do frete." :
        "Confira o CEP ou fale com o atendimento para confirmar o frete.", "cep");
      if (!address.state) return failStep("address", siteConfig.checkout.validation.state, "state");
      if (!address.city.trim()) return failStep("address", siteConfig.checkout.validation.city, "city");
      if (!address.street.trim()) return failStep("address", siteConfig.checkout.validation.street, "street");
      if (!address.number.trim()) return failStep("address", siteConfig.checkout.validation.number, "number");
      if (!address.district.trim()) return failStep("address", siteConfig.checkout.validation.district, "district");
    }

    if (step === "payment") {
      if (needsReview) return failStep("address", changedDeliveryText);
      if (!paymentAvailable) return failStep("payment", siteConfig.checkout.validation.payment);
      if (!jtEnabled && !freightSeparateAccepted) {
        return failStep("payment", siteConfig.checkout.validation.freightSeparateAccepted, "freightSeparateAccepted");
      }
    }

    setStepError(null);
    return true;
  }

  function goToStep(step: CheckoutStep) {
    const targetIndex = stepIndex(step);
    const firstLockedPrevious = checkoutStepOrder
      .slice(0, targetIndex)
      .find((previousStep) => !stepComplete[previousStep]);

    if (firstLockedPrevious) {
      validateCheckoutStep(firstLockedPrevious);
      return;
    }

    setStepError(null);
    if (step === "payment") setAcceptedDelivery(currentDelivery);
    setActiveStep(step);
    window.setTimeout(() => scrollToCheckoutStep(step), 0);
  }

  function goToNextStep() {
    if (!validateCheckoutStep(activeStep)) return;
    const nextStep = checkoutStepOrder[currentStepIndex + 1];
    if (nextStep) {
      const field = document.activeElement;
      if (
        mobileFieldFocused &&
        window.matchMedia(checkoutMobileMedia).matches &&
        field instanceof HTMLElement &&
        formRef.current?.contains(field) &&
        field.matches(checkoutEditingFieldSelector)
      ) {
        field.blur();
      }
      if (nextStep === "payment") setAcceptedDelivery(currentDelivery);
      setActiveStep(nextStep);
      window.setTimeout(() => scrollToCheckoutStep(nextStep), 0);
    }
  }

  function handleMobileCheckoutAction() {
    if (activeStep === "payment") {
      formRef.current?.requestSubmit();
      return;
    }

    goToNextStep();
  }

  function checkoutStepClass(step: CheckoutStep) {
    const classes = ["checkout-step", `checkout-step-${step}`];
    if (activeStep === step) classes.push("is-active");
    if (activeStep !== step) classes.push("is-collapsed");
    if (stepComplete[step]) classes.push("is-complete");
    return classes.join(" ");
  }

  function cancelAddressDetails() {
    if (!addressDetailsController.current) return;
    addressDetailsController.current.abort();
    addressDetailsController.current = null;
    addressSessionToken.current = makeAddressSessionToken();
    setLoadingAddressDetails(false);
    setStepError((current) => current?.message === addressLookupPendingMessage ? null : current);
    setAddressSearchStatus("idle");
    setAddressSearchMessage("Você pode preencher o endereço manualmente.");
  }

  function resetAddressSearch() {
    cancelAddressDetails();
    addressAutocompleteController.current?.abort();
    selectedAddressSearch.current = "";
    setAddressSearch("");
    setAddressSuggestions([]);
    setActiveSuggestionIndex(-1);
    setAddressSearchStatus("idle");
    setAddressSearchMessage(addressSearchPrompt);
  }

  function replaceCepLookup(digits: string, request: CepLookupRequest | null) {
    currentCepDigits.current = digits;
    currentCepLookup.current = request;
    setCepLookup(request);
  }

  function switchAddress(toDelivery: boolean, savedCep: string) {
    drafts.current[shipping ? "delivery" : "billing"] = address;
    const draft = toDelivery ? drafts.current.delivery : drafts.current.billing;
    const next = toDelivery && cepDigits(draft?.cep ?? "") !== cepDigits(savedCep)
      ? { ...emptyAddress, cep: savedCep } : draft ?? emptyAddress;
    const digits = cepDigits(next.cep);
    const fields = ["state", "city", "district", "street"] as const;
    const populated = fields.filter(k => !!next[k].trim());
    const lookup = digits.length === 8 && populated.length < fields.length
      ? { digits, editedFields: new Set(populated) } : null;
    resetAddressSearch();
    replaceCepLookup(digits, lookup);
    setAddress(next);
    setCepStatus(lookup ? "loading" : "idle");
    setCepMessage(lookup ? "Buscando CEP..." : digits.length === 8 ? "Confira os dados do endereço." : completeCepMessage);
    setAcceptedDelivery(null);
    if (activeStep === "payment") setActiveStep("address");
  }

  const syncRestoredCheckout = useEffectEvent(() => {
    if (proposal || !jtEnabled || submittingRef.current || getCheckoutRecovery().recovery) return;
    const toDelivery = savedDeliveryMode() === "JT";
    const saved = savedDeliveryCep();
    const changedCep = toDelivery && (saved || currentCepDigits.current.length === 8) &&
      cepDigits(saved) !== currentCepDigits.current;
    if (toDelivery !== shipping || changedCep) {
      switchAddress(toDelivery, saved);
      setStepError(null);
      setError("");
    }
  });
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) syncRestoredCheckout();
    };
    // Compare the address with its original purpose before the mode store re-renders.
    window.addEventListener("pageshow", onShow, true);
    return () => window.removeEventListener("pageshow", onShow, true);
  }, []);

  function updateAddress(field: keyof AddressState, value: string) {
    if (field === "cep") {
      const formattedCep = formatCep(value);
      const digits = cepDigits(formattedCep);
      const previousDigits = currentCepDigits.current;
      if (digits === previousDigits) return;
      if (shipping) delivery.update(formattedCep);

      // Extending a partial CEP keeps fields entered for the new address.
      const replacingAddress = previousDigits.length === 8 || !digits.startsWith(previousDigits);
      const request: CepLookupRequest | null = digits.length === 8 ? { digits, editedFields: new Set() } : null;
      replaceCepLookup(digits, request);
      resetAddressSearch();
      setStepError(null);
      setCepStatus(request ? "loading" : "idle");
      setCepMessage(request ? "Buscando CEP..." : digits.length === 8 ? manualCepMessage : completeCepMessage);
      setAddress((current) => ({ ...(replacingAddress ? emptyAddress : current), cep: formattedCep }));
      return;
    }

    cancelAddressDetails();
    if (field === "state" || field === "street" || field === "district" || field === "city") {
      currentCepLookup.current?.editedFields.add(field);
    }

    if ((field === "state" || field === "city") && !selectedAddressSearch.current && addressSearch.trim().length >= 3) {
      addressAutocompleteController.current?.abort();
      setAddressSuggestions([]);
      setActiveSuggestionIndex(-1);
      const readinessMessage = addressSearchReadiness(addressSearch, { ...address, [field]: value });
      if (readinessMessage) {
        setAddressSearchStatus("disabled");
        setAddressSearchMessage(readinessMessage);
      }
    }

    setAddress((current) => ({ ...current, [field]: value }));
  }

  useEffect(() => {
    const query = addressSearch.trim();
    if (query.length < 3 || query === selectedAddressSearch.current) return;

    const readinessMessage = addressSearchReadiness(query, { state: address.state, city: address.city });
    if (readinessMessage) {
      return;
    }

    const controller = new AbortController();
    addressAutocompleteController.current = controller;
    let timeoutId: number | undefined;
    const debounce = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      setAddressSearchStatus("loading");
      setAddressSearchMessage("Buscando endereços...");
      timeoutId = window.setTimeout(() => {
        if (controller.signal.aborted) return;
        controller.abort();
        setAddressSuggestions([]);
        setActiveSuggestionIndex(-1);
        setAddressSearchStatus("error");
        setAddressSearchMessage("Busca demorou demais. Use o CEP ou preencha manualmente.");
      }, 6000);

      fetch("/api/address/autocomplete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: query,
          state: address.state,
          city: address.city,
          sessionToken: addressSessionToken.current
        }),
        signal: controller.signal
      })
        .then(async (response) => {
          const result = (await response.json()) as AddressAutocompleteResponse;
          if (controller.signal.aborted) return;
          if (timeoutId) window.clearTimeout(timeoutId);

          if (result.status === "DISABLED") {
            setAddressSuggestions([]);
            setActiveSuggestionIndex(-1);
            setAddressSearchStatus("disabled");
            setAddressSearchMessage(result.message || "Busca por endereço indisponível agora. Use o CEP ou preencha manualmente.");
            return;
          }

          if (!response.ok || result.status === "ERROR") {
            setAddressSuggestions([]);
            setActiveSuggestionIndex(-1);
            setAddressSearchStatus("error");
            setAddressSearchMessage(result.message || "Não foi possível buscar sugestões agora. Preencha manualmente.");
            return;
          }

          setAddressSuggestions(result.suggestions);
          setActiveSuggestionIndex(result.suggestions.length ? 0 : -1);
          setAddressSearchStatus(result.suggestions.length ? "success" : "empty");
          setAddressSearchMessage(result.suggestions.length ? "Selecione uma sugestão para preencher o endereço." : "Nenhuma sugestão encontrada. Você pode preencher manualmente.");
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (timeoutId) window.clearTimeout(timeoutId);
          setAddressSuggestions([]);
          setActiveSuggestionIndex(-1);
          setAddressSearchStatus("error");
          setAddressSearchMessage("Não foi possível buscar sugestões agora. Preencha manualmente.");
        });
    }, 450);

    return () => {
      window.clearTimeout(debounce);
      if (timeoutId) window.clearTimeout(timeoutId);
      controller.abort();
      if (addressAutocompleteController.current === controller) addressAutocompleteController.current = null;
    };
  }, [address.city, address.state, addressSearch]);

  function handleAddressSearchChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    cancelAddressDetails();
    addressAutocompleteController.current?.abort();
    selectedAddressSearch.current = "";
    setAddressSearch(value);
    setAddressSuggestions([]);
    setActiveSuggestionIndex(-1);

    const readinessMessage = addressSearchReadiness(value, address);
    if (readinessMessage) {
      setAddressSearchStatus(value.trim().length < 3 ? "idle" : "disabled");
      setAddressSearchMessage(readinessMessage);
    }
  }

  async function selectAddressSuggestion(suggestion: AddressSuggestion) {
    addressAutocompleteController.current?.abort();
    addressDetailsController.current?.abort();
    const controller = new AbortController();
    addressDetailsController.current = controller;
    const timeoutId = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      cancelAddressDetails();
      setAddressSearchStatus("error");
      setAddressSearchMessage("Busca demorou demais. Use o CEP ou preencha manualmente.");
    }, 8000);
    selectedAddressSearch.current = suggestion.fullText.trim();
    setAddressSearch(suggestion.fullText);
    setAddressSuggestions([]);
    setActiveSuggestionIndex(-1);
    setLoadingAddressDetails(true);
    setAddressSearchStatus("loading");
    setAddressSearchMessage("Carregando endereço selecionado...");

    try {
      const response = await fetch("/api/address/place-details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placeId: suggestion.placeId,
          sessionToken: addressSessionToken.current
        }),
        signal: controller.signal
      });
      const result = (await response.json()) as AddressDetailsResponse;
      if (controller.signal.aborted) return;

      if (!response.ok || result.status !== "OK") {
        setAddressSearchStatus(result.status === "DISABLED" ? "disabled" : "error");
        setAddressSearchMessage(result.message || "Não foi possível carregar o endereço selecionado. Preencha manualmente.");
        return;
      }

      const nextAddress = result.address || {};
      const digits = cepDigits(nextAddress.cep || "");
      const formattedCep = digits.length === 8 ? formatCep(digits) : "";
      const detailsFields = ["state", "city", "district", "street", "number"] as const;
      setAddress((current) => {
        const sameDestination =
          cepDigits(current.cep) === digits &&
          detailsFields.every((field) => {
            const incoming = nextAddress[field]?.trim();
            return !incoming || !current[field].trim() ||
              incoming.localeCompare(current[field].trim(), "pt-BR", { sensitivity: "base" }) === 0;
          });
        const previous = sameDestination ? current : emptyAddress;
        return {
          cep: formattedCep,
          state: nextAddress.state || previous.state,
          street: nextAddress.street || previous.street,
          number: nextAddress.number || previous.number,
          district: nextAddress.district || previous.district,
          city: nextAddress.city || previous.city,
          complement: previous.complement
        };
      });
      replaceCepLookup(cepDigits(formattedCep), null);
      if (shipping) delivery.update(formattedCep);
      setStepError(null);
      setAddressSearchStatus("success");
      setAddressSearchMessage("Endereço selecionado. Confira os dados e preencha os campos que faltam.");
      setCepStatus(formattedCep ? "success" : "idle");
      setCepMessage(formattedCep ? "Endereço selecionado. Confira os dados antes de continuar." : completeCepMessage);
    } catch {
      if (controller.signal.aborted) return;
      setAddressSearchStatus("error");
      setAddressSearchMessage("Não foi possível carregar o endereço selecionado. Preencha manualmente.");
    } finally {
      window.clearTimeout(timeoutId);
      if (addressDetailsController.current === controller) {
        addressDetailsController.current = null;
        addressSessionToken.current = makeAddressSessionToken();
        setLoadingAddressDetails(false);
        setStepError((current) => current?.message === addressLookupPendingMessage ? null : current);
      }
    }
  }

  function handleAddressSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const suggestion = addressSuggestions[activeSuggestionIndex];
      if (suggestion) void selectAddressSuggestion(suggestion);
      return;
    }
    if (!addressSuggestions.length) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveSuggestionIndex((current) => (current + 1) % addressSuggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveSuggestionIndex((current) => (current <= 0 ? addressSuggestions.length - 1 : current - 1));
    } else if (event.key === "Escape") {
      setAddressSuggestions([]);
      setActiveSuggestionIndex(-1);
    }
  }

  useEffect(() => {
    return () => addressDetailsController.current?.abort();
  }, []);

  useEffect(() => {
    if (!cepLookup || currentCepLookup.current !== cepLookup) return;

    const controller = new AbortController();
    const isCurrent = () => !controller.signal.aborted && currentCepLookup.current === cepLookup;
    let timeoutId: number | undefined;
    const debounce = window.setTimeout(() => {
      if (!isCurrent()) return;
      timeoutId = window.setTimeout(() => {
        if (!isCurrent()) return;
        controller.abort();
        setCepStatus("error");
        trackShoppingStage("cep_unavailable");
        setCepMessage("A consulta do CEP demorou demais. Preencha o endereço manualmente.");
        setStepError((current) => current?.message === addressLookupPendingMessage ? null : current);
      }, 8000);

      lookupCep(cepLookup.digits, controller.signal)
        .then((result) => {
          if (!isCurrent()) return;
          setStepError((current) => current?.message === addressLookupPendingMessage ? null : current);
          if (result.status === "not-found") {
            setCepStatus("not-found");
            trackShoppingStage("cep_not_found");
            setCepMessage("CEP não encontrado. Confira o código ou preencha o endereço manualmente.");
            return;
          }

          const { address: foundAddress } = result;
          const { editedFields } = cepLookup;
          setAddress((current) => ({
            ...current,
            state: editedFields.has("state") ? current.state : foundAddress.state || current.state,
            street: editedFields.has("street") ? current.street : foundAddress.street || current.street,
            district: editedFields.has("district") ? current.district : foundAddress.district || current.district,
            city: editedFields.has("city") ? current.city : foundAddress.city || current.city
          }));
          setCepStatus("success");
          setCepMessage(
            foundAddress.street && foundAddress.district && foundAddress.city && foundAddress.state
              ? "Endereço encontrado. Confira os dados e informe o número."
              : "CEP encontrado. Preencha os dados do endereço que faltam."
          );
        })
        .catch(() => {
          if (!isCurrent()) return;
          setCepStatus("error");
          trackShoppingStage("cep_unavailable");
          setCepMessage("Não foi possível consultar o CEP agora. Preencha o endereço manualmente.");
          setStepError((current) => current?.message === addressLookupPendingMessage ? null : current);
        })
        .finally(() => window.clearTimeout(timeoutId));
    }, 300);

    return () => {
      window.clearTimeout(debounce);
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [cepLookup]);

  async function submitAttempt(payload?: Omit<CheckoutAttempt, "checkoutAttemptId">) {
    if (submittingRef.current) return;
    const checkoutPath = window.location.pathname;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");

    let handoff = "";
    const previousRecovery = getCheckoutRecovery().recovery;
    const allowLegacyReplay = !payload && previousRecovery?.status === "pending" && !previousRecovery.shared;
    try {
      await withCheckoutRecoveryLock(async (write) => {
        const previous = getCheckoutRecovery().recovery;
        if (payload && previous) return;
        if (!payload && previous !== previousRecovery) return;
        const pending = payload ? await startSharedCheckoutAttempt(write, payload) : previous;
        if (payload && !pending) {
          setError(recoveryUnavailableMessage);
          return;
        }
        if (!pending || (pending.status !== "pending" && pending.status !== "resume")) return;
        if (pending.status === "pending" && pending.conflict) return;

        const attempt = pending.status === "pending" ? pending.attempt : null;
        const sharedAttemptId = pending.status === "resume" ? pending.reference.attemptId
          : pending.shared ? pending.attempt.checkoutAttemptId : undefined;
        // SIMULATED also represents assisted bank transfers in the live store.
        // On a retry, resolve shared attempts without creating a new payment.
        const verifyOnly = !payload && pending.status === "pending" &&
          ((proposal && "fallback" in proposal) || localSimulation || (pending.shared && pending.attempt.paymentMethod === "SIMULATED"));
        const request = pending.status === "resume" ? {
          checkoutAttemptId: pending.reference.attemptId, checkoutRecoveryKey: pending.reference.checkoutRecoveryKey
        }
          : verifyOnly ? checkoutRecoveryRequest(pending.attempt.checkoutAttemptId) : pending.attempt;
        if (!request) {
          setError(recoveryVerificationUnavailableMessage);
          return;
        }
        // Attach the bearer only in transit. Keep it out of browser recovery records.
        const result = await submitCheckoutAttempt(proposal && "items" in request
          ? { ...request, proposalToken: proposal.token } : request);

        if (result.status === "unknown") return;
        if (result.status === "conflict") {
          if (pending.status === "pending") saveCheckoutRecovery({ ...pending, conflict: true });
          return;
        }
        if (result.status === "rejected") {
          if (sharedAttemptId && !await clearCheckoutRecovery(write)) {
            setError(recoveryVerificationUnavailableMessage);
            return;
          }
          saveCheckoutRecovery(null);
          if (result.message === checkoutPriceChangedNotice) refreshDelivery();
          if (!attempt) {
            failStep("contact", result.message);
            return;
          }
          replaceCepLookup(cepDigits(attempt.address.cep), null);
          resetAddressSearch();
          setContact(attempt.customer);
          setContactTouched({ name: true, phone: true });
          setAddress({ ...attempt.address, complement: attempt.address.complement || "" });
          setCepStatus("idle");
          setCepMessage(manualCepMessage);
          // A saved test payment and a real assisted transfer have the same enum.
          // Require an explicit choice before reusing either after rejection.
          setPaymentMethod(!payload && attempt.paymentMethod === "SIMULATED" ? "" : attempt.paymentMethod);
          setFreightSeparateAccepted(attempt.freightSeparateAccepted === true);
          if (jtEnabled) chooseDelivery(attempt.deliveryMode ?? "JT");
          if (attempt.freight) rate.retry();
          if (result.message === invalidBrazilianDocumentMessage) {
            failStep("contact", result.message, "cpf");
            return;
          }
          setActiveStep("payment");
          setError(result.message);
          return;
        }

        if (jtEnabled) chooseDelivery("JT");
        setPaymentPendingMessage(result.message || "");
        if (result.order.externalRedirect) trackShoppingStage("payment_ready");
        if (result.order.paymentPending) trackShoppingStage("payment_init_pending");
        setContact(emptyContact);
        setContactTouched({ name: false, phone: false });
        const freshAddress = emptyAddress;
        drafts.current = {};
        replaceCepLookup(cepDigits(freshAddress.cep), null);
        resetAddressSearch();
        setAddress(freshAddress);
        setCepStatus("idle");
        setCepMessage(manualCepMessage);
        setFreightSeparateAccepted(false);
        setPaymentMethod("PIX");
        setActiveStep("contact");
        if (!proposal) {
          try {
            const currentCart = readCart();
            const orderedItems = pending.status === "resume" ? pending.reference.items : pending.attempt.items;
            const remainingCart = cartAfterCheckout(currentCart, orderedItems);
            if (remainingCart.length < currentCart.length) writeCart(remainingCart);
          } catch {
            setCartCleanupFailed(true);
          }
        }
        await confirmCheckoutRecovery(write, result.order, sharedAttemptId);
        // Only the tab submitting a new order navigates. Back, reload and retries stay on the receipt.
        if (payload && !localSimulation && result.firstHandoff) {
          handoff = result.order.orderNumber;
        }
      }, allowLegacyReplay);
      if (handoff && window.location.pathname === checkoutPath) {
        setOpeningPaymentFor(handoff);
        try {
          window.location.assign(`/pedido/${encodeURIComponent(handoff)}/pagamento`);
        } catch {
          setOpeningPaymentFor("");
        }
      }
    } catch (error) {
      setError(error instanceof CheckoutInProgress ? checkoutInProgressMessage :
        payload ? recoveryUnavailableMessage : recoveryVerificationUnavailableMessage);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proposal && checking()) {
      setError("Aguarde a confirmação dos itens no carrinho.");
      return;
    }
    if (composingRef.current || compositionEnterRef.current || !recoveryReady || submittingRef.current || getCheckoutRecovery().recovery) return;
    if (activeStep !== "payment") {
      goToNextStep();
      return;
    }
    if (previewOnly || !paymentMethod || !paymentAvailable) return;
    setError("");
    if (!packageReady) {
      setError(summary?.orderLimitNotice || "Todos os produtos devem ser comprados em embalagens fechadas completas.");
      return;
    }
    if (!minimumReached) {
      setError(`Complete o pedido mínimo de ${money(siteConfig.wholesale.minimumOrderCents)} antes de finalizar.`);
      return;
    }
    for (const step of checkoutStepOrder) {
      if (!validateCheckoutStep(step)) return;
    }

    if (!proposal && !customer) {
      setError("Informe seu nome e número de WhatsApp para continuar a compra aqui no site.");
      requireCustomerSession({ intent: "checkout", onSuccess: prefillContactFromCustomer });
      return;
    }

    const formData = new FormData(event.currentTarget);
    void submitAttempt({
      items: cart,
      reviewedSubtotalCents: subtotal,
      customer: {
        name: String(formData.get("name") || ""),
        email: String(formData.get("email") || ""),
        phone: String(formData.get("phone") || ""),
        cpf: String(formData.get("cpf") || "")
      },
      address,
      ...(jtEnabled ? { deliveryMode: mode, ...(shipping ? { freight: rate.quote ?? undefined } : {}) } : { freightSeparateAccepted: true as const }),
      paymentMethod,
      attribution: readAttribution()
    });
  }

  async function startAnotherCheckout() {
    try {
      await withCheckoutRecoveryLock(async (write) => {
        const receipt = getCheckoutRecovery().recovery;
        if (receipt?.status !== "confirmed" || receipt.order.orderNumber !== confirmedOrder?.orderNumber) return;
        if (!await clearCheckoutRecovery(write)) {
          setError(recoveryUnavailableMessage);
          return;
        }
        saveCheckoutRecovery(null);
        setError("");
      });
    } catch (error) {
      setError(error instanceof CheckoutInProgress ? checkoutInProgressMessage : recoveryUnavailableMessage);
    }
  }

  if (openingPayment) {
    return (
      <section className="checkout-shell empty-checkout-shell checkout-order-confirmed">
        <div className="cart-panel empty-checkout-card" role="status">
          <h1 ref={recoveryHeadingRef} tabIndex={-1}>{"Abrindo o Mercado Pago…"}</h1>
          <p>Pedido {openingPaymentFor} criado. Conclua o pagamento na próxima tela.</p>
        </div>
      </section>
    );
  }

  if (recovery) {
    const canVerifyMercadoPago = !localSimulation && mercadoPagoPayment && paymentStatus !== "PAID" && paymentStatus !== "CANCELED";
    const assistedTransfer = !localSimulation && !mercadoPagoPayment && paymentStatus === "PENDING" && savedPaymentState?.assistedTransfer;
    const canContinueLocalPayment = !savedPaymentState?.assistedTransfer && !mercadoPagoPayment && paymentStatus === "PENDING" && Boolean(localPaymentHref);
    const initialMercadoPagoStatus = paymentStatus === "PROCESSING" ? "processing" : paymentStatus === "REVIEW" ? "review" : "unknown";
    const paymentMessage = (
      paymentStatus === "PENDING" && paymentPendingMessage && !(localSimulation && canContinueLocalPayment)
        ? paymentPendingMessage : paymentStatusMessages.get(paymentStatus)
    ) || paymentPendingMessage || "Consulte o status do pagamento nos detalhes do pedido.";
    return (
      <section className={`checkout-shell empty-checkout-shell${confirmedOrder ? " checkout-order-confirmed" : " checkout-order-pending"}`}>
        <div className="cart-panel empty-checkout-card" aria-busy={submitting}>
          <p className="eyebrow">Checkout RosaGiro</p>
          {confirmedOrder ? (
            <>
              <h1 ref={recoveryHeadingRef} tabIndex={-1}>Pedido criado.</h1>
              {canVerifyMercadoPago ? (
                <MercadoPagoPaymentRecovery
                  key={confirmedOrder.orderNumber}
                  orderNumber={confirmedOrder.orderNumber}
                  supportHref={`${buildWhatsAppBaseHref(whatsappPhone)}?text=${encodeURIComponent(`Oi, preciso de ajuda para conferir o pagamento do pedido ${confirmedOrder.orderNumber}.`)}`}
                  initialStatus={initialMercadoPagoStatus}
                  paymentHoldVersion={savedPaymentState?.paymentHoldVersion}
                />
              ) : null}
              <div className="confirmation-card">
                <CopyOrderNumber key={confirmedOrder.orderNumber} orderNumber={confirmedOrder.orderNumber} />
              </div>
              {!assistedTransfer ? <p>{jtEnabled ? "Confira a forma de entrega e o total nos detalhes do pedido." : "Veja a confirmação do estoque e a cotação do frete nos detalhes do pedido."}</p> : null}
              {assistedTransfer ? (
                <AssistedTransfer orderNumber={confirmedOrder.orderNumber} whatsappPhone={whatsappPhone} />
              ) : !canVerifyMercadoPago ? <p role="status">{paymentMessage}</p> : null}
              {cartCleanupFailed ? <p role="alert">O carrinho ainda pode mostrar os itens deste pedido. Confira antes de fazer outra compra.</p> : null}
              <div className="empty-actions">
                {canContinueLocalPayment ? (
                  <a className="button primary" href={localPaymentHref}>
                    {"Ver opções de pagamento"}
                  </a>
                ) : null}
                <Link className={`button ${canVerifyMercadoPago || canContinueLocalPayment || assistedTransfer ? "secondary" : "primary"}`} href={orderHref} prefetch={false}>
                  Ver detalhes do pedido
                </Link>
                {!proposal && cart.length ? (
                  <button type="button" className="button secondary" onClick={startAnotherCheckout}>
                    Iniciar outro pedido
                  </button>
                ) : null}
              </div>
              <p className="checkout-order-recovery-note">
                Guarde o número do pedido. Em outro aparelho, abra <Link href={`${orderTrackingPath}?pedido=${encodeURIComponent(confirmedOrder.orderNumber)}`} prefetch={false}>Acompanhar pedido</Link> e confirme pelo WhatsApp usado na compra.
              </p>
            </>
          ) : (
            <>
              <h1 ref={recoveryHeadingRef} tabIndex={-1}>{submitting ? "Confirmando seu pedido…" : "Pedido aguardando confirmação."}</h1>
              <p role="status">
                {submitting
                  ? "Estamos processando a solicitação. Aguarde um momento."
                  : canRetryCheckout
                    ? "Ainda não conseguimos confirmar se o pedido foi criado. Verifique o mesmo pedido usando os dados já enviados."
                    : "Precisamos verificar este pedido com o atendimento. Fale pelo WhatsApp antes de enviar outro pedido."}
              </p>
              <div className="empty-actions">
                {canRetryCheckout ? (
                  <button type="button" className="button primary" disabled={submitting} onClick={() => void submitAttempt()}>
                    {submitting ? "Verificando..." : "Verificar pedido"}
                  </button>
                ) : null}
                <WhatsAppLink className="button secondary" href={emptyCheckoutWhatsAppHref}>
                  Falar no WhatsApp
                </WhatsAppLink>
              </div>
            </>
          )}
          {error ? <p role="alert">{error}</p> : null}
          {!recoveryPersisted ? (
            <p role="alert">O navegador não conseguiu guardar os dados de recuperação. Se você atualizar ou fechar esta página, talvez precise falar com o atendimento.</p>
          ) : null}
        </div>
        <aside className="summary-panel">
          <StoreTrustSignals signals={trustSignals} compact />
        </aside>
      </section>
    );
  }

  if (proposal && "fallback" in proposal) {
    return recoveryReady ? proposal.fallback : <p role="status">Verificando seu pedido…</p>;
  }
  if (proposal && (!packageReady || !minimumReached || !items.length || items.length !== cart.length)) {
    return (
      <section className="checkout-shell empty-checkout-shell">
        <div className="cart-panel empty-checkout-card">
          <h1>Revise os produtos do pedido.</h1>
          <p role="alert">{summary?.orderLimitNotice || "Confira os itens com a nossa equipe antes de continuar."}</p>
          <button className="button primary" type="button" onClick={proposal.onBack}>Voltar aos produtos</button>
        </div>
      </section>
    );
  }

  if (summaryLoading) {
    return (
      <section className="checkout-shell empty-checkout-shell">
        <div className="cart-panel empty-checkout-card">
          <p className="eyebrow">Checkout RosaGiro</p>
          <h1>Carregando seu pedido.</h1>
          <p role="status">Estamos conferindo preços e embalagens antes de abrir o checkout.</p>
        </div>
        <aside className="summary-panel">
          <StoreTrustSignals signals={trustSignals} compact />
        </aside>
      </section>
    );
  }

  if (summaryLoadError) {
    return (
      <section className="checkout-shell empty-checkout-shell">
        <div className="cart-panel empty-checkout-card">
          <p className="eyebrow">Checkout RosaGiro</p>
          <h1>Resumo indisponível.</h1>
          <p role="alert">{summaryLoadError}</p>
          <div className="empty-actions">
            <button className="button primary" type="button" onClick={() => {
              setSummaryError(null);
              setSummaryRetry((current) => current + 1);
            }}>
              Tentar novamente
            </button>
            <Link className="button secondary" href="/carrinho">
              Voltar ao carrinho
            </Link>
            <WhatsAppLink className="button secondary" href={emptyCheckoutWhatsAppHref}>
              Falar no WhatsApp
            </WhatsAppLink>
          </div>
        </div>
        <aside className="summary-panel">
          <StoreTrustSignals signals={trustSignals} compact />
        </aside>
      </section>
    );
  }

  if (!packageReady && summary?.lines.length) {
    const needsChoice = summary.lines.some((line) => line.referencePath);
    const hasChoice = summary.lines.some((line) => line.chosenReference);
    const needsConfirmation = summary.lines.some((line) => line.catalogConfirmationRequired);
    return (
      <section className="checkout-shell empty-checkout-shell">
        <div className="cart-panel empty-checkout-card">
          <p className="eyebrow">Pedido de atacado</p>
          <h1>{summary.orderLimitNotice ? "Revise o valor do pedido." : needsChoice ? "Escolha a referência do produto." : needsConfirmation ? "Há produtos sob consulta." : "Ajuste as embalagens do pedido."}</h1>
          <p>{summary.orderLimitNotice || (needsChoice
            ? "Retire do carrinho os itens sem referência e adicione as opções desejadas na página de cada produto."
            : hasChoice && !needsConfirmation
            ? "Ajuste a quantidade de cada referência para completar a caixa ou o lote."
            : needsConfirmation
            ? "Consulte o estoque pelo WhatsApp. Para continuar com os demais produtos, retire os itens sob consulta do carrinho."
            : summary.lines.some(isStoreSalesLot)
              ? "Confira a quantidade de cada item. A venda é por lote ou embalagem completa, sem escolha de cores ou versões."
              : "Os produtos são vendidos somente na embalagem fechada original, sem escolha de cores. Revise as quantidades antes de continuar.")}</p>
          <div className="empty-actions">
            <Link className="button primary" href="/carrinho">
              Revisar pedido
            </Link>
            {shipping ? <JtDeliverySupport className="button secondary" cep={address.cep} lines={summary.lines} /> :
            <WhatsAppLink className="button secondary" href={checkoutWhatsAppHref}>
              {summary.orderLimitNotice ? "Falar no WhatsApp" : needsConfirmation ? "Consultar estoque no WhatsApp" : "Confirmar embalagem no WhatsApp"}
            </WhatsAppLink>}
          </div>
        </div>
        <aside className="summary-panel">
          <StoreTrustSignals signals={trustSignals} compact />
        </aside>
      </section>
    );
  }

  if (!items.length) {
    return (
      <section className="checkout-shell empty-checkout-shell">
        <div className="cart-panel empty-checkout-card">
          <p className="eyebrow">Checkout RosaGiro</p>
          <h1>Monte sua lista antes de finalizar.</h1>
          {recoveryReady ? <p>
            Seu carrinho está vazio. Escolha produtos do catálogo ou fale no WhatsApp para receber sugestões de kits,
            produtos em estoque e itens para completar o pedido mínimo.
          </p> : <p role="status">Verificando os itens do carrinho…</p>}
          <MinimumOrderNotice subtotalCents={recoveryReady ? 0 : null} />
          <div className="empty-actions">
            <Link className="button primary" href="/categoria/all">
              Explorar catálogo
            </Link>
            <Link className="button secondary" href="/promocoes">
              Ver destaques
            </Link>
            <WhatsAppLink className="button secondary" href={emptyCheckoutWhatsAppHref}>
              Falar no WhatsApp
            </WhatsAppLink>
          </div>
        </div>
        <aside className="summary-panel">
          <StoreTrustSignals signals={trustSignals} compact />
          <div className="delivery-note">
            {(jtEnabled ? ["Entrega pela J&T, retirada na loja ou transporte por sua conta"] : siteConfig.wholesale.deliveryModes).map((mode) => (
              <span key={mode}>{mode}</span>
            ))}
          </div>
        </aside>
      </section>
    );
  }

  if (!minimumReached) {
    return (
      <section className="checkout-shell empty-checkout-shell">
        <div className="cart-panel empty-checkout-card">
          <p className="eyebrow">Pedido de atacado</p>
          <h1>Complete o pedido mínimo.</h1>
          <p>
            O checkout é liberado quando a seleção atinge {money(siteConfig.wholesale.minimumOrderCents)}. Você pode combinar
            produtos, marcas e categorias, {items.some(item => item.referenceUnit === "lote")
              ? "respeitando a quantidade de cada lote ou embalagem."
              : "sempre em embalagem fechada."}
          </p>
          <MinimumOrderNotice subtotalCents={subtotal} />
          <div className="empty-actions">
            <Link className="button primary" href="/categoria/all?sort=price-asc">
              Adicionar produtos
            </Link>
            <Link className="button secondary" href="/carrinho">
              Voltar ao pedido
            </Link>
            <WhatsAppLink className="button secondary" href={checkoutWhatsAppHref}>
              Pedir ajuda no WhatsApp
            </WhatsAppLink>
          </div>
        </div>
        <aside className="summary-panel">
          <StoreTrustSignals signals={trustSignals} compact />
        </aside>
      </section>
    );
  }

  return (
    <section className="checkout-shell">
      <form
        onSubmit={submit}
        className="checkout-form"
        autoComplete={undefined}
        data-mobile-editing={hideMobileCheckoutBar || undefined}
        onMouseDown={event => {
          // Keep focus in the field through the tap so the inline action
          // survives the keyboard closing until its click has been handled.
          if (hideMobileCheckoutBar && window.matchMedia(checkoutMobileMedia).matches &&
            event.target instanceof Element && event.target.closest(".checkout-step-actions .button.primary")) {
            event.preventDefault();
          }
        }}
        id="checkout-form"
        ref={formRef}
        onFocus={handleCheckoutFocus}
        onBlur={handleCheckoutBlur}
        onChange={handleCheckoutChange}
        onKeyDownCapture={captureCheckoutKeyDown}
        onCompositionStart={() => { composingRef.current = true; }}
        onCompositionEnd={() => { composingRef.current = false; }}
        noValidate
      >
        {proposal ? (
          <button type="button" className="button secondary" onClick={proposal.onBack} disabled={submitting}>
            ← Voltar aos produtos
          </button>
        ) : <p className="eyebrow">Pedido de atacado RosaGiro</p>}
        <h1>Entrega e pagamento</h1>
        <p>{"A equipe da RosaGiro confirma a disponibilidade dos itens após o pedido."}</p>
        {assignedFreight ? (
          <p className="cep-status" role="status">
            {proposal?.summary && proposal.freightExpired
              ? "O frete venceu. Peça a atualização à equipe e recarregue a página."
              : "Entrega por J&T Express. Informe o CEP combinado com a equipe para confirmar o frete."}
          </p>
        ) : jtEnabled && (
          <DeliveryChoice mode={mode} disabled={submitting} onChange={next => {
            if (next === mode || submitting) return;
            if ((next === "JT") !== shipping) switchAddress(next === "JT", drafts.current.delivery?.cep ?? (proposal ? "" : savedDeliveryCep()));
            chooseDelivery(next);
            setError("");
            setStepError(null);
            if (activeStep === "payment") setActiveStep("address");
          }} />
        )}
        {shipping && !proposal && !recovery && activeStep === "contact" && (
          <JtDelivery
            rate={rate}
            input={{ cep: address.cep, update: value => updateAddress("cep", value) }}
            lines={items}
            onRetry={refreshDelivery}
          />
        )}
        <ol className="checkout-stepper" aria-label={siteConfig.checkout.stepperLabel}>
          {checkoutStepCards.map((step) => (
            <li key={step.id}>
              <button
                type="button"
                className={step.active ? "is-active" : ""}
                disabled={!step.unlocked}
                aria-current={step.active ? "step" : undefined}
                onClick={() => goToStep(step.id)}
              >
                <span className="checkout-step-number" aria-hidden="true">
                  {step.complete ? "OK" : step.number}
                </span>
                <span>
                  <strong>{step.title}</strong>
                  <small>{step.complete ? siteConfig.checkout.completedLabel : step.summary}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
        {stepError ? (
          <div className="checkout-step-error" id="checkout-step-error" role="alert">
            {stepError.message}
          </div>
        ) : null}
        <fieldset className={checkoutStepClass("contact")} data-checkout-step="contact">
          <legend>
            <span>{siteConfig.checkout.steps.contact.title}</span>
            <small>{stepSummaries.contact}</small>
          </legend>
          <div className="checkout-step-body">
            <label>
              <span className="checkout-field-label">Nome ou razão social</span>
              <input
                name="name"
                autoComplete={"name"}
                value={contactValue.name}
                onChange={(event) => updateContact("name", event.target.value)}
                maxLength={80}
                {...fieldErrorAttributes("name")}
                required
              />
            </label>
            <label>
              <span className="checkout-field-label">E-mail</span>
              <input
                name="email"
                type="email"
                autoComplete={"email"}
                value={contactValue.email}
                onChange={(event) => updateContact("email", event.target.value)}
                {...fieldErrorAttributes("email")}
                required
              />
            </label>
            <label>
              <span className="checkout-field-label">WhatsApp</span>
              <input
                name="phone"
                type="tel"
                autoComplete={"tel"}
                placeholder="(11) 99999-9999"
                value={contactValue.phone}
                onChange={(event) => updateContact("phone", event.target.value)}
                {...fieldErrorAttributes("phone")}
                required
              />
            </label>
            <label>
              <span className="checkout-field-label" id="checkout-document-label">CPF ou CNPJ</span>
              <input
                name="cpf"
                inputMode="text"
                autoCapitalize="characters"
                spellCheck={false}
                value={contactValue.cpf}
                onChange={(event) => updateContact("cpf", event.target.value)}
                aria-labelledby="checkout-document-label"
                {...fieldErrorAttributes("cpf", "checkout-document-help")}
                required
              />
              <small className="checkout-field-hint" id="checkout-document-help">
                CPF com 11 dígitos ou CNPJ com 14 caracteres. O CNPJ pode conter letras.
              </small>
            </label>
            <div className="checkout-step-actions">
              <button className="button primary" type="button" onClick={goToNextStep}>
                {siteConfig.checkout.nextCta}
              </button>
            </div>
          </div>
        </fieldset>
        <fieldset className={checkoutStepClass("address")} data-checkout-step="address">
          <legend>
            <span>{addressTitle}</span>
            <small>{stepSummaries.address}</small>
          </legend>
          <div className="checkout-step-body">
            {collecting && <p>Use o endereço de faturamento. O pedido será retirado na loja.</p>}
            <div className="form-grid compact-mobile-grid cep-state-grid">
              <label>
                CEP
                <input
                  name="cep"
                  placeholder="00000-000"
                  autoComplete={"postal-code"}
                  inputMode="numeric"
                  value={address.cep}
                  onChange={(event) => updateAddress("cep", event.target.value)}
                  {...fieldErrorAttributes("cep", "checkout-cep-status")}
                  required
                />
              </label>
              <label>
                Estado
                <select name="state" value={address.state} onChange={(event) => updateAddress("state", event.target.value)} {...fieldErrorAttributes("state")} required>
                  <option value="">UF</option>
                  {states.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className={`cep-status ${cepStatus}`} id="checkout-cep-status" aria-live="polite">
              {cepMessage}
            </p>
            {shipping && <JtDelivery rate={rate} lines={items} onRetry={refreshDelivery} />}
            <label>
              Cidade <input name="city" autoComplete={"address-level2"} value={address.city} onChange={(event) => updateAddress("city", event.target.value)} {...fieldErrorAttributes("city")} required />
            </label>
            {<div className="address-search">
              <label htmlFor="address-search-input">Buscar rua pelo ViaCEP</label>
              <div className="address-search-box">
                <input
                  id="address-search-input"
                  type="search"
                  placeholder="Digite o nome da rua"
                  value={addressSearch}
                  onChange={handleAddressSearchChange}
                  onKeyDown={handleAddressSearchKeyDown}
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={addressSuggestions.length > 0}
                  aria-controls={addressSuggestions.length > 0 ? "address-suggestions" : undefined}
                  aria-activedescendant={activeSuggestionIndex >= 0 ? `address-suggestion-${activeSuggestionIndex}` : undefined}
                  autoComplete="off"
                />
                <span aria-hidden="true">Buscar</span>
              </div>
              {addressSuggestions.length > 0 ? (
                <ul className="address-suggestions" id="address-suggestions" role="listbox">
                  {addressSuggestions.map((suggestion, index) => (
                    <li
                      id={`address-suggestion-${index}`}
                      key={suggestion.placeId}
                      role="option"
                      aria-selected={index === activeSuggestionIndex}
                    >
                      <button
                        type="button"
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveSuggestionIndex(index)}
                        onClick={() => void selectAddressSuggestion(suggestion)}
                      >
                        <span className="suggestion-marker" aria-hidden="true" />
                        <span>
                          <strong>{suggestion.mainText}</strong>
                          <small>{suggestion.secondaryText || suggestion.fullText}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className={`address-search-status ${addressSearchStatus}`} aria-live="polite">
                {addressSearchMessage}
              </p>
            </div>}
            <label>
              Rua <input name="street" autoComplete={"address-line1"} value={address.street} onChange={(event) => updateAddress("street", event.target.value)} {...fieldErrorAttributes("street")} required />
            </label>
            <div className="form-grid compact-mobile-grid number-complement-grid">
              <label>
                Número <input name="number" autoComplete={"address-line2"} value={address.number} onChange={(event) => updateAddress("number", event.target.value)} {...fieldErrorAttributes("number")} required />
              </label>
              <label>
                Complemento <input name="complement" value={address.complement} onChange={(event) => updateAddress("complement", event.target.value)} />
              </label>
            </div>
            <div className="form-grid">
              <label>
                Bairro <input name="district" value={address.district} onChange={(event) => updateAddress("district", event.target.value)} {...fieldErrorAttributes("district")} required />
              </label>
            </div>
            <div className="checkout-step-actions">
              <button className="button secondary" type="button" onClick={() => goToStep("contact")}>
                {siteConfig.checkout.backCta}
              </button>
              <button className="button primary" type="button" onClick={goToNextStep} disabled={addressLookupPending || (shipping && !rate.quote)}>
                {siteConfig.checkout.nextCta}
              </button>
            </div>
          </div>
        </fieldset>
        <fieldset className={checkoutStepClass("payment")} data-checkout-step="payment">
          <legend>
            <span>{siteConfig.checkout.steps.payment.title}</span>
            <small>{stepSummaries.payment}</small>
          </legend>
          <div className="checkout-step-body">
            {collecting ? <section className="checkout-step-subsection">
              <h2>{deliveryName(mode)} · {amountLabel}</h2>
              <p>Você paga apenas os produtos à loja.</p>
            </section> : jtEnabled ? <section className="checkout-step-subsection">
              <h2>Total com frete · {amountLabel}</h2>
              <JtDelivery rate={rate} lines={items} onRetry={refreshDelivery} />
              {rate.quote && <p>Produtos e frete em um só pagamento.</p>}
            </section> : <div className="checkout-step-subsection">
              <h2>Frete cobrado separadamente</h2>
              <p className="cep-status warning" id="checkout-separate-freight-note">{separateFreightNotice}</p>
              <p>Se preferir consultar o frete antes de pagar os produtos, <WhatsAppLink href={`${buildWhatsAppBaseHref(whatsappPhone)}?text=${encodeURIComponent("Oi! Quero consultar o frete antes de pagar os produtos. Posso enviar meu CEP e a lista de itens?")}`}>peça uma estimativa pelo WhatsApp</WhatsAppLink>.</p>
              <label className="checkbox-label">
                <input
                  name="freightSeparateAccepted"
                  type="checkbox"
                  checked={freightSeparateAccepted}
                  onChange={(event) => setFreightSeparateAccepted(event.target.checked)}
                  {...fieldErrorAttributes("freightSeparateAccepted", "checkout-separate-freight-note")}
                  required
                />
                <span>Concordo que o frete será pago à parte, após eu aprovar a cotação.</span>
              </label>
            </div>}
            {previewOnly && <p role="status">Pagamento ainda não liberado. A conferência não cria um pedido.</p>}
            {!previewOnly && !paymentAvailable && (
              <p className="cep-status warning" role="alert">
                {"Confirme uma forma de pagamento disponível para continuar."}
              </p>
            )}
            {!previewOnly && (!localSimulation || !paymentAvailable) && checkoutPaymentMethods.map((method) => (
              <label className="radio-card" key={method.value}>
                <input
                  type="radio"
                  name="paymentMethod"
                  value={method.value}
                  checked={paymentMethod === method.value}
                  onChange={() => setPaymentMethod(method.value)}
                />
                <span>
                  <strong>{method.label}</strong>
                  <small>{jtEnabled && !testPayments && method.value === "SIMULATED"
                    ? "Após criar o pedido, confirme o estoque e os dados bancários com o atendimento pelo WhatsApp antes de transferir."
                    : method.description}</small>
                </span>
              </label>
            ))}
            {paysOnline ? <p>Na próxima tela, escolha Pix ou cartão e conclua o pagamento no Mercado Pago.</p> : null}
            <div className="form-error" role="alert">
              {error}
              {error === recoveryUnavailableMessage ? <p><WhatsAppLink href={recoveryWhatsAppHref}>Falar no WhatsApp</WhatsAppLink></p> : null}
            </div>
            <div className="checkout-step-actions">
              <button className="button secondary" type="button" onClick={() => goToStep("address")}>
                {siteConfig.checkout.backCta}
              </button>
              <button
                className="button primary wide"
                type="submit"
                disabled={checkingAdd || !recoveryReady || submitting || !items.length || !minimumReached || !packageReady || !freightReady || !paymentAvailable || addressLookupPending || previewOnly}
              >
                {submitting ? "Criando pedido..." : submitLabel}
              </button>
            </div>
          </div>
        </fieldset>
      </form>
      <aside className="summary-panel">
        <div className="summary-block">
          <h2>Resumo</h2>
          {proposal ? (
            <div style={{ alignItems: "center", flexWrap: "wrap" }}>
              <span>{items.length} {items.length === 1 ? "produto" : "produtos"} · {items.reduce((sum, line) => sum + line.quantity, 0)} un.</span>
              <button type="button" className="button secondary" disabled={submitting} onClick={proposal.onBack}>Conferir itens</button>
            </div>
          ) : items.map((item) => (
            <div key={cartLineKey({ slug: item.slug })}>
              <span>
                {item.packageCount} {item.referenceUnit === "lote" ? (item.packageCount === 1 ? "lote" : "lotes") : item.packageCount === 1 ? "embalagem" : "embalagens"} · {item.quantity} un. · {item.name}
                {item.packagePriceCents !== null ? (
                  <><br /><small>{money(item.packagePriceCents)} por {item.referenceUnit ?? "embalagem"}</small></>
                ) : null}
              </span>
              <strong>{money(item.lineTotalCents)}</strong>
            </div>
          ))}
          <div>
            <span>Subtotal</span>
            <strong>{money(subtotal)}</strong>
          </div>
          <div>
            <span>{collecting ? "Frete cobrado pela loja" : "Frete"}</span>
            <strong>{collecting ? money(0) : jtEnabled ? rate.quote ? money(rate.quote.freteCentavos) : rate.loading ? "Calculando…" : "A confirmar" : "Pago à parte após aprovação"}</strong>
          </div>
          <div className="summary-total">
            <span>{jtEnabled ? totalLabel : "Total no site (somente produtos)"}</span>
            <strong>{amountLabel}</strong>
          </div>
        </div>
        <MinimumOrderNotice subtotalCents={subtotal} compact />
        <StoreTrustSignals signals={trustSignals} compact />
        {!proposal && <CartCompletionRecommendations
          compact
          recommendations={recommendations}
          title={
            minimumReached
              ? siteConfig.productConversion.completionReachedTitle
              : siteConfig.productConversion.completionTitle
          }
          body={
            minimumReached
              ? siteConfig.productConversion.completionReachedBody
              : siteConfig.productConversion.completionBody
          }
        />}
        {rate.manual ? <JtDeliverySupport className="button secondary wide" cep={rate.digits} lines={items} /> :
        <WhatsAppLink href={checkoutWhatsAppHref} className="button secondary wide">
          {proposal ? "Falar com a equipe no WhatsApp" : siteConfig.whatsapp.cartCta}
        </WhatsAppLink>}
      </aside>
      <div className={hideMobileCheckoutBar ? "mobile-checkout-bar editing" : "mobile-checkout-bar"} aria-label="Resumo rápido do checkout">
        <div>
          <span>{jtEnabled ? totalLabel : siteConfig.mobilePurchase.checkoutBarLabel}</span>
          <strong>{amountLabel}</strong>
        </div>
        <button
          className="button primary"
          type="button"
          disabled={
            !recoveryReady ||
            submitting ||
            !items.length ||
            !minimumReached ||
            !packageReady ||
            checkingAdd ||
            (activeStep !== "contact" && addressLookupPending) ||
            (activeStep === "payment" && (!freightReady || !paymentAvailable || previewOnly)) || (activeStep === "address" && shipping && !rate.quote)
          }
          onClick={handleMobileCheckoutAction}
        >
          {submitting ? "Criando..." : mobileCheckoutActionLabel}
        </button>
      </div>
    </section>
  );
}
