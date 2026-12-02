import * as cheerio from 'cheerio';
import type { SearchProductSummary } from '../types/index.js';
import { extractShopeeIds, normalizeShopeeUrl } from '../queue/queue-manager.js';
import {
  cleanText,
  parseDiscountPercent,
  parseFloatText,
  parsePriceRange,
  parseSoldInfo,
  parseVndPrice,
} from './parse-utils.js';

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    const cleaned = cleanText(v);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function collectCardTexts($card: cheerio.Cheerio<any>, $: cheerio.CheerioAPI): string[] {
  const texts: string[] = [];
  $card.find('span, div, p, img').each((_, el) => {
    const tag = ((el as { tagName?: string }).tagName ?? '').toLowerCase();
    if (tag === 'img') {
      const alt = cleanText($(el).attr('alt'));
      if (alt) texts.push(alt);
      return;
    }
    if ($(el).children().length > 0) return;
    const t = cleanText($(el).text());
    if (t) texts.push(t);
  });
  return uniqueStrings(texts);
}

function parseCardPrices(texts: string[], $card: cheerio.Cheerio<any>) {
  const vndTexts = texts.filter((t) => /₫|\d{1,3}(?:[.,]\d{3})+/.test(t));
  const fullText = cleanText($card.text()) ?? '';
  const discountCandidates = [fullText, ...texts]
    .map((t) => {
      const m = t.match(/-?\s*(\d{1,2})\s*%/);
      if (!m) return null;
      const n = Number.parseInt(m[1], 10);
      return Number.isFinite(n) ? n : null;
    })
    .filter((v): v is number => v !== null);
  const discount_percent = discountCandidates.length > 0 ? discountCandidates[0] : null;

  const rangeText = vndTexts.find((t) => t.includes('-') && /₫/.test(t));
  if (rangeText) {
    const range = parsePriceRange(rangeText);
    return {
      price: range.price,
      price_min: range.price_min,
      price_max: range.price_max,
      price_before_discount: null,
      price_after_discount: range.price ?? range.price_min,
      discount_percent,
    };
  }

  const prices: number[] = [];
  for (const t of vndTexts) {
    const matches = t.match(/₫\s*\d[\d.,]*|\d[\d.,]*\s*₫/g);
    if (matches) {
      for (const m of matches) {
        const p = parseVndPrice(m);
        if (p !== null) prices.push(p);
      }
      continue;
    }
    const p = parseVndPrice(t);
    if (p !== null) prices.push(p);
  }
  const uniquePrices = Array.from(new Set(prices)).sort((a, b) => a - b);

  let price_before_discount: number | null = null;
  let price_after_discount: number | null = null;
  if (uniquePrices.length >= 2) {
    price_before_discount = uniquePrices[uniquePrices.length - 1];
    price_after_discount = uniquePrices[0];
  } else if (uniquePrices.length === 1) {
    price_after_discount = uniquePrices[0];
  }

  const price = price_after_discount;
  return {
    price,
    price_min: price,
    price_max: price,
    price_before_discount,
    price_after_discount,
    discount_percent,
  };
}

function parseCardSold(texts: string[]) {
  const soldText = texts.find((t) => /(đã bán|\bsold\b)/i.test(t) && t.length < 60) ?? null;
  return parseSoldInfo(soldText);
}

function parseCardRating(texts: string[]) {
  for (const t of texts) {
    if (/^[0-5](?:[.,]\d)?$/.test(t)) {
      const r = parseFloatText(t);
      if (r !== null && r >= 0 && r <= 5) return r;
    }
  }
  return null;
}

function parseCardLocation(texts: string[], $card: cheerio.Cheerio<any>) {
  const bySelector = cleanText($card.find('[data-sqe="location"], div[class*="location"]').first().text());
  if (bySelector) return bySelector;
  const candidates = texts.filter((t) =>
    t.length < 60 &&
    /(tp\.|thành phố|hà nội|hồ chí minh|đà nẵng|cần thơ|hải phòng|tỉnh|việt nam|vietnam)/i.test(t) &&
    !/(sold|đã bán|₫|%)/i.test(t),
  );
  return candidates[candidates.length - 1] ?? null;
}

function parseCardShippingTime(texts: string[]) {
  const timeText = texts.find((t) =>
    t.length < 40 &&
    /(\d+\s*(day|days|ngày|giờ|hour|hours)|same day|hôm nay)/i.test(t) &&
    !/(đã bán|sold)/i.test(t),
  );
  return timeText ?? null;
}

function parseCardBadges(texts: string[], $card: cheerio.Cheerio<any>) {
  const badges = new Set<string>();
  const shopTypeCandidates: string[] = [];

  $card.find('img').each((_, img) => {
    const alt = cleanText($card.find(img).attr('alt'));
    if (alt) {
      if (/mall/i.test(alt)) shopTypeCandidates.push('Mall');
      if (/yêu thích\+/i.test(alt)) shopTypeCandidates.push('Yêu thích+');
      else if (/yêu thích|preferred/i.test(alt)) shopTypeCandidates.push('Yêu thích');
    }
  });

  for (const t of texts) {
    if (/^mall$/i.test(t) || /\bmall\b/i.test(t)) shopTypeCandidates.push('Mall');
    if (/yêu thích\+/i.test(t) || /preferred\+/i.test(t)) shopTypeCandidates.push('Yêu thích+');
    else if (/yêu thích/i.test(t) || /preferred/i.test(t)) shopTypeCandidates.push('Yêu thích');

    if (/voucher/i.test(t) && t.length < 40) badges.add('Voucher');
    if (/free gift|quà tặng/i.test(t) && t.length < 40) badges.add('Free Gift');
    if (/installment|trả góp/i.test(t) && t.length < 40) badges.add('Installment');
    if (/freeship|free ship|miễn phí vận chuyển/i.test(t) && t.length < 60) badges.add('Freeship');
    if (/giảm\s*\d+%|-\d+%/i.test(t) && t.length < 30) badges.add('Giảm giá');
  }

  const shop_type = shopTypeCandidates.includes('Mall')
    ? 'Mall'
    : shopTypeCandidates.includes('Yêu thích+')
      ? 'Yêu thích+'
      : shopTypeCandidates.includes('Yêu thích')
        ? 'Yêu thích'
        : null;

  if (shop_type) badges.add(shop_type);
  return { shop_type, badges: Array.from(badges) };
}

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

    const texts = collectCardTexts($card, $);
    const priceInfo = parseCardPrices(texts, $card);
    const soldInfo = parseCardSold(texts);
    const rating = parseCardRating(texts);
    const location = parseCardLocation(texts, $card);
    const shipping_time = parseCardShippingTime(texts);
    const { shop_type, badges } = parseCardBadges(texts, $card);
    const imageUrl = $card.find('img').first().attr('src') ?? null;

    results.push({
      product_id: productId,
      shop_id: shopId,
      name,
      url: absoluteUrl,
      normalized_url: normalizedUrl,
      price: priceInfo.price,
      price_min: priceInfo.price_min,
      price_max: priceInfo.price_max,
      price_before_discount: priceInfo.price_before_discount,
      price_after_discount: priceInfo.price_after_discount,
      discount_percent: priceInfo.discount_percent,
      sold_count: soldInfo.sold_count,
      sold_display: soldInfo.sold_display,
      sold_period: soldInfo.sold_period,
      rating,
      location,
      shipping_time,
      shop_type,
      badges,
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
