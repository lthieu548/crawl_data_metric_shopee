import type { Page } from 'playwright';
import type { CrawlConfig, SearchProductSummary } from '../types/index.js';
import { SessionManager } from '../browser/session-manager.js';
import { FileStorage } from '../storage/file-storage.js';
import { JobLogger } from '../storage/logger.js';
import { SHOPEE_SELECTORS } from '../selectors/shopee-selectors.js';
import { parseSearchHtml } from '../parser/search-parser.js';
import { scrollIncrementally } from './scroll-handler.js';
import { randomDelay } from './human-behavior.js';

export class UserActionRequiredError extends Error {
  public readonly reason: string;

  constructor(reason: string, message: string) {
    super(message);
    this.name = 'UserActionRequiredError';
    this.reason = reason;
  }
}

export interface SearchCrawlResult {
  results: SearchProductSummary[];
  keyword: string | null;
  searchUrl: string;
  incomplete: boolean;
}

export class SearchCrawler {
  private storage: FileStorage;
  private logger: JobLogger;
  private sessionManager: SessionManager;

  constructor(storage: FileStorage, logger: JobLogger, sessionManager: SessionManager) {
    this.storage = storage;
    this.logger = logger;
    this.sessionManager = sessionManager;
  }

  async extractKeyword(page: Page): Promise<string | null> {
    try {
      const url = new URL(page.url());
      const kw = url.searchParams.get('keyword');
      if (kw) return kw;
      const inputVal = await page.locator('input.shopee-searchbar-input__input').first().inputValue({ timeout: 1500 });
      return inputVal?.trim() || null;
    } catch {
      return null;
    }
  }

  async crawlSearchPages(
    page: Page,
    jobId: string,
    config: CrawlConfig,
    shouldStop: () => boolean,
    waitIfPaused: () => Promise<void>,
    onDiscovered: (items: SearchProductSummary[]) => Promise<void>,
  ): Promise<SearchCrawlResult> {
    const keyword = await this.extractKeyword(page);
    const searchUrl = page.url();
    const collectedMap = new Map<string, SearchProductSummary>();
    let incomplete = false;

    for (let currentPage = 1; currentPage <= config.maxPages; currentPage++) {
      if (shouldStop()) {
        incomplete = true;
        break;
      }
      await waitIfPaused();

      const health = await this.sessionManager.checkPageHealth(page);
      if (!health.ok) {
        throw new UserActionRequiredError(
          health.reason ?? 'blocked',
          health.message ?? 'Yêu cầu xác thực thủ công.',
        );
      }

      await this.logger.info(jobId, 'search', `Đang thu thập trang tìm kiếm ${currentPage}`, {
        url: page.url(),
      });

      const scrollResult = await scrollIncrementally(
        page,
        750,
        Math.max(500, Math.min(config.delayMs, 1500)),
        25,
        async (step) => {
          if (shouldStop()) return false;
          await waitIfPaused();

          const stepHealth = await this.sessionManager.checkPageHealth(page);
          if (!stepHealth.ok) {
            throw new UserActionRequiredError(
              stepHealth.reason ?? 'blocked',
              stepHealth.message ?? 'Yêu cầu xác thực thủ công.',
            );
          }

          const html = await page.content();
          const parsed = parseSearchHtml(html, keyword, currentPage, new URL(page.url()).origin);
          const newlyAdded: SearchProductSummary[] = [];

          for (const item of parsed) {
            if (collectedMap.size >= config.maxProducts) break;
            if (!collectedMap.has(item.normalized_url)) {
              item.source.position = collectedMap.size + 1;
              collectedMap.set(item.normalized_url, item);
              newlyAdded.push(item);
            }
          }

          if (newlyAdded.length > 0 || step.scrollIndex === 1 || step.atBottom) {
            await this.storage.saveSearchHtml(jobId, currentPage, step.scrollIndex, html);
          }

          if (newlyAdded.length > 0) {
            await this.storage.saveSearchResults(jobId, Array.from(collectedMap.values()));
            await onDiscovered(newlyAdded);
          }

          if (collectedMap.size >= config.maxProducts) {
            return false;
          }
          return true;
        },
      );

      if (!scrollResult.reachedBottom && collectedMap.size < config.maxProducts) {
        incomplete = true;
      }

      if (collectedMap.size >= config.maxProducts) {
        await this.logger.info(jobId, 'search', `Đã đạt giới hạn ${config.maxProducts} sản phẩm.`);
        break;
      }

      if (!config.allowPagination || currentPage >= config.maxPages) {
        break;
      }

      const moved = await this.goToNextPage(page);
      if (!moved) {
        await this.logger.info(jobId, 'search', 'Không còn trang tiếp theo hoặc nút phân trang bị vô hiệu hóa.');
        break;
      }

      await randomDelay(Math.max(1500, config.delayMs), config.delayMs + 2000);
    }

    const results = Array.from(collectedMap.values());
    await this.storage.saveSearchResults(jobId, results);

    return {
      results,
      keyword,
      searchUrl,
      incomplete,
    };
  }

  private async goToNextPage(page: Page): Promise<boolean> {
    const nextSelectors = [
      ...SHOPEE_SELECTORS.search.nextPageButton,
      'a[aria-label="Next"]',
      'button[aria-label="Next"]',
    ];
    for (const sel of nextSelectors) {
      const btn = page.locator(sel).first();
      const count = await btn.count();
      if (count === 0) continue;

      const isDisabled = await btn.evaluate((el) => {
        const htmlEl = el as HTMLButtonElement;
        return (
          htmlEl.disabled === true ||
          el.getAttribute('aria-disabled') === 'true' ||
          el.className.includes('disabled')
        );
      });

      if (isDisabled) return false;

      await btn.scrollIntoViewIfNeeded();
      await randomDelay(400, 900);
      await btn.click();
      await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});
      await randomDelay(1400, 2200);
      return true;
    }
    return false;
  }
}
