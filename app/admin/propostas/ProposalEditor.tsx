"use client";

import { useRef, useState, type FormEvent } from "react";
import { Link2, Package, Plus, Search, Trash2 } from "lucide-react";
import { useAdminLanguage } from "@/components/AdminLanguageProvider";
import { money } from "@/lib/money";
import { wholesaleMinimumOrderCents } from "@/lib/site-config";
import { MAX_WHOLESALE_ORDER_TOTAL_CENTS } from "@/lib/wholesale-order";
import { saveProposalPreview, searchProposalProducts } from "./actions";
import { ProposalHistory, type HistoryProps } from "./ProposalHistory";
import styles from "./proposals.module.css";

type Results = NonNullable<Awaited<ReturnType<typeof searchProposalProducts>>>;
type Product = Results["products"][number];
type Draft = Pick<Product, "code" | "name" | "brand" | "image"> & {
  id: number;
  productSlug?: string;
  needsCode: boolean;
  pieces: string;
  packs: string;
  price: string;
};

function toEntry(line: Draft) {
  const packagePieces = Number(line.pieces);
  const quantity = Number(line.packs) * packagePieces;
  const [whole, fraction = ""] = line.price.split(/[.,]/);
  const packagePriceCents = /^\d{1,6}([.,]\d{1,2})?$/.test(line.price)
    ? Number(whole) * 100 + Number(fraction.padEnd(2, "0")) : 0;
  return {
    productSlug: line.productSlug, code: line.code, name: line.name, brand: line.brand,
    quantity, packagePieces, packagePriceCents
  };
}

function Picture({ src }: { src: string }) {
  return src ? <img className={styles.photo} width={48} height={48} src={src} alt="" />
    : <span className={styles.photo}><Package size={22} aria-hidden /></span>;
}

export function ProposalEditor(props: HistoryProps) {
  const { t } = useAdminLanguage();
  const nextId = useRef(0);
  const [lines, setLines] = useState<Draft[]>([]);
  const [results, setResults] = useState<Results | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [error, setError] = useState("");
  const [days, setDays] = useState("7");
  const [created, setCreated] = useState("");
  const entries = lines.map(toEntry);
  const codes = new Set<string>();
  const amounts = entries.map(({ quantity, packagePieces, packagePriceCents }) => {
    if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(packagePieces) ||
        packagePieces < 1 || quantity < 1 || quantity > 10000 || quantity % packagePieces ||
        packagePriceCents < 1 || packagePriceCents > 10000000) return 0;
    return quantity / packagePieces * packagePriceCents;
  });
  const missing = entries.some(entry => !entry.code.trim() || !entry.name.trim() || !entry.brand.trim());
  const duplicate = entries.some(entry => {
    if (entry.productSlug) return false;
    const code = entry.code.trim().toUpperCase();
    if (codes.has(code)) return true;
    codes.add(code);
    return false;
  });
  const total = amounts.reduce((sum, amount) => amount + sum, 0);
  const incomplete = amounts.includes(0);
  const warning = !lines.length ? ""
    : missing ? t("Preencha o código, o nome e a marca de cada produto.", "请补全每款商品的货号、名称和品牌。")
    : duplicate ? t("Junte os itens manuais com o mesmo código.", "请合并相同货号的手动商品。")
    : incomplete ? t("Confira a embalagem, a quantidade (até 10.000 un.) e o preço por embalagem.", "请核对每包件数、包数（每款共至多 10,000 件）和整包价。")
    : total > MAX_WHOLESALE_ORDER_TOTAL_CENTS ? t("O total ultrapassa o limite do pedido.", "金额超过订单上限。")
    : total < wholesaleMinimumOrderCents ? t("Faltam ", "距离起订额还差 ") + money(wholesaleMinimumOrderCents - total) + t(" para o mínimo.", "。") : "";

  async function search(page: number) {
    if (searching || !query.trim()) return;
    setSearching(true);
    setSearchError("");
    try {
      const found = await searchProposalProducts(query.trim(), page);
      setResults(found);
      if (!found?.products.length) setSearchError(t("Nenhum produto encontrado.", "没有找到商品。"));
    } catch {
      setSearchError(t("Não foi possível buscar. Tente novamente.", "搜索失败，请重试。"));
    } finally {
      setSearching(false);
    }
  }

  function add(product?: Product) {
    if (lines.length >= 100 || saving) return;
    const id = nextId.current++;
    const line = {
      id, productSlug: product?.productSlug, code: product?.code || "", needsCode: !product?.code,
      name: product?.name || "", brand: product?.brand || "", image: product?.image || "",
      packs: "1", pieces: product?.packagePieces?.toString() || "",
      price: product?.packagePriceCents ? (product.packagePriceCents / 100).toFixed(2).replace(".", ",") : ""
    };
    setLines(current => [line, ...current]);
    setError("");
    setCreated("");
    if (!product) window.requestAnimationFrame(() => document.getElementById("code-" + id)?.focus());
  }

  function edit(id: number, changes: Partial<Draft>) {
    setLines(current => current.map(line => line.id === id ? { ...line, ...changes } : line));
    setError("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || !lines.length || warning) return;
    setSaving(true);
    setError("");
    try {
      const result = await saveProposalPreview(entries, Number(days));
      if (result.token) {
        setCreated(result.token);
        setLines([]);
        setResults(null);
        setQuery("");
        window.requestAnimationFrame(() => document.getElementById("links")?.scrollIntoView({ block: "start" }));
      } else {
        setError(result.error === "catalog"
          ? t("Um produto mudou ou saiu do catálogo. Remova e busque o item novamente.", "商品已变更或下架，请移除后重新搜索。")
          : t("Confira os dados dos produtos e a validade do link.", "请核对商品信息和有效期。"));
      }
    } catch {
      setError(t("Falha ao confirmar a criação. Verifique os links recentes antes de repetir.", "未能确认生成结果，重试前请先检查最近生成的链接。"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={styles.workspace}>
      <div className={styles.layout}>
        <section className={"admin-panel " + styles.search}>
          <div className={styles.between}>
            <h2>{t("Catálogo", "商品目录")}</h2>
            <a href="#links">{t("Links recentes", "最近生成的链接")}</a>
          </div>
          <form className={styles.searchForm} onSubmit={event => { event.preventDefault(); void search(1); }}>
            <input aria-label={t("Buscar produto", "搜索商品")} value={query} maxLength={100} required disabled={searching || saving}
              placeholder={t("Código, nome ou marca", "货号、名称或品牌")} onChange={e => { setQuery(e.target.value); setResults(null); setSearchError(""); }} />
            <button type="submit" className="button primary" disabled={!query.trim() || searching || saving}>
              <Search size={16} />{searching ? t("Buscando…", "搜索中…") : t("Buscar", "搜索")}
            </button>
          </form>
          <button type="button" className="button secondary" disabled={lines.length >= 100 || saving} onClick={() => add()}>
            <Plus size={16} />{t("Adicionar produto manualmente", "手动添加商品")}
          </button>
          {searchError && <p role="status">{searchError}</p>}
          {results && results.products.length > 0 && <>
            <div className={styles.results}>
              {results.products.map(product => {
                const selected = lines.some(line => line.productSlug === product.productSlug);
                return (
                  <button key={product.productSlug} type="button" className={styles.result} disabled={!product.available || selected || saving || lines.length >= 100} onClick={() => add(product)}>
                    <Picture src={product.image} />
                    <span className={styles.meta}>
                      <small>{[product.brand, product.code].filter(Boolean).join(" · ")}</small>
                      <strong>{product.name}</strong>
                      <span>{!product.available ? t("Indisponível para compra no site", "暂不支持在线下单") : product.packagePieces && product.packagePriceCents
                        ? product.packagePieces + t(" un. · ", " 件 · ") + money(product.packagePriceCents)
                        : t("Confirmar embalagem e preço", "需核对包装和价格")}</span>
                    </span>
                    {selected ? <b>{t("Na lista", "已添加")}</b> : product.available && <Plus size={18} />}
                  </button>
                );
              })}
            </div>
            {results.totalPages > 1 && <div className={styles.between}>
              <button type="button" className="button secondary" disabled={searching || saving || results.page <= 1} onClick={() => search(results.page - 1)}>{t("Anterior", "上一页")}</button>
              <small>{results.page} / {results.totalPages}</small>
              <button type="button" className="button secondary" disabled={searching || saving || results.page >= results.totalPages} onClick={() => search(results.page + 1)}>{t("Próxima", "下一页")}</button>
            </div>}
          </>}
        </section>

        <form className={"admin-panel " + styles.editor} onSubmit={save}>
          <div className={styles.between}>
            <h2>{t("Lista do cliente", "客户清单")}</h2>
            <span aria-live="polite">{lines.length} / 100 {t("itens", "款")}</span>
          </div>
          <p>{t("Use o preço da embalagem inteira. Alterações valem apenas para este link.", "按整包填写议定价。本次调整仅对该链接生效。")}</p>
          {!lines.length && <div className={styles.empty}><Package size={27} />{t("Busque um produto ou inclua um item manual.", "搜索或手动添加第一款商品。")}</div>}
          {lines.map((line, index) => (
            <fieldset className={styles.line} key={line.id} disabled={saving}>
              <div className={styles.row}>
                <Picture src={line.image} />
                <div className={styles.identity}>
                  {line.productSlug ? <><small>{line.brand} · {line.code}</small><strong>{line.name}</strong></> : <strong>{t("Produto manual", "手动商品")}</strong>}
                </div>
                <button className={styles.remove} type="button" aria-label={t("Remover ", "移除 ") + (line.name || line.code || (index + 1))}
                  onClick={() => { setLines(lines.filter(item => item.id !== line.id)); setError(""); }}><Trash2 size={16} /></button>
              </div>
              {line.needsCode && <div className={styles.details}>
                <label>{t("Código", "货号")}<input id={"code-" + line.id} required maxLength={80} value={line.code} onChange={e => edit(line.id, { code: e.target.value })} /></label>
                {!line.productSlug && <>
                  <label>{t("Marca", "品牌")}<input required maxLength={100} value={line.brand} onChange={e => edit(line.id, { brand: e.target.value })} /></label>
                  <label>{t("Nome", "商品名称")}<input required maxLength={200} value={line.name} onChange={e => edit(line.id, { name: e.target.value })} /></label>
                </>}
              </div>}
              <div className={styles.fields}>
                <label>{t("Un./emb.", "每包件数")}<input required type="number" inputMode="numeric" min="1" max="10000" step="1" value={line.pieces} onChange={e => edit(line.id, { pieces: e.target.value })} /></label>
                <label>{t("Embalagens", "包数")}<input required type="number" inputMode="numeric" min="1" max="10000" step="1" value={line.packs} onChange={e => edit(line.id, { packs: e.target.value })} /></label>
                <label>{t("R$ por emb.", "整包价 R$")}<input required inputMode="decimal" maxLength={9} placeholder="0,00" value={line.price} onChange={e => edit(line.id, { price: e.target.value })} /></label>
              </div>
              <div className={styles.between}>
                <small>{entries[index].quantity || 0} {t("unidades", "件")}</small>
                <strong>{amounts[index] ? money(amounts[index]) : "—"}</strong>
              </div>
            </fieldset>
          ))}
          <div className={styles.summary}>
            <div className={styles.between}>
              <span>{t("Subtotal sem frete", "商品小计（不含运费）")}</span>
              <strong aria-live="polite">{incomplete ? "—" : money(total)}</strong>
            </div>
            {warning && <p role="status">{warning}</p>}
            {error && <p role="alert">{error}</p>}
            <div className={styles.between}>
              <label className={styles.duration}>{t("Validade em dias", "有效天数")}<input required type="number" min="1" max="30" step="1" value={days} disabled={saving} onChange={e => setDays(e.target.value)} /></label>
              <button className="button primary" type="submit" disabled={saving || searching || !lines.length || !!warning}>
                <Link2 size={16} />{saving ? t("Criando…", "生成中…") : t("Criar link de conferência", "生成核对链接")}
              </button>
            </div>
          </div>
        </form>
      </div>
      <ProposalHistory {...props} created={created} />
    </div>
  );
}
