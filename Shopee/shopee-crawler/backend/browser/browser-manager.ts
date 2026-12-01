import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { FileStorage } from '../storage/file-storage.js';

const CDP_PORT = Number(process.env.SHOPEE_CDP_PORT ?? 9222);
const CDP_URL = `http://127.0.0.1:${CDP_PORT}`;

function findChromeExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe')
      : undefined,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return chromium.executablePath();
}

export async function isCdpReady(cdpUrl = CDP_URL): Promise<boolean> {
  try {
    const res = await fetch(`${cdpUrl}/json/version`);
    return res.ok;
  } catch {
    return false;
  }
}

export class BrowserManager {
  private storage: FileStorage;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private searchPage: Page | null = null;
  private spawnedProcess: ChildProcess | null = null;
  private cdpLaunched = false;

  constructor(storage: FileStorage) {
    this.storage = storage;
  }

  isOpen(): boolean {
    if (this.context) {
      try {
        return this.context.pages().length >= 0;
      } catch {
        this.context = null;
        this.browser = null;
        this.cdpLaunched = false;
        return false;
      }
    }
    return this.cdpLaunched;
  }

  async checkOpenAsync(): Promise<boolean> {
    if (this.isOpen()) return true;
    const ready = await isCdpReady(CDP_URL);
    this.cdpLaunched = ready;
    return ready;
  }

  /**
   * Launches a normal Chrome/Chromium browser with a persistent profile directory
   * without attaching Playwright CDP yet, so manual login & browsing happen in a
   * completely normal browser session.
   */
  async openBrowser(initialUrl = 'https://shopee.vn', customProfileDir?: string): Promise<{ url: string; profileDir: string }> {
    await this.storage.init();
    const profileDir = customProfileDir?.trim()
      ? path.resolve(customProfileDir.trim())
      : this.storage.browserProfileDir;

    if (!(await isCdpReady(CDP_URL))) {
      const exePath = findChromeExecutable();
      this.spawnedProcess = spawn(
        exePath,
        [
          `--remote-debugging-port=${CDP_PORT}`,
          `--user-data-dir=${profileDir}`,
          '--no-first-run',
          '--no-default-browser-check',
          '--start-maximized',
          initialUrl,
        ],
        {
          detached: true,
          stdio: 'ignore',
        },
      );
      this.spawnedProcess.unref();

      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        if (await isCdpReady(CDP_URL)) break;
        await new Promise((r) => setTimeout(r, 300));
      }
    }

    if (!(await isCdpReady(CDP_URL))) {
      throw new Error(
        `Không thể khởi chạy Chrome/Chromium với CDP tại ${CDP_URL}. Hãy thử mở Chrome thủ công với --remote-debugging-port=${CDP_PORT}.`,
      );
    }

    this.cdpLaunched = true;
    return { url: initialUrl, profileDir };
  }

  private async ensureConnected(): Promise<BrowserContext> {
    if (this.context) {
      try {
        if (this.context.pages().length >= 0) {
          return this.context;
        }
      } catch {
        this.context = null;
        this.browser = null;
      }
    }

    if (!(await isCdpReady(CDP_URL))) {
      throw new Error(
        `Trình duyệt chưa sẵn sàng tại ${CDP_URL}. Vui lòng nhấn "Open Browser" trước.`,
      );
    }

    this.browser = await chromium.connectOverCDP(CDP_URL);
    const contexts = this.browser.contexts();
    this.context = contexts[0] ?? (await this.browser.newContext({ viewport: null }));
    this.cdpLaunched = true;

    this.browser.on('disconnected', () => {
      this.browser = null;
      this.context = null;
      this.searchPage = null;
      this.cdpLaunched = false;
    });

    return this.context;
  }

  getContext(): BrowserContext {
    if (!this.context) {
      throw new Error('Trình duyệt chưa được kết nối. Vui lòng nhấn "Open Browser" hoặc "Start".');
    }
    return this.context;
  }

  getBestActivePage(): Page | null {
    if (!this.context) return null;
    const pages = this.context.pages().filter((p) => !p.isClosed());
    if (pages.length === 0) return null;

    const searchTab = pages.find((p) => {
      const url = p.url();
      return url.includes('shopee.') && (url.includes('/search') || url.includes('keyword='));
    });
    if (searchTab) {
      this.searchPage = searchTab;
      return searchTab;
    }

    const shopeeTab = pages.find((p) => p.url().includes('shopee.'));
    if (shopeeTab) {
      this.searchPage = shopeeTab;
      return shopeeTab;
    }

    return pages[pages.length - 1];
  }

  async acquireSearchPage(): Promise<Page> {
    await this.ensureConnected();
    const page = this.getBestActivePage();
    if (!page) {
      throw new Error(
        'Không tìm thấy tab Shopee đang mở. Vui lòng mở trình duyệt và truy cập trang kết quả tìm kiếm.',
      );
    }
    this.searchPage = page;
    return page;
  }

  getSearchPage(): Page | null {
    if (this.searchPage && !this.searchPage.isClosed()) {
      return this.searchPage;
    }
    return this.getBestActivePage();
  }

  async openDetailTab(url: string): Promise<Page> {
    const context = await this.ensureConnected();
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    return page;
  }

  async closeDetailTab(page: Page): Promise<void> {
    try {
      if (!page.isClosed() && page !== this.searchPage) {
        await page.close();
      }
    } catch {
      // Ignore already-closed tab errors
    }
  }

  async close(): Promise<void> {
    if (this.browser) {
      try {
        await this.browser.close();
      } finally {
        this.browser = null;
        this.context = null;
        this.searchPage = null;
        this.cdpLaunched = false;
      }
    }
  }
}
