import type { Page } from 'playwright';
import type { CrawlConfig, SearchProductSummary } from '../types/index.js';
import { SessionManager } from '../browser/session-manager.js';
import { FileStorage } from '../storage/file-storage.js';
import { JobLogger } from '../storage/logger.js';
import { SHOPEE_SELECTORS } from '../selectors/shopee-selectors.js';
import { parseSearchHtml } from '../parser/search-parser.js';
import { scrollIncrementally } from './scroll-handler.js';
import { randomDelay } from './human-behavior.js';

const MAX_SEARCH_PAGES_SAFETY = 30;
const SEARCH_SCROLL_MAX_STEPS = 80;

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
      const inputVal = await page
        .locator('input.shopee-searchbar-input__input')
        .first()
        .inputValue({ timeout: 1500 });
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
    let currentPage = 1;

    while (!shouldStop()) {
      await waitIfPaused();
      if (shouldStop()) {
        incomplete = true;
        break;
      }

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
        Math.max(700, Math.min(config.delayMs, 1800)),
        SEARCH_SCROLL_MAX_STEPS,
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

          return true;
        },
      );

      if (!scrollResult.reachedBottom) {
        incomplete = true;
        await this.logger.warn(
          jobId,
          'search',
          `Trang ${currentPage} có thể chưa cuộn tới cuối thật sự (đã dừng sau ${scrollResult.steps} bước).`,
        );
      }

      if (shouldStop()) {
        incomplete = true;
        break;
      }

      if (!config.allowPagination) {
        break;
      }

      if (currentPage >= MAX_SEARCH_PAGES_SAFETY) {
        incomplete = true;
        await this.logger.warn(
          jobId,
          'search',
          `Đạt giới hạn an toàn ${MAX_SEARCH_PAGES_SAFETY} trang tìm kiếm, dừng để tránh vòng lặp bất thường.`,
        );
        break;
      }

      const moved = await this.goToNextPage(page, currentPage);
      if (!moved) {
        await this.logger.info(jobId, 'search', 'Không còn trang tiếp theo hoặc nút phân trang bị vô hiệu hóa.');
        break;
      }

      currentPage++;
      await randomDelay(Math.max(1500, config.delayMs), config.delayMs + 2200);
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

  private async goToNextPage(page: Page, currentPage: number): Promise<boolean> {
    const nextSelectors = [
      ...SHOPEE_SELECTORS.search.nextPageButton,
      'a[aria-label="Next"]',
      'button[aria-label="Next"]',
    ];

    const previousUrl = page.url();
    const previousFirstCard = await this.getFirstResultHref(page);

    for (const sel of nextSelectors) {
      const btn = page.locator(sel).first();
      const count = await btn.count().catch(() => 0);
      if (count === 0) continue;

      const isDisabled = await btn
        .evaluate((el) => {
          const htmlEl = el as HTMLButtonElement;
          return (
            htmlEl.disabled === true ||
            el.getAttribute('aria-disabled') === 'true' ||
            el.className.toLowerCase().includes('disabled')
          );
        })
        .catch(() => false);

      if (isDisabled) return false;

      await btn.scrollIntoViewIfNeeded().catch(() => {});
      await randomDelay(400, 900);
      await btn.click({ timeout: 5_000 }).catch(() => {});
      await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});

      const changed = await this.waitForSearchPageChange(page, previousUrl, previousFirstCard, currentPage + 1);
      if (changed) {
        await randomDelay(900, 1600);
        return true;
      }
    }

    return false;
  }

  private async getFirstResultHref(page: Page): Promise<string | null> {
    try {
      return await page.evaluate(() => {
        const anchors = Array.from(document.querySelectorAll('a[href*="-i."], a[data-sqe="link"]'));
        for (const a of anchors) {
          const href = (a as HTMLAnchorElement).href;
          if (href) return href;
        }
        return null;
      });
    } catch {
      return null;
    }
  }

  private async waitForSearchPageChange(
    page: Page,
    previousUrl: string,
    previousFirstCard: string | null,
    expectedPage: number,
  ): Promise<boolean> {
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(500);
      const currentUrl = page.url();
      const currentFirstCard = await this.getFirstResultHref(page);

      const urlChanged = currentUrl !== previousUrl;
      const pageParam = this.getPageParam(currentUrl);
      const pageParamAdvanced = pageParam !== null && pageParam >= expectedPage - 1;
      const firstCardChanged =
        !!currentFirstCard && !!previousFirstCard && currentFirstCard !== previousFirstCard;
      const firstCardAppeared = !!currentFirstCard && !previousFirstCard;

      if (pageParamAdvanced || firstCardChanged || firstCardAppeared || (urlChanged && !!currentFirstCard)) {
        return true;
      }
    }
    return false;
  }

  private getPageParam(url: string): number | null {
    try {
      const parsed = new URL(url);
      const raw = parsed.searchParams.get('page');
      if (raw === null) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  }
}
