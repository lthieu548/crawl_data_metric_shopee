import * as cheerio from 'cheerio';
import type { SearchProductSummary } from '../types/index.js';
import { extractShopeeIds, normalizeShopeeUrl } from '../queue/queue-manager.js';
import { cleanText, parseFloatText, parsePriceRange, parseSoldInfo } from './parse-utils.js';

export function parseSearchHtml(
  html: string,
  keyword: string | null,
  pageNumber: number,
  origin = 'https://shopee.vn',
): SearchProductSummary[] {
  const $ = cheerio.load(html);
  const results: SearchProductSummary[] = [];
  const seenUrls = new Set<string>();

  const cardSelector =
    'li.shopee-search-item-result__item, [data-sqe="item"], ul.shopee-search-item-result__items > li';

  $(cardSelector).each((idx, card) => {
    const $card = $(card);
    const linkEl = $card
      .find('a[data-sqe="link"], a[href*="-i."], a[href*="/product/"]')
      .first();
    const href = linkEl.attr('href') ?? $card.closest('a').attr('href');
    if (!href) return;

    let absoluteUrl: string;
    try {
      absoluteUrl = new URL(href, origin).href;
    } catch {
      return;
    }

    const normalizedUrl = normalizeShopeeUrl(absoluteUrl);
    if (seenUrls.has(normalizedUrl)) return;
    seenUrls.add(normalizedUrl);

    const { shopId, productId } = extractShopeeIds(absoluteUrl);

    const name =
      cleanText($card.find('[data-sqe="name"]').first().text()) ??
      cleanText($card.find('div[class*="line-clamp"]').first().text()) ??
      cleanText(linkEl.attr('title')) ??
      null;

    // Price text from card
    let priceRaw: string | null = null;
    $card.find('span, div').each((_, el) => {
      if (priceRaw) return;
      const t = cleanText($(el).text());
      if (t && /^₫\s*\d/.test(t) && t.length < 40) {
        priceRaw = t;
      }
    });
    const { price, price_min, price_max } = parsePriceRange(priceRaw);

    // Sold display
    let soldRaw: string | null = null;
    $card.find('div, span').each((_, el) => {
      if (soldRaw) return;
      const t = cleanText($(el).text());
      if (t && /đã bán/i.test(t) && t.length < 40) {
        soldRaw = t;
      }
    });
    const { sold_display } = parseSoldInfo(soldRaw);

    // Rating
    let rating: number | null = null;
    $card.find('div, span').each((_, el) => {
      if (rating !== null) return;
      const t = cleanText($(el).text());
      if (t && /^[0-5][.,]\d$/.test(t)) {
        rating = parseFloatText(t);
      }
    });

    const location =
      cleanText($card.find('[data-sqe="location"], div[class*="location"]').first().text()) ??
      null;

    let shopType: string | null = null;
    const cardText = $card.text();
    if (/mall/i.test(cardText)) shopType = 'Mall';
    else if (/yêu thích\+/i.test(cardText)) shopType = 'Yêu thích+';
    else if (/yêu thích/i.test(cardText)) shopType = 'Yêu thích';

    const imageUrl = $card.find('img').first().attr('src') ?? null;

    results.push({
      product_id: productId,
      shop_id: shopId,
      name,
      url: absoluteUrl,
      normalized_url: normalizedUrl,
      price,
      price_min,
      price_max,
      sold_display,
      rating,
      location,
      shop_type: shopType,
      image_url: imageUrl,
      source: {
        keyword,
        page: pageNumber,
        position: idx + 1,
      },
    });
  });

  return results;
}
