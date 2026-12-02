import crypto from 'node:crypto';
import type {
  JobStats,
  QueueItem,
  QueueStatus,
  SearchProductSummary,
} from '../types/index.js';
import { FileStorage, nowIso } from '../storage/file-storage.js';

export function extractShopeeIds(rawUrl: string): { shopId: string | null; productId: string | null } {
  try {
    const parsed = new URL(rawUrl, 'https://shopee.vn');
    const path = parsed.pathname;

    // Format 1: /product/<shop_id>/<product_id>
    const productMatch = path.match(/\/product\/(\d+)\/(\d+)/i);
    if (productMatch) {
      return { shopId: productMatch[1], productId: productMatch[2] };
    }

    // Format 2: /<slug>-i.<shop_id>.<product_id>
    const iMatch = path.match(/-i\.(\d+)\.(\d+)(?:\/|$)/i);
    if (iMatch) {
      return { shopId: iMatch[1], productId: iMatch[2] };
    }

    return { shopId: null, productId: null };
  } catch {
    return { shopId: null, productId: null };
  }
}

export function normalizeShopeeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, 'https://shopee.vn');
    const { shopId, productId } = extractShopeeIds(parsed.href);
    if (shopId && productId) {
      return `${parsed.origin}/product/${shopId}/${productId}`;
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return rawUrl.split('?')[0].split('#')[0];
  }
}

export function buildProductKey(
  shopId: string | null,
  productId: string | null,
  normalizedUrl: string,
): { key: string; needsVerification: boolean } {
  if (shopId && productId) {
    return { key: `${shopId}_${productId}`, needsVerification: false };
  }
  const hash = crypto.createHash('sha1').update(normalizedUrl).digest('hex').slice(0, 12);
  return { key: `unverified_${hash}`, needsVerification: true };
}

export function buildVariantKey(attributes: Record<string, string>): string {
  const canonical = Object.keys(attributes)
    .sort()
    .map((k) => `${k}=${attributes[k]}`)
    .join('|');
  const hash = crypto.createHash('sha1').update(canonical).digest('hex').slice(0, 10);
  return `v_${hash}`;
}

export class QueueManager {
  private storage: FileStorage;
  private jobId: string;
  private items: QueueItem[] = [];
  private indexByKey = new Map<string, number>();

  constructor(storage: FileStorage, jobId: string) {
    this.storage = storage;
    this.jobId = jobId;
  }

  private mergeCardSnapshot(
    existing: SearchProductSummary | undefined,
    incoming: SearchProductSummary,
  ): SearchProductSummary {
    if (!existing) return incoming;
    const prefer = <T>(a: T | null | undefined, b: T | null | undefined): T | null => {
      if (a !== null && a !== undefined) return a;
      if (b !== null && b !== undefined) return b;
      return null;
    };
    const badges = Array.from(
      new Set([...(existing.badges ?? []), ...(incoming.badges ?? [])].filter(Boolean)),
    );
    return {
      ...existing,
      ...incoming,
      name: prefer(existing.name, incoming.name),
      price: prefer(existing.price, incoming.price),
      price_min: prefer(existing.price_min, incoming.price_min),
      price_max: prefer(existing.price_max, incoming.price_max),
      price_before_discount: prefer(existing.price_before_discount, incoming.price_before_discount),
      price_after_discount: prefer(existing.price_after_discount, incoming.price_after_discount),
      discount_percent: prefer(existing.discount_percent, incoming.discount_percent),
      sold_count: prefer(existing.sold_count, incoming.sold_count),
      sold_display: prefer(existing.sold_display, incoming.sold_display),
      sold_period: prefer(existing.sold_period, incoming.sold_period),
      rating: prefer(existing.rating, incoming.rating),
      location: prefer(existing.location, incoming.location),
      shipping_time: prefer(existing.shipping_time, incoming.shipping_time),
      shop_type: prefer(existing.shop_type, incoming.shop_type),
      badges,
      image_url: prefer(existing.image_url, incoming.image_url),
    };
  }

  async load(): Promise<QueueItem[]> {
    this.items = await this.storage.loadQueue(this.jobId);
    this.rebuildIndex();
    return this.items;
  }

  private rebuildIndex(): void {
    this.indexByKey.clear();
    this.items.forEach((item, idx) => {
      this.indexByKey.set(item.key, idx);
    });
  }

  getItems(): QueueItem[] {
    return this.items;
  }

  getItem(key: string): QueueItem | undefined {
    const idx = this.indexByKey.get(key);
    return idx !== undefined ? this.items[idx] : undefined;
  }

  async addSearchResults(results: SearchProductSummary[]): Promise<number> {
    let added = 0;
    const timestamp = nowIso();

    for (const item of results) {
      const normalizedUrl = item.normalized_url || normalizeShopeeUrl(item.url);
      const ids = extractShopeeIds(item.url);
      const shopId = item.shop_id ?? ids.shopId;
      const productId = item.product_id ?? ids.productId;
      const { key, needsVerification } = buildProductKey(shopId, productId, normalizedUrl);

      if (this.indexByKey.has(key)) {
        const existing = this.getItem(key);
        if (existing) {
          existing.card = this.mergeCardSnapshot(existing.card, item);
          existing.name = existing.name ?? item.name;
          existing.updated_at = timestamp;
        }
        continue;
      }

      const queueItem: QueueItem = {
        key,
        product_id: productId,
        shop_id: shopId,
        url: item.url,
        normalized_url: normalizedUrl,
        name: item.name,
        source: item.source,
        status: 'pending',
        attempts: 0,
        completed_variant_keys: [],
        needs_verification: needsVerification,
        last_error: null,
        updated_at: timestamp,
        card: item,
      };

      this.indexByKey.set(key, this.items.length);
      this.items.push(queueItem);
      added++;
    }

    if (added > 0 || results.length > 0) {
      await this.save();
    }
    return added;
  }

  async updateItem(
    key: string,
    patch: Partial<Omit<QueueItem, 'key'>>,
  ): Promise<QueueItem | undefined> {
    const idx = this.indexByKey.get(key);
    if (idx === undefined) return undefined;

    this.items[idx] = {
      ...this.items[idx],
      ...patch,
      updated_at: nowIso(),
    };
    await this.save();
    return this.items[idx];
  }

  async markVariantCompleted(key: string, variantKey: string): Promise<void> {
    const idx = this.indexByKey.get(key);
    if (idx === undefined) return;
    const item = this.items[idx];
    if (!item.completed_variant_keys.includes(variantKey)) {
      item.completed_variant_keys.push(variantKey);
      item.updated_at = nowIso();
      await this.save();
    }
  }

  async resetInterruptedToPending(): Promise<number> {
    let changed = 0;
    for (const item of this.items) {
      if (item.status === 'processing' || item.status === 'waiting_for_user') {
        item.status = 'pending';
        item.updated_at = nowIso();
        changed++;
      }
    }
    if (changed > 0) {
      await this.save();
    }
    return changed;
  }

  async resetFailedToPending(): Promise<number> {
    let changed = 0;
    for (const item of this.items) {
      if (item.status === 'failed' || item.status === 'partially_completed') {
        item.status = 'pending';
        item.attempts = 0;
        item.last_error = null;
        item.updated_at = nowIso();
        changed++;
      }
    }
    if (changed > 0) {
      await this.save();
    }
    return changed;
  }

  getNextPending(): QueueItem | undefined {
    return this.items.find((item) => item.status === 'pending');
  }

  computeStats(totalVariants = 0): JobStats {
    const counts: Record<QueueStatus, number> = {
      pending: 0,
      processing: 0,
      completed: 0,
      partially_completed: 0,
      failed: 0,
      skipped: 0,
      waiting_for_user: 0,
    };
    for (const item of this.items) {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
    }
    return {
      discovered: this.items.length,
      pending: counts.pending,
      processing: counts.processing,
      completed: counts.completed,
      partially_completed: counts.partially_completed,
      failed: counts.failed,
      skipped: counts.skipped,
      waiting_for_user: counts.waiting_for_user,
      total_variants: totalVariants,
    };
  }

  async save(): Promise<void> {
    await this.storage.saveQueue(this.jobId, this.items);
  }
}
