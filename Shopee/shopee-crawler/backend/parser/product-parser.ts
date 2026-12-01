import * as cheerio from 'cheerio';
import type {
  ProductRecord,
  ShopInfo,
  SourceInfo,
  VariantAvailability,
  VariantGroup,
} from '../types/index.js';
import { nowIso } from '../storage/file-storage.js';
import { extractShopeeIds, normalizeShopeeUrl } from '../queue/queue-manager.js';
import {
  cleanText,
  parseDiscountPercent,
  parseFloatText,
  parseIntegerText,
  parsePriceRange,
  parseSoldInfo,
  parseVndPrice,
} from './parse-utils.js';

export interface ProductParseInput {
  jobId: string;
  url: string;
  productId: string | null;
  shopId: string | null;
  source: SourceInfo;
  htmlPath: string | null;
  popoverText?: string | null;
}

const VND_REGEX = /(?:₫\s*\d{1,3}(?:[.,]\d{3})+|\d{1,3}(?:[.,]\d{3})+\s*₫)/;

export function parsePriceBreakdownPopoverText(text: string | null | undefined): {
  original_price: number | null;
  product_discount: number | null;
  voucher_discount: number | null;
  estimated_price: number | null;
} {
  if (!text) {
    return {
      original_price: null,
      product_discount: null,
      voucher_discount: null,
      estimated_price: null,
    };
  }

  const origMatch = text.match(/(?:original price|giá gốc)\s*[:\-]?\s*([₫\d.,]+\s*₫?)/i);
  const prodDiscMatch = text.match(/(?:product discount|giảm giá sản phẩm|khuyến mãi sản phẩm)\s*[:\-]?\s*-?\s*([₫\d.,]+\s*₫?)/i);
  const voucherDiscMatch = text.match(/(?:platform voucher discount|shopee voucher|voucher của shopee|giảm giá voucher|mã giảm giá)\s*[:\-]?\s*-?\s*([₫\d.,]+\s*₫?)/i);
  const estMatch = text.match(/(?:estimated price|giá ước tính|giá sau ưu đãi)\s*[:\-]?\s*([₫\d.,]+\s*₫?)/i);

  return {
    original_price: origMatch ? parseVndPrice(origMatch[1]) : null,
    product_discount: prodDiscMatch ? parseVndPrice(prodDiscMatch[1]) : null,
    voucher_discount: voucherDiscMatch ? parseVndPrice(voucherDiscMatch[1]) : null,
    estimated_price: estMatch ? parseVndPrice(estMatch[1]) : null,
  };
}

export function extractPriceBreakdown(
  $: cheerio.CheerioAPI,
  root: cheerio.Cheerio<any>,
  popoverText?: string | null,
): {
  price: number | null;
  price_before_voucher: number | null;
  price_after_voucher: number | null;
  original_price: number | null;
  product_discount: number | null;
  voucher_discount: number | null;
  price_min: number | null;
  price_max: number | null;
  discount_percent: number | null;
} {
  const priceSection = root.find('section[aria-live="polite"]').first();
  const searchArea = priceSection.length > 0 ? priceSection : root;

  let priceAfterVoucher: number | null = null;
  let priceBeforeVoucher: number | null = null;
  let regularPriceText: string | null = null;

  // Check if section[aria-live="polite"] has "After Voucher" / "Sau Voucher"
  const sectionText = cleanText(searchArea.text()) ?? '';
  const hasVoucherLabel = /(after voucher|sau voucher)/i.test(sectionText);

  const candidates: Array<{ text: string; isVoucher: boolean; isDel: boolean }> = [];
  searchArea.find('div, span').each((_, el) => {
    if ($(el).children().length > 0) return;
    const text = cleanText($(el).text());
    if (!text || text.length > 50) return;
    if (!VND_REGEX.test(text)) return;

    const isDel = $(el).closest('del').length > 0;
    const parentText = cleanText($(el).parent().text()) ?? '';
    const isVoucher = /(after voucher|sau voucher)/i.test(parentText);
    candidates.push({ text, isVoucher, isDel });
  });

  const nonDelCandidates = candidates.filter((c) => !c.isDel);
  for (const c of nonDelCandidates) {
    if (c.isVoucher || (nonDelCandidates.length === 1 && hasVoucherLabel && !c.text.includes('-'))) {
      const val = parseVndPrice(c.text);
      if (val !== null && priceAfterVoucher === null) {
        priceAfterVoucher = val;
        continue;
      }
    }
    if (!regularPriceText) {
      regularPriceText = c.text;
    }
  }

  // If there's a regular price alongside an after-voucher price, treat regular as before-voucher
  if (regularPriceText) {
    const parsedRange = parsePriceRange(regularPriceText);
    if (parsedRange.price !== null) {
      priceBeforeVoucher = parsedRange.price;
    }
  }

  // Also check <del> for original price
  const originalPriceText = cleanText(searchArea.find('del').first().text())
    ?? cleanText(root.find('del').first().text());
  let original_price = parseVndPrice(originalPriceText);

  // Merge Price Breakdown popover data if hovered
  const popover = parsePriceBreakdownPopoverText(popoverText);
  if (popover.original_price !== null) {
    original_price = popover.original_price;
  }
  if (popover.estimated_price !== null && priceAfterVoucher === null) {
    priceAfterVoucher = popover.estimated_price;
  }
  if (priceBeforeVoucher === null) {
    if (original_price !== null && popover.product_discount !== null) {
      priceBeforeVoucher = Math.max(0, original_price - popover.product_discount);
    } else if (priceAfterVoucher !== null && popover.voucher_discount !== null) {
      priceBeforeVoucher = priceAfterVoucher + popover.voucher_discount;
    }
  }

  const primaryRange = parsePriceRange(regularPriceText);
  const price = primaryRange.price ?? priceBeforeVoucher ?? priceAfterVoucher;
  const price_min = primaryRange.price_min ?? price;
  const price_max = primaryRange.price_max ?? price;

  let discount_percent: number | null = null;
  searchArea.find('div, span').each((_, el) => {
    if (discount_percent !== null) return;
    const text = cleanText($(el).text());
    if (text && /-\d{1,2}%|\d{1,2}\s*%\s*(giảm|off)/i.test(text)) {
      discount_percent = parseDiscountPercent(text);
    }
  });
  if (discount_percent === null && original_price && price && original_price > price) {
    discount_percent = Math.round(((original_price - price) / original_price) * 100);
  }

  return {
    price,
    price_before_voucher: priceBeforeVoucher,
    price_after_voucher: priceAfterVoucher,
    original_price,
    product_discount: popover.product_discount,
    voucher_discount: popover.voucher_discount,
    price_min,
    price_max,
    discount_percent,
  };
}

export function extractStockAndAvailability($: cheerio.CheerioAPI, root: cheerio.Cheerio<any>): {
  stock: number | null;
  availability: VariantAvailability;
} {
  let stock: number | null = null;
  let availability: VariantAvailability = null;

  // Check near quantity input first
  const qtyContainer = root.find('.shopee-input-quantity').first().parent().parent();
  const scanArea = qtyContainer.length > 0 ? qtyContainer : root;

  scanArea.find('div, span').each((_, el) => {
    const text = cleanText($(el).text());
    if (!text || text.length > 80) return;

    if (/(sản phẩm có sẵn|pieces available)/i.test(text)) {
      const parsed = parseIntegerText(text);
      if (parsed !== null) {
        stock = parsed;
        availability = parsed > 0 ? 'in_stock' : 'out_of_stock';
      }
    } else if (/^(in stock|còn hàng)$/i.test(text) && availability === null) {
      availability = 'in_stock';
    } else if (/(out of stock|hết hàng)/i.test(text) && availability === null) {
      availability = 'out_of_stock';
      stock = 0;
    } else if (/(không khả dụng|unavailable)/i.test(text) && availability === null) {
      availability = 'unavailable';
    }
  });

  // Fallback scan on full root if not found in qtyContainer
  if (availability === null) {
    root.find('div, span').each((_, el) => {
      if (availability !== null) return;
      const text = cleanText($(el).text());
      if (!text || text.length > 60) return;
      if (/(sản phẩm có sẵn|pieces available)/i.test(text)) {
        const parsed = parseIntegerText(text);
        if (parsed !== null) {
          stock = parsed;
          availability = parsed > 0 ? 'in_stock' : 'out_of_stock';
        }
      } else if (/^in stock$/i.test(text)) {
        availability = 'in_stock';
      } else if (/^(out of stock|hết hàng)$/i.test(text)) {
        availability = 'out_of_stock';
        stock = 0;
      }
    });
  }

  return { stock, availability };
}

export function parseProductHtml(html: string, meta: ProductParseInput): ProductRecord {
  const $ = cheerio.load(html);
  const ids = extractShopeeIds(meta.url);
  const productId = meta.productId ?? ids.productId;
  const shopId = meta.shopId ?? ids.shopId;

  // Title
  const name =
    cleanText($('h1').first().text()) ??
    cleanText($('[data-testid="pdp-product-title"]').first().text()) ??
    cleanText($('meta[property="og:title"]').attr('content')) ??
    null;

  // Breadcrumbs -> category
  const crumbs: string[] = [];
  $('div[class*="breadcrumb"] a, nav[aria-label*="breadcrumb"] a').each((_, el) => {
    const t = cleanText($(el).text());
    if (t && t.toLowerCase() !== 'shopee') {
      crumbs.push(t);
    }
  });
  const category = crumbs.length > 0 ? crumbs.join(' > ') : null;

  const mainRoot = $('div.product-briefing').first().length > 0
    ? $('div.product-briefing').first()
    : $('main').first().length > 0
      ? $('main').first()
      : $('body').first();

  const priceInfo = extractPriceBreakdown($, mainRoot, meta.popoverText);
  const stockInfo = extractStockAndAvailability($, mainRoot);

  // Rating, review count, sold
  let rating: number | null = null;
  let review_count: number | null = null;
  let sold_count: number | null = null;
  let sold_display: string | null = null;

  mainRoot.find('button, div, span').each((_, el) => {
    const text = cleanText($(el).text());
    if (!text || text.length > 60) return;

    if (rating === null && /^[0-5][.,]\d$/.test(text)) {
      rating = parseFloatText(text);
    }
    if (review_count === null && /(đánh giá|ratings?)/i.test(text)) {
      const num = parseIntegerText(text);
      if (num !== null) review_count = num;
    }
    if (sold_display === null && /(đã bán|\bsold\b)/i.test(text)) {
      const parsedSold = parseSoldInfo(text.replace(/sold/i, ''));
      sold_count = parsedSold.sold_count;
      sold_display = parsedSold.sold_display;
    }
  });

  // Specifications & Brand (supports both EN "Product Specifications" & VI "CHI TIẾT SẢN PHẨM")
  const specifications: Record<string, string> = {};
  $('section, div').each((_, container) => {
    const heading = cleanText($(container).children().first().text());
    if (!heading || !/(chi tiết sản phẩm|product specifications)/i.test(heading)) return;

    $(container)
      .find('div')
      .each((__, row) => {
        const children = $(row).children();
        if (children.length === 2) {
          const k = cleanText(children.eq(0).text());
          const v = cleanText(children.eq(1).text());
          if (k && v && k.length < 60 && v.length < 300) {
            specifications[k] = v;
          }
        }
      });
  });

  const brand =
    specifications['Thương hiệu'] ??
    specifications['Brand'] ??
    null;

  // Description (supports both EN "Product Description" & VI "MÔ TẢ SẢN PHẨM")
  let description: string | null = null;
  $('section, div').each((_, container) => {
    if (description) return;
    const firstText = cleanText($(container).children().first().text());
    if (firstText && /(mô tả sản phẩm|product description)/i.test(firstText)) {
      const body = cleanText($(container).children().slice(1).text());
      if (body && body.length > 5) {
        description = body;
      }
    }
  });

  // Images & Videos
  const imageSet = new Set<string>();
  mainRoot.find('img').each((_, img) => {
    const src = $(img).attr('src');
    if (
      src &&
      /^https?:\/\//i.test(src) &&
      !src.includes('data:image') &&
      !src.endsWith('.svg') &&
      /susercontent|shopee/i.test(src)
    ) {
      imageSet.add(src);
    }
  });

  const videoSet = new Set<string>();
  $('video source, video[src]').each((_, v) => {
    const src = $(v).attr('src');
    if (src && /^https?:\/\//i.test(src)) {
      videoSet.add(src);
    }
  });

  // Shop info
  const shopLinkEl = $('a[href*="entryPoint=ShopByPDP"], div[class*="page-product__shop"] a[href]').first();
  const shopSection = shopLinkEl.length > 0
    ? shopLinkEl.closest('section, div[class*="page-product__shop"]').length > 0
      ? shopLinkEl.closest('section, div[class*="page-product__shop"]')
      : shopLinkEl.parent().parent()
    : $('div[class*="page-product__shop"], section[class*="shop"]').first();

  const shopHref = shopLinkEl.attr('href');
  let shopUrl: string | null = null;
  if (shopHref) {
    try {
      shopUrl = new URL(shopHref, 'https://shopee.vn').href;
    } catch {
      shopUrl = null;
    }
  }

  const shopName =
    cleanText(shopSection.find('[class*="shop-name"], h2, h3').first().text()) ??
    cleanText(shopLinkEl.parent().find('div').first().text()) ??
    cleanText(shopLinkEl.text()) ??
    null;

  let shopType: string | null = null;
  const shopText = shopSection.text();
  if (/mall/i.test(shopText)) shopType = 'Mall';
  else if (/yêu thích\+|preferred\+/i.test(shopText)) shopType = 'Yêu thích+';
  else if (/yêu thích|preferred/i.test(shopText)) shopType = 'Yêu thích';

  let shopLocation: string | null = specifications['Gửi từ'] ?? specifications['Ships From'] ?? null;
  if (!shopLocation) {
    shopSection.find('div, span').each((_, el) => {
      if (shopLocation) return;
      const t = cleanText($(el).text());
      if (t && /tp\.|hà nội|hồ chí minh|đà nẵng|tỉnh/i.test(t) && t.length < 50) {
        shopLocation = t;
      }
    });
  }

  let shopRating: number | null = null;
  shopSection.find('div, span').each((_, el) => {
    if (shopRating !== null) return;
    const t = cleanText($(el).text());
    if (t && /^[0-5][.,]\d$/.test(t)) {
      shopRating = parseFloatText(t);
    }
  });

  const shop: ShopInfo = {
    shop_id: shopId,
    name: shopName,
    url: shopUrl,
    location: shopLocation,
    rating: shopRating,
    type: shopType,
  };

  // Variant groups (supports selection-box-* and product-variation / role="radio")
  const variantBtnSelector = 'button[class*="selection-box"], button.product-variation, button[role="radio"]';
  const variantGroups: VariantGroup[] = [];
  mainRoot.find('section, div').each((_, el) => {
    const buttons = $(el).find(variantBtnSelector);
    if (buttons.length === 0) return;
    const hasChildContainingButtons = $(el).children().toArray().some((child) => {
      const childBtns = $(child).find(variantBtnSelector).length;
      return childBtns > 0 && childBtns <= buttons.length;
    });
    if (hasChildContainingButtons) return;

    const label =
      cleanText($(el).children('h2, h3, label, div').first().text()) ??
      cleanText($(el).prev('h2, h3, label, div').text()) ??
      cleanText($(el).parent().prev('h2, h3, label, div').text()) ??
      cleanText($(el).closest('section').children('h2, h3, label').first().text());
    const options: string[] = [];
    buttons.each((__, btn) => {
      const opt = cleanText($(btn).attr('aria-label')) ?? cleanText($(btn).text());
      if (opt && !options.includes(opt)) {
        options.push(opt);
      }
    });
    if (label && options.length > 0 && label.length < 50 && !variantGroups.some((g) => g.name === label)) {
      variantGroups.push({ name: label, options });
    }
  });

  return {
    schema_version: '1.0',
    job_id: meta.jobId,
    product_id: productId,
    shop_id: shopId,
    name,
    url: normalizeShopeeUrl(meta.url),
    category,
    brand,
    currency: 'VND',
    price: priceInfo.price,
    price_before_voucher: priceInfo.price_before_voucher,
    price_after_voucher: priceInfo.price_after_voucher,
    original_price: priceInfo.original_price,
    product_discount: priceInfo.product_discount,
    voucher_discount: priceInfo.voucher_discount,
    price_min: priceInfo.price_min,
    price_max: priceInfo.price_max,
    discount_percent: priceInfo.discount_percent,
    sold_count,
    sold_display,
    rating,
    review_count,
    description,
    specifications,
    images: Array.from(imageSet),
    video_urls: Array.from(videoSet),
    stock: stockInfo.stock,
    availability: stockInfo.availability,
    shop,
    variant_groups: variantGroups,
    variants: [],
    source: meta.source,
    html_path: meta.htmlPath,
    crawl_status: 'processing',
    errors: [],
    crawled_at: nowIso(),
  };
}
