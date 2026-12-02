import EventEmitter from 'node:events';
import type {
  CrawlConfig,
  JobState,
  LogEntry,
  QueueItem,
} from '../types/index.js';
import { DEFAULT_CRAWL_CONFIG } from '../types/index.js';
import { BrowserManager } from '../browser/browser-manager.js';
import { SessionManager } from '../browser/session-manager.js';
import { FileStorage, nowIso } from '../storage/file-storage.js';
import { JobLogger } from '../storage/logger.js';
import { QueueManager } from '../queue/queue-manager.js';
import { JsonExporter } from '../exporter/json-exporter.js';
import { SearchCrawler, UserActionRequiredError } from './search-crawler.js';
import { ProductCrawler } from './product-crawler.js';

export class CrawlOrchestrator extends EventEmitter {
  public readonly storage: FileStorage;
  public readonly logger: JobLogger;
  public readonly browserManager: BrowserManager;
  public readonly sessionManager: SessionManager;
  public readonly exporter: JsonExporter;

  private searchCrawler: SearchCrawler;
  private productCrawler: ProductCrawler;

  private currentJob: JobState | null = null;
  private queueManager: QueueManager | null = null;
  private isPaused = false;
  private stopRequested = false;
  private runningPromise: Promise<void> | null = null;
  private pauseResolvers: Array<() => void> = [];

  constructor(rootDir: string) {
    super();
    this.storage = new FileStorage(rootDir);
    this.logger = new JobLogger(this.storage, (jobId, entry: LogEntry) => {
      this.emit('log', { jobId, entry });
    });
    this.browserManager = new BrowserManager(this.storage);
    this.sessionManager = new SessionManager();
    this.exporter = new JsonExporter(this.storage);
    this.searchCrawler = new SearchCrawler(this.storage, this.logger, this.sessionManager);
    this.productCrawler = new ProductCrawler(
      this.browserManager,
      this.sessionManager,
      this.storage,
      this.logger,
    );
  }

  async init(): Promise<void> {
    await this.storage.init();
    const jobs = await this.storage.listJobs();
    if (jobs.length > 0) {
      const latest = jobs[0];
      latest.config = this.sanitizeConfig(latest.config);
      // If backend restarted while a job was running, mark it paused so user can resume safely
      if (latest.status === 'running') {
        latest.status = 'paused';
        latest.pause_reason = 'Ứng dụng đã khởi động lại. Nhấn Resume để tiếp tục.';
        latest.updated_at = nowIso();
      }
      await this.storage.saveJobState(latest);
      this.currentJob = latest;
      this.queueManager = new QueueManager(this.storage, latest.job_id);
      await this.queueManager.load();
      await this.queueManager.resetInterruptedToPending();
    }
  }

  getStatusSnapshot(): {
    browserOpen: boolean;
    job: JobState | null;
    queue: QueueItem[];
  } {
    return {
      browserOpen: this.browserManager.isOpen(),
      job: this.currentJob,
      queue: this.queueManager?.getItems() ?? [],
    };
  }

  async openBrowser(profileDir?: string): Promise<{ ok: true; url: string; profileDir: string }> {
    const res = await this.browserManager.openBrowser('https://shopee.vn', profileDir);
    this.emit('state', this.getStatusSnapshot());
    return { ok: true, url: res.url, profileDir: res.profileDir };
  }

  private generateJobId(): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `job_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  private sanitizeConfig(input?: Partial<CrawlConfig> | null): CrawlConfig {
    const raw = (input ?? {}) as Record<string, unknown>;
    const bool = (value: unknown, fallback: boolean) =>
      typeof value === 'boolean' ? value : fallback;
    const num = (value: unknown, fallback: number, min: number, max: number) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
      return Math.min(max, Math.max(min, Math.floor(value)));
    };

    return {
      delayMs: num(raw.delayMs, DEFAULT_CRAWL_CONFIG.delayMs, 300, 15000),
      maxRetries: num(raw.maxRetries, DEFAULT_CRAWL_CONFIG.maxRetries, 0, 5),
      crawlVariants: bool(raw.crawlVariants, DEFAULT_CRAWL_CONFIG.crawlVariants),
      allowPagination: bool(raw.allowPagination, DEFAULT_CRAWL_CONFIG.allowPagination),
      saveVariantHtml: bool(raw.saveVariantHtml, DEFAULT_CRAWL_CONFIG.saveVariantHtml),
    };
  }

  private async updateJob(patch: Partial<JobState>): Promise<void> {
    if (!this.currentJob) return;
    const products = await this.storage.loadAllProducts(this.currentJob.job_id);
    const totalVariants = products.reduce((sum, p) => sum + p.variants.length, 0);
    const stats = this.queueManager
      ? this.queueManager.computeStats(totalVariants)
      : this.currentJob.stats;

    const merged = { ...this.currentJob, ...patch };
    merged.config = this.sanitizeConfig(merged.config);

    this.currentJob = {
      ...merged,
      stats,
      updated_at: nowIso(),
    };
    await this.storage.saveJobState(this.currentJob);
    this.emit('state', this.getStatusSnapshot());
  }

  private shouldStop = (): boolean => this.stopRequested;

  private waitIfPaused = async (): Promise<void> => {
    while (this.isPaused && !this.stopRequested) {
      await new Promise<void>((resolve) => {
        this.pauseResolvers.push(resolve);
      });
    }
  };

  async startNewJob(partialConfig?: Partial<CrawlConfig>): Promise<JobState> {
    if (this.runningPromise) {
      throw new Error('Một phiên thu thập đang chạy. Vui lòng tạm dừng hoặc dừng trước khi bắt đầu phiên mới.');
    }

    const searchPage = await this.browserManager.acquireSearchPage();
    const health = await this.sessionManager.checkPageHealth(searchPage);
    if (!health.ok) {
      throw new Error(health.message ?? 'Trang Shopee hiện tại yêu cầu đăng nhập hoặc xác minh.');
    }

    const config: CrawlConfig = this.sanitizeConfig(partialConfig);
    const jobId = this.generateJobId();
    await this.storage.initJobDirs(jobId);

    const keyword = await this.searchCrawler.extractKeyword(searchPage);
    const newJob: JobState = {
      job_id: jobId,
      status: 'running',
      phase: 'search',
      search_phase_completed: false,
      pause_reason: null,
      keyword,
      search_url: searchPage.url(),
      search_incomplete: false,
      config,
      created_at: nowIso(),
      updated_at: nowIso(),
      current_product_key: null,
      current_product_name: null,
      stats: {
        discovered: 0,
        pending: 0,
        processing: 0,
        completed: 0,
        partially_completed: 0,
        failed: 0,
        skipped: 0,
        waiting_for_user: 0,
        total_variants: 0,
      },
    };

    this.currentJob = newJob;
    this.queueManager = new QueueManager(this.storage, jobId);
    this.isPaused = false;
    this.stopRequested = false;

    await this.storage.saveJobState(newJob);
    await this.queueManager.save();
    await this.logger.info(jobId, 'system', 'Bắt đầu phiên thu thập mới', {
      keyword,
      config,
      searchUrl: searchPage.url(),
    });

    this.emit('state', this.getStatusSnapshot());

    this.runningPromise = this.runJobPipeline(true).finally(() => {
      this.runningPromise = null;
    });

    return newJob;
  }

  async pause(): Promise<void> {
    if (!this.currentJob) return;
    this.isPaused = true;
    await this.logger.info(this.currentJob.job_id, 'system', 'Người dùng tạm dừng phiên thu thập.');
    await this.updateJob({ status: 'paused', pause_reason: 'Tạm dừng bởi người dùng.' });
  }

  async resume(jobId?: string): Promise<void> {
    if (jobId && (!this.currentJob || this.currentJob.job_id !== jobId)) {
      const loaded = await this.storage.loadJobState(jobId);
      if (!loaded) throw new Error(`Không tìm thấy job ${jobId}`);
      this.currentJob = loaded;
      this.queueManager = new QueueManager(this.storage, jobId);
      await this.queueManager.load();
    }

    if (!this.currentJob || !this.queueManager) {
      throw new Error('Không có phiên thu thập nào để tiếp tục.');
    }

    // Ensure browser is open before resuming
    if (!this.browserManager.isOpen()) {
      await this.browserManager.openBrowser(this.currentJob.search_url ?? 'https://shopee.vn');
    }

    await this.queueManager.resetInterruptedToPending();
    this.isPaused = false;
    this.stopRequested = false;
    while (this.pauseResolvers.length > 0) {
      const resolve = this.pauseResolvers.shift();
      resolve?.();
    }

    await this.updateJob({ status: 'running', pause_reason: null });
    await this.logger.info(this.currentJob.job_id, 'system', 'Tiếp tục phiên thu thập.');

    if (!this.runningPromise) {
      const shouldRunSearch = !this.currentJob.search_phase_completed;
      this.runningPromise = this.runJobPipeline(shouldRunSearch).finally(() => {
        this.runningPromise = null;
      });
    }
  }

  async stop(): Promise<void> {
    if (!this.currentJob) return;
    this.stopRequested = true;
    this.isPaused = false;
    while (this.pauseResolvers.length > 0) {
      const resolve = this.pauseResolvers.shift();
      resolve?.();
    }
    await this.logger.warn(this.currentJob.job_id, 'system', 'Người dùng yêu cầu dừng phiên thu thập.');
    await this.updateJob({
      status: 'stopped',
      pause_reason: 'Đã dừng bởi người dùng.',
      current_product_key: null,
      current_product_name: null,
    });
  }

  async deleteJob(jobId: string): Promise<void> {
    if (this.runningPromise && this.currentJob?.job_id === jobId) {
      throw new Error('Không thể xóa job đang chạy. Vui lòng dừng job trước.');
    }
    await this.storage.deleteJobDir(jobId);

    if (this.currentJob?.job_id === jobId) {
      const remaining = await this.storage.listJobs();
      if (remaining.length > 0) {
        this.currentJob = remaining[0];
        this.queueManager = new QueueManager(this.storage, remaining[0].job_id);
        await this.queueManager.load();
      } else {
        this.currentJob = null;
        this.queueManager = null;
      }
    }
    this.emit('state', this.getStatusSnapshot());
  }

  async retryFailed(jobId?: string): Promise<void> {
    if (this.runningPromise) {
      throw new Error('Phiên thu thập đang chạy. Vui lòng đợi hoặc dừng trước khi thử lại.');
    }
    if (jobId && (!this.currentJob || this.currentJob.job_id !== jobId)) {
      const loaded = await this.storage.loadJobState(jobId);
      if (!loaded) throw new Error(`Không tìm thấy job ${jobId}`);
      loaded.config = this.sanitizeConfig(loaded.config);
      this.currentJob = loaded;
      this.queueManager = new QueueManager(this.storage, jobId);
      await this.queueManager.load();
    }
    if (!this.currentJob || !this.queueManager) {
      throw new Error('Không có job nào để thử lại.');
    }

    if (!this.browserManager.isOpen()) {
      await this.browserManager.openBrowser(this.currentJob.search_url ?? 'https://shopee.vn');
    }

    const resetCount = await this.queueManager.resetFailedToPending();
    await this.logger.info(
      this.currentJob.job_id,
      'system',
      `Đặt lại ${resetCount} sản phẩm lỗi về trạng thái chờ.`,
    );

    if (resetCount === 0) {
      await this.updateJob({});
      return;
    }

    this.isPaused = false;
    this.stopRequested = false;
    await this.updateJob({ status: 'running', pause_reason: null });

    this.runningPromise = this.runJobPipeline(false).finally(() => {
      this.runningPromise = null;
    });
  }

  private async runJobPipeline(runSearchPhase: boolean): Promise<void> {
    if (!this.currentJob || !this.queueManager) return;
    const jobId = this.currentJob.job_id;
    const config = this.currentJob.config;

    try {
      if (runSearchPhase) {
        await this.updateJob({ phase: 'search' });
        await this.logger.info(jobId, 'search', 'Giai đoạn 1/2: Đang quét các trang tìm kiếm và lưu danh sách sản phẩm...');
        const searchPage = await this.browserManager.acquireSearchPage();
        const searchResult = await this.searchCrawler.crawlSearchPages(
          searchPage,
          jobId,
          config,
          this.shouldStop,
          this.waitIfPaused,
          async (discovered) => {
            if (!this.queueManager) return;
            await this.queueManager.addSearchResults(discovered);
            await this.updateJob({});
          },
        );

        await this.logger.info(
          jobId,
          'search',
          `Hoàn tất giai đoạn 1: Đã lưu ${this.queueManager.getItems().length} sản phẩm vào hàng đợi. Chuyển sang giai đoạn 2 (chi tiết sản phẩm).`,
        );

        await this.updateJob({
          phase: 'products',
          search_phase_completed: true,
          keyword: searchResult.keyword,
          search_url: searchResult.searchUrl,
          search_incomplete: searchResult.incomplete,
        });
      } else {
        await this.updateJob({ phase: 'products' });
      }

      // Product detail loop
      while (!this.stopRequested) {
        await this.waitIfPaused();
        if (this.stopRequested) break;

        const nextItem = this.queueManager.getNextPending();
        if (!nextItem) break;

        await this.queueManager.updateItem(nextItem.key, {
          status: 'processing',
          attempts: nextItem.attempts + 1,
        });
        await this.updateJob({
          current_product_key: nextItem.key,
          current_product_name: nextItem.name,
        });

        await this.logger.info(jobId, 'product', `Đang xử lý: ${nextItem.name ?? nextItem.url}`, {
          key: nextItem.key,
          attempt: nextItem.attempts + 1,
        });

        try {
          const record = await this.productCrawler.crawlProduct(
            jobId,
            nextItem,
            this.queueManager,
            config,
            this.shouldStop,
            this.waitIfPaused,
          );

          await this.queueManager.updateItem(nextItem.key, {
            status: record.crawl_status,
            last_error: record.errors.length > 0 ? record.errors[0] : null,
          });
          await this.logger.info(jobId, 'product', `Hoàn tất: ${record.name ?? nextItem.key}`, {
            variants: record.variants.length,
            status: record.crawl_status,
          });
        } catch (err: unknown) {
          if (err instanceof UserActionRequiredError) {
            await this.queueManager.updateItem(nextItem.key, {
              status: 'waiting_for_user',
              last_error: err.message,
            });
            await this.storage.appendError(jobId, {
              timestamp: nowIso(),
              stage: 'browser',
              product_key: nextItem.key,
              url: nextItem.url,
              message: err.message,
              recoverable: true,
            });
            throw err;
          }

          const msg = err instanceof Error ? err.message : String(err);
          const updatedAttempts = nextItem.attempts + 1;
          const canRetry = updatedAttempts <= config.maxRetries;

          await this.queueManager.updateItem(nextItem.key, {
            status: canRetry ? 'pending' : 'failed',
            last_error: msg,
          });
          await this.storage.appendError(jobId, {
            timestamp: nowIso(),
            stage: 'product',
            product_key: nextItem.key,
            url: nextItem.url,
            message: msg,
            recoverable: canRetry,
          });
          await this.logger.error(jobId, 'product', `Lỗi xử lý ${nextItem.key}: ${msg}`, {
            willRetry: canRetry,
          });
        }

        await this.updateJob({
          current_product_key: null,
          current_product_name: null,
        });

        if (!this.stopRequested && config.delayMs > 0) {
          const jitter = Math.floor(Math.random() * 1800);
          await new Promise((r) => setTimeout(r, config.delayMs + jitter));
        }
      }

      if (this.stopRequested) {
        await this.exporter.exportJob(jobId);
        await this.updateJob({
          status: 'stopped',
          current_product_key: null,
          current_product_name: null,
        });
        return;
      }

      await this.exporter.exportJob(jobId);
      await this.logger.info(jobId, 'system', 'Phiên thu thập đã hoàn tất và xuất file products.json.');
      await this.updateJob({
        status: 'completed',
        phase: 'completed',
        pause_reason: null,
        current_product_key: null,
        current_product_name: null,
      });
    } catch (err: unknown) {
      if (err instanceof UserActionRequiredError) {
        this.isPaused = true;
        await this.logger.warn(jobId, 'browser', err.message, { reason: err.reason });
        await this.updateJob({
          status: 'waiting_for_user',
          pause_reason: err.message,
          current_product_key: null,
          current_product_name: null,
        });
        return;
      }

      const msg = err instanceof Error ? err.message : String(err);
      await this.storage.appendError(jobId, {
        timestamp: nowIso(),
        stage: 'system',
        product_key: null,
        url: null,
        message: msg,
        recoverable: false,
      });
      await this.logger.error(jobId, 'system', `Lỗi hệ thống: ${msg}`);
      await this.updateJob({
        status: 'error',
        pause_reason: msg,
        current_product_key: null,
        current_product_name: null,
      });
    }
  }
}
