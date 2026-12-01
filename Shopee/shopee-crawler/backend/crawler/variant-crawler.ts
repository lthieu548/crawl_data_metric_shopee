import type { Page } from 'playwright';
import type { ProductVariant, VariantGroup } from '../types/index.js';
import { FileStorage, nowIso } from '../storage/file-storage.js';
import { JobLogger } from '../storage/logger.js';
import { buildVariantKey } from '../queue/queue-manager.js';
import { parseVariantStateFromHtml } from '../parser/variant-parser.js';
import {
  hoverAndReadPriceBreakdown,
  occasionalNaturalScroll,
  randomDelay,
} from './human-behavior.js';

interface LiveOptionState {
  label: string;
  disabled: boolean;
  selected: boolean;
}

interface LiveGroupInfo {
  name: string;
  options: LiveOptionState[];
}

export class VariantCrawler {
  private storage: FileStorage;
  private logger: JobLogger;

  constructor(storage: FileStorage, logger: JobLogger) {
    this.storage = storage;
    this.logger = logger;
  }

  /**
   * Read variant groups and their current option states directly from the rendered DOM.
   * Supports both Shopee's `selection-box-*` and `product-variation` / `role="radio"` markup.
   */
  async readLiveVariantGroups(page: Page): Promise<LiveGroupInfo[]> {
    return page.evaluate(() => {
      const btnSelector =
        'button[class*="selection-box"], button.product-variation, button[role="radio"]';
      const root =
        document.querySelector('div.product-briefing') ||
        document.querySelector('main') ||
        document.body;
      const groups: LiveGroupInfo[] = [];

      const candidates = Array.from(root.querySelectorAll('section, div')).filter((el) => {
        const btns = el.querySelectorAll(btnSelector);
        if (btns.length === 0) return false;
        const hasChildContaining = Array.from(el.children).some((child) => {
          const childBtns = child.querySelectorAll(btnSelector).length;
          return childBtns > 0 && childBtns <= btns.length;
        });
        return !hasChildContaining;
      });

      const seenNames = new Set<string>();

      for (const container of candidates) {
        const buttons = Array.from(container.querySelectorAll(btnSelector));
        if (buttons.length === 0) continue;

        let groupName = '';
        const heading = container.querySelector('h2, h3, label, div:first-child');
        if (heading && !heading.contains(buttons[0])) {
          groupName = (heading.textContent || '').replace(/\s+/g, ' ').trim();
        }
        if (!groupName && container.previousElementSibling) {
          groupName = (container.previousElementSibling.textContent || '')
            .replace(/\s+/g, ' ')
            .trim();
        }
        if (!groupName && container.parentElement?.previousElementSibling) {
          groupName = (container.parentElement.previousElementSibling.textContent || '')
            .replace(/\s+/g, ' ')
            .trim();
        }
        if (!groupName) {
          const sectionHeading = container.closest('section')?.querySelector('h2, h3, label');
          if (sectionHeading && !sectionHeading.contains(buttons[0])) {
            groupName = (sectionHeading.textContent || '').replace(/\s+/g, ' ').trim();
          }
        }
        if (!groupName) {
          groupName = `Phân loại ${groups.length + 1}`;
        }
        if (seenNames.has(groupName) || groupName.length > 50) continue;
        seenNames.add(groupName);

        const options: LiveOptionState[] = [];
        for (const btn of buttons) {
          const htmlBtn = btn as HTMLButtonElement;
          const label = (btn.getAttribute('aria-label') || btn.textContent || '')
            .replace(/\s+/g, ' ')
            .trim();
          if (!label) continue;

          const cls = (btn.className || '').toLowerCase();
          const disabled =
            htmlBtn.disabled === true ||
            btn.getAttribute('aria-disabled') === 'true' ||
            cls.includes('selection-box-disabled') ||
            cls.includes('--disabled') ||
            /\bdisabled\b|\bunavailable\b/.test(cls);

          const selected =
            btn.getAttribute('aria-pressed') === 'true' ||
            btn.getAttribute('aria-checked') === 'true' ||
            cls.includes('selection-box-selected') ||
            (!cls.includes('unselected') &&
              (cls.includes('--selected') || /\bselected\b|\bactive\b/.test(cls)));

          options.push({ label, disabled, selected });
        }

        if (options.length > 0) {
          groups.push({ name: groupName, options });
        }
      }

      return groups;
    });
  }

  private async clickOptionInGroup(
    page: Page,
    groupIndex: number,
    optionLabel: string,
  ): Promise<boolean> {
    const clicked = await page.evaluate(
      ({ gIdx, optLabel }) => {
        const btnSelector =
          'button[class*="selection-box"], button.product-variation, button[role="radio"]';
        const root =
          document.querySelector('div.product-briefing') ||
          document.querySelector('main') ||
          document.body;

        const candidates = Array.from(root.querySelectorAll('section, div')).filter((el) => {
          const btns = el.querySelectorAll(btnSelector);
          if (btns.length === 0) return false;
          const hasChildContaining = Array.from(el.children).some((child) => {
            const childBtns = child.querySelectorAll(btnSelector).length;
            return childBtns > 0 && childBtns <= btns.length;
          });
          return !hasChildContaining;
        });

        const container = candidates[gIdx];
        if (!container) return false;

        const buttons = Array.from(container.querySelectorAll(btnSelector));
        const target = buttons.find((btn) => {
          const label = (btn.getAttribute('aria-label') || btn.textContent || '')
            .replace(/\s+/g, ' ')
            .trim();
          return label === optLabel;
        }) as HTMLButtonElement | undefined;

        if (!target) return false;
        const cls = (target.className || '').toLowerCase();
        const isDisabled =
          target.disabled === true ||
          target.getAttribute('aria-disabled') === 'true' ||
          cls.includes('selection-box-disabled') ||
          cls.includes('--disabled') ||
          /\bdisabled\b|\bunavailable\b/.test(cls);

        if (isDisabled) return false;
        target.scrollIntoView({ block: 'center' });
        target.click();
        return true;
      },
      { gIdx: groupIndex, optLabel: optionLabel },
    );

    if (!clicked) return false;

    // Human-paced wait for Shopee UI to update price (before/after voucher) and stock
    await randomDelay(1100, 2200);
    return true;
  }

  private async getBriefingHtml(page: Page): Promise<string> {
    return page.evaluate(() => {
      const briefing =
        document.querySelector('div.product-briefing') ||
        document.querySelector('main') ||
        document.body;
      return briefing ? briefing.outerHTML : document.body.innerHTML;
    });
  }

  async crawlVariants(
    page: Page,
    jobId: string,
    productKey: string,
    existingVariants: ProductVariant[],
    completedKeys: Set<string>,
    saveVariantHtml: boolean,
    shouldStop: () => boolean,
    waitIfPaused: () => Promise<void>,
    onVariantCheckpoint: (variant: ProductVariant) => Promise<void>,
  ): Promise<{ groups: VariantGroup[]; variants: ProductVariant[]; errors: string[] }> {
    const initialGroups = await this.readLiveVariantGroups(page);
    if (initialGroups.length === 0) {
      return { groups: [], variants: [], errors: [] };
    }

    const groups: VariantGroup[] = initialGroups.map((g) => ({
      name: g.name,
      options: g.options.map((o) => o.label),
    }));

    const variantMap = new Map<string, ProductVariant>();
    for (const v of existingVariants) {
      variantMap.set(v.variant_key, v);
    }

    const errors: string[] = [];
    let htmlCounter = variantMap.size;

    const traverse = async (
      groupIdx: number,
      currentAttrs: Record<string, string>,
    ): Promise<void> => {
      if (shouldStop()) return;
      await waitIfPaused();

      const liveGroups = await this.readLiveVariantGroups(page);
      const currentGroup = liveGroups[groupIdx];
      if (!currentGroup) return;

      for (const opt of currentGroup.options) {
        if (shouldStop()) return;
        await waitIfPaused();

        const nextAttrs = { ...currentAttrs, [currentGroup.name]: opt.label };
        const isLeaf = groupIdx === initialGroups.length - 1;

        if (opt.disabled) {
          if (isLeaf) {
            const vKey = buildVariantKey(nextAttrs);
            if (!completedKeys.has(vKey)) {
              const variant: ProductVariant = {
                variant_id: null,
                variant_key: vKey,
                name: Object.values(nextAttrs).join(' - '),
                attributes: nextAttrs,
                price: null,
                price_before_voucher: null,
                price_after_voucher: null,
                original_price: null,
                product_discount: null,
                voucher_discount: null,
                stock: null,
                availability: 'unavailable',
                image_url: null,
                html_path: null,
                crawled_at: nowIso(),
              };
              variantMap.set(vKey, variant);
              completedKeys.add(vKey);
              await onVariantCheckpoint(variant);
            }
          }
          continue;
        }

        if (isLeaf) {
          const vKey = buildVariantKey(nextAttrs);
          if (completedKeys.has(vKey)) {
            continue;
          }
        }

        const clicked = await this.clickOptionInGroup(page, groupIdx, opt.label);
        if (!clicked) {
          const errMsg = `Không thể click phân loại "${opt.label}" ở nhóm "${currentGroup.name}"`;
          errors.push(errMsg);
          await this.logger.warn(jobId, 'variant', errMsg, { productKey });
          continue;
        }

        if (!isLeaf) {
          await traverse(groupIdx + 1, nextAttrs);
        } else {
          const vKey = buildVariantKey(nextAttrs);
          const afterGroups = await this.readLiveVariantGroups(page);
          const confirmed = afterGroups[groupIdx]?.options.find(
            (o) => o.label === opt.label,
          )?.selected;

          const briefingHtml = await this.getBriefingHtml(page);
          let htmlPath: string | null = null;
          if (saveVariantHtml) {
            htmlCounter++;
            const fileName = `variant-${String(htmlCounter).padStart(3, '0')}.html`;
            htmlPath = await this.storage.saveProductHtml(jobId, productKey, fileName, briefingHtml);
          }

          if (confirmed === false) {
            const errMsg = `Không xác nhận được trạng thái đã chọn cho "${Object.values(nextAttrs).join(' - ')}"`;
            errors.push(errMsg);
            const variant: ProductVariant = {
              variant_id: null,
              variant_key: vKey,
              name: Object.values(nextAttrs).join(' - '),
              attributes: nextAttrs,
              price: null,
              price_before_voucher: null,
              price_after_voucher: null,
              original_price: null,
              product_discount: null,
              voucher_discount: null,
              stock: null,
              availability: null,
              image_url: null,
              html_path: htmlPath,
              crawled_at: nowIso(),
            };
            variantMap.set(vKey, variant);
            completedKeys.add(vKey);
            await onVariantCheckpoint(variant);
          } else {
            const popoverText = await hoverAndReadPriceBreakdown(page);
            const parsed = parseVariantStateFromHtml(briefingHtml, popoverText);
            const variant: ProductVariant = {
              variant_id: null,
              variant_key: vKey,
              name: Object.values(nextAttrs).join(' - '),
              attributes: nextAttrs,
              price: parsed.price,
              price_before_voucher: parsed.price_before_voucher,
              price_after_voucher: parsed.price_after_voucher,
              original_price: parsed.original_price,
              product_discount: parsed.product_discount,
              voucher_discount: parsed.voucher_discount,
              stock: parsed.stock,
              availability: parsed.availability,
              image_url: parsed.image_url,
              html_path: htmlPath,
              crawled_at: nowIso(),
            };
            variantMap.set(vKey, variant);
            completedKeys.add(vKey);
            await onVariantCheckpoint(variant);
            await occasionalNaturalScroll(page, 0.2);
          }
        }
      }
    };

    await traverse(0, {});

    return {
      groups,
      variants: Array.from(variantMap.values()),
      errors,
    };
  }
}
