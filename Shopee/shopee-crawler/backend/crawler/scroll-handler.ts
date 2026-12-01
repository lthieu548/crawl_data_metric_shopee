import type { Page } from 'playwright';

export interface ScrollStepResult {
  scrollIndex: number;
  scrollY: number;
  scrollHeight: number;
  atBottom: boolean;
}

export async function scrollIncrementally(
  page: Page,
  stepPx = 700,
  waitMs = 700,
  maxSteps = 30,
  onStep?: (step: ScrollStepResult) => Promise<boolean | void>,
): Promise<{ reachedBottom: boolean; steps: number }> {
  let lastHeight = 0;
  let stagnantCount = 0;
  let steps = 0;

  // Start near top of page
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);

  for (let i = 1; i <= maxSteps; i++) {
    steps = i;
    const metrics = await page.evaluate((delta) => {
      window.scrollBy(0, delta);
      const scrollY = window.scrollY;
      const innerHeight = window.innerHeight;
      const scrollHeight = document.documentElement.scrollHeight;
      const atBottom = scrollY + innerHeight >= scrollHeight - 60;
      return { scrollY, scrollHeight, atBottom };
    }, stepPx);

    await page.waitForTimeout(waitMs);

    if (onStep) {
      const shouldContinue = await onStep({
        scrollIndex: i,
        scrollY: metrics.scrollY,
        scrollHeight: metrics.scrollHeight,
        atBottom: metrics.atBottom,
      });
      if (shouldContinue === false) {
        return { reachedBottom: metrics.atBottom, steps };
      }
    }

    if (metrics.atBottom) {
      if (metrics.scrollHeight === lastHeight) {
        stagnantCount++;
        if (stagnantCount >= 2) {
          return { reachedBottom: true, steps };
        }
      } else {
        stagnantCount = 0;
      }
    }
    lastHeight = metrics.scrollHeight;
  }

  return { reachedBottom: false, steps };
}
