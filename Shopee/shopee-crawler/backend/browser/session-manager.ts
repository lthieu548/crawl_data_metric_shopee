import type { Page } from 'playwright';
import { SHOPEE_SELECTORS } from '../selectors/shopee-selectors.js';

export type SessionBlockReason =
  | 'login_required'
  | 'captcha_detected'
  | 'rate_limited'
  | null;

export interface SessionHealth {
  ok: boolean;
  reason: SessionBlockReason;
  message: string | null;
}

export class SessionManager {
  async checkPageHealth(page: Page): Promise<SessionHealth> {
    if (page.isClosed()) {
      return {
        ok: false,
        reason: 'login_required',
        message: 'Tab trình duyệt đã bị đóng.',
      };
    }

    const url = page.url().toLowerCase();
    for (const pattern of SHOPEE_SELECTORS.sessionGuards.loginUrlPatterns) {
      if (url.includes(pattern)) {
        return {
          ok: false,
          reason: 'login_required',
          message: 'Phiên đăng nhập đã hết hạn hoặc bị chuyển hướng đến trang đăng nhập. Vui lòng đăng nhập lại trên trình duyệt rồi nhấn Resume.',
        };
      }
    }

    if (url.includes('verify') || url.includes('captcha')) {
      return {
        ok: false,
        reason: 'captcha_detected',
        message: 'Phát hiện trang xác minh / CAPTCHA. Vui lòng hoàn tất xác minh thủ công trên trình duyệt rồi nhấn Resume.',
      };
    }

    let bodyText = '';
    try {
      bodyText = (await page.locator('body').innerText({ timeout: 3_000 })).toLowerCase();
    } catch {
      return { ok: true, reason: null, message: null };
    }

    // Only flag short/interstitial pages or explicit modal overlays for captcha/rate limit
    const isShortPage = bodyText.length < 1500;
    for (const pattern of SHOPEE_SELECTORS.sessionGuards.rateLimitTextPatterns) {
      if (bodyText.includes(pattern)) {
        return {
          ok: false,
          reason: 'rate_limited',
          message: `Phát hiện thông báo giới hạn truy cập ("${pattern}"). Đã dừng và lưu tiến độ. Vui lòng kiểm tra trình duyệt trước khi Resume.`,
        };
      }
    }

    if (isShortPage) {
      for (const pattern of SHOPEE_SELECTORS.sessionGuards.captchaTextPatterns) {
        if (bodyText.includes(pattern)) {
          return {
            ok: false,
            reason: 'captcha_detected',
            message: `Phát hiện yêu cầu xác minh ("${pattern}"). Vui lòng xử lý thủ công trên trình duyệt rồi nhấn Resume.`,
          };
        }
      }
    }

    return { ok: true, reason: null, message: null };
  }
}
