import * as cheerio from 'cheerio';
import type { VariantAvailability } from '../types/index.js';
import { extractPriceBreakdown, extractStockAndAvailability } from './product-parser.js';

export interface ParsedVariantState {
  price: number | null;
  price_before_voucher: number | null;
  price_after_voucher: number | null;
  original_price: number | null;
  product_discount: number | null;
  voucher_discount: number | null;
  stock: number | null;
  availability: VariantAvailability;
  image_url: string | null;
}

/**
 * Parse price (including before/after voucher & popover breakdown), original price,
 * stock, availability, and active image from a product page snapshot after selecting a variant combination.
 */
export function parseVariantStateFromHtml(
  html: string,
  popoverText?: string | null,
): ParsedVariantState {
  const $ = cheerio.load(html);
  const root = $('div.product-briefing').first().length > 0
    ? $('div.product-briefing').first()
    : $('main').first().length > 0
      ? $('main').first()
      : $('body').first();

  const priceInfo = extractPriceBreakdown($, root, popoverText);
  const stockInfo = extractStockAndAvailability($, root);

  let availability = stockInfo.availability;
  if (availability === null && (priceInfo.price !== null || priceInfo.price_after_voucher !== null)) {
    availability = 'in_stock';
  }

  let image_url: string | null = null;
  const mainImg = root.find('img[src*="susercontent"], img[src*="shopee"]').not('[src$=".svg"]').first();
  if (mainImg.length > 0) {
    image_url = mainImg.attr('src') ?? null;
  }

  return {
    price: priceInfo.price,
    price_before_voucher: priceInfo.price_before_voucher,
    price_after_voucher: priceInfo.price_after_voucher,
    original_price: priceInfo.original_price,
    product_discount: priceInfo.product_discount,
    voucher_discount: priceInfo.voucher_discount,
    stock: stockInfo.stock,
    availability,
    image_url,
  };
}
