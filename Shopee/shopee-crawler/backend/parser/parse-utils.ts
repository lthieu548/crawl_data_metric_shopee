/**
 * Shared parsing utilities for Vietnamese currency, abbreviated counts, and ratings.
 * Never fabricates missing values: returns null when data cannot be determined reliably.
 */

export function cleanText(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > 0 ? normalized : null;
}

export function parseVndPrice(raw: string | null | undefined): number | null {
  if (!raw) return null;
  if (/[kmtr]\b/i.test(raw)) return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const num = Number.parseInt(digits, 10);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function parsePriceRange(raw: string | null | undefined): {
  price: number | null;
  price_min: number | null;
  price_max: number | null;
} {
  const text = cleanText(raw);
  if (!text) return { price: null, price_min: null, price_max: null };

  const parts = text.split(/\s*[-–]\s*/);
  if (parts.length >= 2) {
    const min = parseVndPrice(parts[0]);
    const max = parseVndPrice(parts[1]);
    if (min !== null && max !== null) {
      return {
        price: min === max ? min : null,
        price_min: Math.min(min, max),
        price_max: Math.max(min, max),
      };
    }
  }

  const single = parseVndPrice(text);
  return {
    price: single,
    price_min: single,
    price_max: single,
  };
}

export function parseDiscountPercent(raw: string | null | undefined): number | null {
  const text = cleanText(raw);
  if (!text) return null;
  const match = text.match(/(\d{1,2})\s*%/);
  if (!match) return null;
  const val = Number.parseInt(match[1], 10);
  return Number.isFinite(val) ? val : null;
}

export function parseFloatText(raw: string | null | undefined): number | null {
  const text = cleanText(raw);
  if (!text) return null;
  const match = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const val = Number.parseFloat(match[1].replace(',', '.'));
  return Number.isFinite(val) ? val : null;
}

export function parseIntegerText(raw: string | null | undefined): number | null {
  const text = cleanText(raw);
  if (!text) return null;
  // Reject abbreviated counts like "1,2k", "10k+", "2m"
  if (/\d\s*[km]\b|\d\+/i.test(text)) return null;
  const digits = text.replace(/[^\d]/g, '');
  if (!digits) return null;
  const val = Number.parseInt(digits, 10);
  return Number.isFinite(val) ? val : null;
}

/**
 * Preserves abbreviated sold text (e.g. "1,2k", "10k+", "6k+ Sold/Month")
 * and only populates sold_count when an exact integer is shown.
 */
export function parseSoldInfo(raw: string | null | undefined): {
  sold_count: number | null;
  sold_display: string | null;
  sold_period: 'month' | 'total' | null;
} {
  const text = cleanText(raw);
  if (!text) return { sold_count: null, sold_display: null, sold_period: null };
  const stripped = text
    .replace(/đã bán/gi, '')
    .replace(/\bsold\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return { sold_count: null, sold_display: null, sold_period: null };

  const lower = stripped.toLowerCase();
  const sold_period = /\/\s*month|\/\s*tháng|per month/i.test(lower)
    ? 'month'
    : /đã bán|\bsold\b/i.test(text)
      ? 'total'
      : null;

  const exact = parseIntegerText(stripped);
  return {
    sold_count: exact,
    sold_display: stripped,
    sold_period,
  };
}
