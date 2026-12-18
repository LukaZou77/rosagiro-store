export function foldSearch(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
const aliases: Record<string, string[]> = {
  rimel: ["mascara de cilios", "mascara para cilios", "mascara cilios"],
  mascara: ["mascara"], "beauty blender": ["esponja"], blender: ["esponja"],
  lipstick: ["batom"], gloss: ["brilho labial"], iluminador: ["highlighter"],
  base: ["foundation"], delineador: ["eyeliner"], "lip oil": ["oleo labial"],
  "sabonete facial": ["gel de limpeza"], "agua micelar": ["solucao micelar"]
};
export function termsFor(q: string) {
  const word = foldSearch(q);
  return word ? Array.from(new Set([word, ...(Object.hasOwn(aliases, word) ? aliases[word] : [])])) : [];
}

// A single typo may suggest a different item, never select it for the buyer.
export function nearTerm(a: string, b: string) {
  if (a === b || a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length !== b.length) return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i+1] && b[i] === a[i+1] && a.slice(i+2) === b.slice(i+2));
}
export type Suggestion = {slug:string; name:string; brand:string; photo:string; pieces:number|null};
export type SearchAnswer = {products: Suggestion[]; correction?:string};
