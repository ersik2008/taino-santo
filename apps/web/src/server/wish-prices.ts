import type { PriceQuote, WishlistInput, WishPricePreview } from "@/model";

const store = "https://kaspi.kz";
const maxMoney = 9_999_999_999.99;
const maxPageBytes = 1_500_000;

function productUrl(link: string) {
  const url = URL.parse(link);
  // Fetch only public product cards on a fixed origin. Drop user-supplied query data and never follow redirects.
  if (url?.origin !== store || url.username || url.password || !/^\/shop\/p\/[a-z0-9-]+-\d+\/?$/i.test(url.pathname)) return null;
  return store + url.pathname.replace(/\/?$/, "/");
}

async function boundedText(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let bytes = 0, result = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return result + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxPageBytes) return "";
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

function productNodes(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(productNodes);
  if (!value || typeof value !== "object") return [];
  const node = value as Record<string, unknown>;
  return [node, ...productNodes(node["@graph"])];
}

export function readProductPrice(html: string, currency: string): PriceQuote | null {
  for (const [, json] of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try {
      const products = productNodes(JSON.parse(json)).filter(node => [node["@type"]].flat().includes("Product"));
      if (products.length !== 1) continue;
      const { name, offers } = products[0];
      if (typeof name !== "string" || !name.trim()) continue;
      const amounts = [offers].flat().flatMap(value => {
        if (!value || typeof value !== "object") return [];
        const offer = value as Record<string, unknown>;
        if (offer.priceCurrency !== currency || (offer["@type"] !== "Offer" && offer["@type"] !== "AggregateOffer")) return [];
        if (typeof offer.availability === "string" && !/(?:^|\/)InStock$/.test(offer.availability)) return [];
        const raw = offer["@type"] === "AggregateOffer" ? offer.lowPrice : offer.price;
        if (typeof raw !== "number" && (typeof raw !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(raw))) return [];
        const amount = Number(raw);
        return amount >= 0.01 && amount <= maxMoney ? [Number(amount.toFixed(2))] : [];
      });
      if (amounts.length) {
        const title = name.replace(/&#43;|&plus;/g, "+").replace(/&amp;/g, "&").replace(/&quot;/g, '"').trim().slice(0, 200);
        return { title, amount: Math.min(...amounts) };
      }
    } catch { /* Try the next structured data block. */ }
  }
  return null;
}

const tokens = (title: string): string[] => title.normalize("NFKC").toLowerCase().replace(/ё/g, "е").match(/[\p{L}\p{N}]+/gu) ?? [];
const accessory = /^(?:чех|кейс|кабел|стекл|пленк|креплен|держател|накладк|адаптер|заряд|ремеш|қап|case|cover|cable|protector|charger|strap|adapter|mount)/;

export function matchingProduct(requested: string, product: string) {
  const query = tokens(requested);
  const candidate = tokens(product);
  return query.length > 0 && query.every(word => candidate.includes(word)) &&
    (!candidate.some(word => accessory.test(word)) || query.some(word => accessory.test(word)));
}

async function fetchProduct(url: string, currency: string, signal: AbortSignal, request: typeof fetch) {
  try {
    const response = await request(url, { redirect: "error", cache: "no-store", signal });
    if (response.ok && response.headers.get("content-type")?.includes("text/html")) {
      return readProductPrice(await boundedText(response), currency);
    }
    void response.body?.cancel().catch(() => {});
  } catch { /* Unavailable stores leave the price unconfirmed. */ }
  return null;
}

export async function previewWishPrice(link: string, title: string, currency: string, request = fetch): Promise<WishPricePreview> {
  const url = productUrl(link);
  const quote = url ? await fetchProduct(url, currency, AbortSignal.timeout(3500), request) : null;
  return { quote, matches: Boolean(quote && (!title || matchingProduct(title, quote.title))) };
}

async function marketPrice(title: string, currency: string, signal: AbortSignal, request: typeof fetch, apiKey?: string) {
  if (!apiKey || currency !== "KZT") return null;
  const url = new URL("https://serpapi.com/search.json");
  url.search = new URLSearchParams({ engine: "google", gl: "kz", hl: "ru", api_key: apiKey,
    q: `site:kaspi.kz/shop/p/ ${tokens(title).join(" ")}` }).toString();
  try {
    const response = await request(url, { redirect: "error", cache: "no-store", signal });
    if (!response.ok) { void response.body?.cancel().catch(() => {}); return null; }
    const { organic_results } = JSON.parse(await boundedText(response));
    if (!Array.isArray(organic_results)) return null;
    const cards = new Map<string, string>();
    for (const result of organic_results) {
      const card = typeof result?.link === "string" ? productUrl(result.link) : null;
      const id = card?.match(/-(\d+)\/$/)?.[1];
      if (card && id) cards.set(id, card);
      if (cards.size === 5) break;
    }
    // Use several comparable product cards, never a price inferred by the search provider.
    const prices = (await Promise.all([...cards.values()].map(card => fetchProduct(card, currency, signal, request))))
      .flatMap(quote => quote && matchingProduct(title, quote.title) ? [quote.amount] : []).sort((a, b) => a - b);
    return prices.length >= 2 ? prices[Math.floor(prices.length / 2)] : null;
  } catch { return null; }
}

export async function checkWishlistPrices(wishes: WishlistInput, currency: string, request = fetch, apiKey = process.env.WISH_PRICE_SERPAPI_KEY) {
  const signal = AbortSignal.timeout(7000);
  const pages = new Map<string, Promise<PriceQuote | null>>();
  const searches = new Map<string, Promise<number | null>>();
  const items = await Promise.all(wishes.items.map(async item => {
    const card = productUrl(item.link);
    if (card && !pages.has(card)) pages.set(card, fetchProduct(card, currency, signal, request));
    const title = tokens(item.title).join(" ");
    if (title && !searches.has(title)) searches.set(title, marketPrice(title, currency, signal, request, apiKey));
    const [quote, estimate] = await Promise.all([card ? pages.get(card) : null, searches.get(title)]);
    const linkMatches = Boolean(quote && matchingProduct(item.title, quote.title));
    return { ...item, priceCurrency: currency, linkQuote: quote ?? null, linkMatches, marketPrice: estimate ?? null };
  }));
  return { ...wishes, items };
}
