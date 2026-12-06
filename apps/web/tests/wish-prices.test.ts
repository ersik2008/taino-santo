import { strict as assert } from "node:assert";
import { test } from "node:test";
import { actions } from "../src/server/input";
import { checkWishlistPrices, matchingProduct, previewWishPrice, readProductPrice } from "../src/server/wish-prices";

const group = "abc00000-0000-4000-8000-000000000001";
const card = (id: number) => `https://kaspi.kz/shop/p/item-${id}/`;
const wish = { title: "iPhone 16", note: "", link: "", estimatedPrice: 3000 };
const wishlist = (...items: typeof wish[]) => ({ items, avoid: "", sizes: "" });

function product(title: string, amount: number, currency = "KZT", availability = "InStock") {
  const data = { "@graph": [{ "@type": "Product", name: title, offers: {
    "@type": "Offer", price: String(amount), priceCurrency: currency, availability
  } }] };
  return `<script type='application/ld+json'>${JSON.stringify(data)}</script>`;
}

const page = (html: string) => new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });

test("a wishlist write requires valid money and discards client-supplied price evidence", () => {
  const input = { action: "wishes", group, currency: "KZT" };
  for (const estimatedPrice of [undefined, "3000", 0, -1, 2.001, Infinity, 1e11]) {
    assert.equal(actions.safeParse({ ...input, wishes: { ...wishlist(), items: [{ ...wish, estimatedPrice }] } }).success, false);
  }
  const saved = actions.parse({ ...input, wishes: { ...wishlist(), items: [{
    ...wish, estimatedPrice: 0.01, marketPrice: 1, priceCurrency: "USD", linkMatches: true, status: "within_budget"
  }] } });
  assert.equal(saved.action, "wishes");
  assert.deepEqual(saved.wishes.items, [{ ...wish, estimatedPrice: 0.01 }]);
});

test("reads advertised product prices only in the requested currency and ignores unavailable stock", () => {
  assert.deepEqual(readProductPrice(product("Наушники", 15000), "KZT"), { title: "Наушники", amount: 15000 });
  assert.equal(readProductPrice(product("Наушники", 10, "USD"), "KZT"), null);
  assert.equal(readProductPrice(product("Наушники", 15000, "KZT", "OutOfStock"), "KZT"), null);
  assert.equal(readProductPrice("<html>10 000 ₸</html>", "KZT"), null);
});

test("only direct supported product pages are fetched and mismatched items are reported", async () => {
  const links: string[] = [];
  const request: typeof fetch = async (url, options) => {
    links.push(String(url));
    assert.equal(options?.redirect, "error");
    return page(product("Чехол для iPhone 16", 2800));
  };
  for (const link of ["http://kaspi.kz/shop/p/item-1/", "https://kaspi.kz.example/shop/p/item-1/", "https://kaspi.kz/shop/search/", "https://kaspi.kz:8443/shop/p/item-1/"]) {
    assert.deepEqual(await previewWishPrice(link, wish.title, "KZT", request), { quote: null, matches: false });
  }
  const result = await previewWishPrice(card(1) + "?tracking=1", wish.title, "KZT", request);
  assert.equal(result.matches, false);
  assert.equal(result.quote?.title, "Чехол для iPhone 16");
  assert.deepEqual(links, [card(1)]);
  assert.equal(matchingProduct("Чехол iPhone 16", "Чехол для iPhone 16"), true);
  assert.equal(matchingProduct("iPhone 16", "Apple iPhone 15"), false);
});

test("looks up the product title independently of the entered estimate and ignores duplicate listings and accessories", async () => {
  let searches = 0;
  const request: typeof fetch = async url => {
    const link = String(url);
    if (link.startsWith("https://serpapi.com/search.json?")) {
      searches++;
      const query = new URL(link).searchParams.get("q");
      assert.equal(query, "site:kaspi.kz/shop/p/ iphone 16");
      return Response.json({ organic_results: [1, 1, 2, 3, 4].map(id => ({ link: card(id) })) });
    }
    if (link === card(1)) return page(product("Чехол iPhone 16", 1000));
    if (link === card(2)) return page(product("Apple iPhone 16", 400000));
    if (link === card(3)) return page(product("Apple iPhone 16 белый", 425000));
    return page(product("Apple iPhone 15", 50000));
  };
  const { items } = await checkWishlistPrices(wishlist({ ...wish, link: card(1) }, wish), "KZT", request, "test-key");
  assert.equal(searches, 1);
  assert.equal(items[0].estimatedPrice, 3000);
  assert.equal(items[0].linkMatches, false);
  assert.equal(items[0].marketPrice, 425000);
  assert.equal(items[1].marketPrice, 425000);
});

test("an outage or absent credentials yield no invented price", async () => {
  const unavailable: typeof fetch = async () => { throw new Error("network unavailable"); };
  const { items } = await checkWishlistPrices(wishlist({ ...wish, link: card(1) }), "KZT", unavailable, "test-key");
  assert.equal(items[0].linkQuote, null);
  assert.equal(items[0].marketPrice, null);
  const noKey = await checkWishlistPrices(wishlist(wish), "KZT", async () => assert.fail("unexpected outgoing request"), "");
  assert.equal(noKey.items[0].marketPrice, null);
});
