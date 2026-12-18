import { test, expect } from '@playwright/test';

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`DNA follows scroll in both directions at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const video = page.locator('.mv-motion video');
    await expect.poll(() => video.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
    await expect.poll(() => video.evaluate(element => element.paused)).toBe(true);
    const initial = await video.evaluate(element => element.currentTime);
    await page.waitForTimeout(300);
    expect(await video.evaluate(element => element.currentTime)).toBeCloseTo(initial, 1);

    const hero = await page.locator('#intro').boundingBox();
    const scroll = progress => page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), hero.y + hero.height * progress);
    await scroll(0.6);
    await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(5);
    const forward = await video.evaluate(element => element.currentTime);
    await scroll(0.15);
    await expect.poll(() => video.evaluate(element => element.currentTime)).toBeLessThan(forward - 2);
    await scroll(1);
    await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(9.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('reduced motion leaves the DNA still while scrolling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const video = page.locator('.mv-motion video');
  await expect.poll(() => video.evaluate(element => element.readyState)).toBeGreaterThanOrEqual(2);
  await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }));
  await page.waitForTimeout(300);
  expect(await video.evaluate(element => element.currentTime)).toBe(0);
  expect(await video.evaluate(element => element.paused)).toBe(true);
  expect(await page.locator('.mv-motion').evaluate(element => getComputedStyle(element).transform)).toBe('none');
});
