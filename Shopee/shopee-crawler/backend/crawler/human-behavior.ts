import type { Page } from 'playwright';

export function randomBetween(minMs: number, maxMs: number): number {
  const min = Math.min(minMs, maxMs);
  const max = Math.max(minMs, maxMs);
  return Math.floor(min + Math.random() * (max - min + 1));
}

export async function randomDelay(minMs: number, maxMs: number): Promise<void> {
  const ms = randomBetween(minMs, maxMs);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Occasionally scrolls down/up naturally while reading a product page.
 */
export async function occasionalNaturalScroll(page: Page, probability = 0.35): Promise<void> {
  if (Math.random() > probability) return;
  try {
    const downPx = randomBetween(280, 750);
    await page.evaluate((y) => window.scrollBy({ top: y, behavior: 'smooth' }), downPx);
    await randomDelay(500, 1100);
    // Usually scroll back up near the variation/price area
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await randomDelay(350, 700);
  } catch {
    // Ignore if page navigated or closed
  }
}

/**
 * Hovers the Shopee voucher/price-breakdown icon if present, reads any rendered
 * Price Breakdown popover text, and moves the mouse away so the popover closes
 * and does not cover variant buttons below.
 */
export async function hoverAndReadPriceBreakdown(page: Page): Promise<string | null> {
  const triggerSelectors = [
    'img[alt="final price indicator icon"]',
    'section[aria-live="polite"] .shopee-drawer',
    'section[aria-live="polite"] [tabindex="0"]',
  ];

  for (const sel of triggerSelectors) {
    const loc = page.locator(sel).first();
    const count = await loc.count().catch(() => 0);
    if (count === 0) continue;

    try {
      await loc.scrollIntoViewIfNeeded();
      await loc.hover({ timeout: 3000 });
      await randomDelay(550, 900);

      const breakdownText = await page.evaluate(() => {
        const candidates = Array.from(document.querySelectorAll('div, section'));
        for (const el of candidates) {
          const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (
            text.length > 20 &&
            text.length < 700 &&
            /(price breakdown|chi tiết giá)/i.test(text) &&
            /(original price|giá gốc)/i.test(text)
          ) {
            return text;
          }
        }
        return null;
      });

      // Move mouse to neutral corner so the popover closes cleanly
      await page.mouse.move(15, 15);
      await randomDelay(250, 450);

      if (breakdownText) {
        return breakdownText;
      }
    } catch {
      await page.mouse.move(15, 15).catch(() => {});
    }
  }

  return null;
}
