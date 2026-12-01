import type { CrawlConfig, ProductRecord, QueueItem } from '../types/index.js';
import { BrowserManager } from '../browser/browser-manager.js';
import { SessionManager } from '../browser/session-manager.js';
import { FileStorage, nowIso } from '../storage/file-storage.js';
import { JobLogger } from '../storage/logger.js';
import { QueueManager } from '../queue/queue-manager.js';
import { parseProductHtml } from '../parser/product-parser.js';
import { VariantCrawler } from './variant-crawler.js';
import { UserActionRequiredError } from './search-crawler.js';
import { hoverAndReadPriceBreakdown, randomBetween, randomDelay } from './human-behavior.js';

export class ProductCrawler {
  private browserManager: BrowserManager;
  private sessionManager: SessionManager;
  private storage: FileStorage;
  private logger: JobLogger;
  private variantCrawler: VariantCrawler;

  constructor(
    browserManager: BrowserManager,
    sessionManager: SessionManager,
    storage: FileStorage,
    logger: JobLogger,
  ) {
    this.browserManager = browserManager;
    this.sessionManager = sessionManager;
    this.storage = storage;
    this.logger = logger;
    this.variantCrawler = new VariantCrawler(storage, logger);
  }

  async crawlProduct(
    jobId: string,
    item: QueueItem,
    queueManager: QueueManager,
    config: CrawlConfig,
    shouldStop: () => boolean,
    waitIfPaused: () => Promise<void>,
  ): Promise<ProductRecord> {
    const page = await this.browserManager.openDetailTab(item.url);
    let keepTabOpenForUser = false;

    try {
      await page.waitForTimeout(Math.max(2000, config.delayMs));

      const health = await this.sessionManager.checkPageHealth(page);
      if (!health.ok) {
        keepTabOpenForUser = true;
        throw new UserActionRequiredError(
          health.reason ?? 'blocked',
          health.message ?? 'Yêu cầu xác thực thủ công.',
        );
      }

      // Wait for main product heading or price section to render
      const h1Visible = await page
        .locator('h1')
        .first()
        .waitFor({ state: 'visible', timeout: 20_000 })
        .then(() => true)
        .catch(() => false);

      if (!h1Visible) {
        const postHealth = await this.sessionManager.checkPageHealth(page);
        keepTabOpenForUser = true;
        throw new UserActionRequiredError(
          postHealth.reason ?? 'page_stuck',
          postHealth.message ??
            'Trang sản phẩm chưa tải được nội dung (có thể cần xác minh/CAPTCHA). Tab đang được giữ nguyên để bạn xử lý rồi nhấn Resume.',
        );
      }

      // Scroll down naturally so description, specs, and reviews lazy-load
      await page.evaluate((y) => window.scrollBy({ top: y, behavior: 'smooth' }), randomBetween(750, 1200));
      await randomDelay(900, 1600);
      await page.evaluate((y) => window.scrollBy({ top: y, behavior: 'smooth' }), randomBetween(500, 900));
      await randomDelay(600, 1100);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await randomDelay(500, 900);

      const popoverText = await hoverAndReadPriceBreakdown(page);

      const detailHtml = await page.content();
      const htmlPath = await this.storage.saveProductHtml(
        jobId,
        item.key,
        'detail.html',
        detailHtml,
      );

      const existingRecord = await this.storage.loadProduct(jobId, item.key);
      const parsed = parseProductHtml(detailHtml, {
        jobId,
        url: item.url,
        productId: item.product_id,
        shopId: item.shop_id,
        source: item.source,
        htmlPath,
        popoverText,
      });

      if (item.needs_verification) {
        parsed.needs_verification = true;
      }

      if (existingRecord && existingRecord.variants.length > 0) {
        parsed.variants = existingRecord.variants;
      }

      // Save initial product snapshot before variant traversal
      await this.storage.saveProduct(jobId, item.key, parsed);

      if (config.crawlVariants) {
        const completedKeys = new Set(item.completed_variant_keys);
        const variantResult = await this.variantCrawler.crawlVariants(
          page,
          jobId,
          item.key,
          parsed.variants,
          completedKeys,
          config.saveVariantHtml,
          shouldStop,
          waitIfPaused,
          async (variant) => {
            const idx = parsed.variants.findIndex(
              (v) => v.variant_key === variant.variant_key,
            );
            if (idx >= 0) {
              parsed.variants[idx] = variant;
            } else {
              parsed.variants.push(variant);
            }
            parsed.crawled_at = nowIso();
            await this.storage.saveProduct(jobId, item.key, parsed);
            await queueManager.markVariantCompleted(item.key, variant.variant_key);
          },
        );

        if (variantResult.groups.length > 0) {
          parsed.variant_groups = variantResult.groups;
          parsed.variants = variantResult.variants;
        } else {
          parsed.variants = [];
        }
        parsed.errors.push(...variantResult.errors);
      } else {
        parsed.variants = [];
      }

      parsed.crawl_status = shouldStop()
        ? 'partially_completed'
        : parsed.errors.length > 0 && parsed.variants.length === 0 && parsed.variant_groups.length > 0
          ? 'partially_completed'
          : 'completed';
      parsed.crawled_at = nowIso();

      await this.storage.saveProduct(jobId, item.key, parsed);
      return parsed;
    } catch (err) {
      if (err instanceof UserActionRequiredError) {
        keepTabOpenForUser = true;
      }
      throw err;
    } finally {
      if (!keepTabOpenForUser) {
        await this.browserManager.closeDetailTab(page);
      }
    }
  }
}
