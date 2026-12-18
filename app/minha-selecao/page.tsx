import { StoreShell } from "@/components/StoreShell";
import { getCategories } from "@/lib/catalog";
import { noIndexMetadata } from "@/lib/seo";
import { Selection } from "./Selection";
import { selectionCards } from "./cards";

// Register the card tree in this page's server graph as well as the action.
async function loadCardsAction(keys: string[]) {
  "use server";
  return selectionCards(keys);
}

export const metadata = noIndexMetadata("Minha seleção", "Seus favoritos e produtos vistos recentemente na RosaGiro.");

export default async function SelectionPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const [categories, params] = await Promise.all([getCategories(), searchParams]);
  return <StoreShell categories={categories}>
    <Selection loadCardsAction={loadCardsAction} tab={params.aba === "recentes" ? "recent" : "favorites"} />
  </StoreShell>;
}
