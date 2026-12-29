import { expect, test } from '@playwright/test';

test('the city loads, runs, saves and shows its build date', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto('/?seed=42&debug');
  await expect(page.locator('#loading')).toHaveClass(/done/, { timeout: 60_000 });
  await expect(page.locator('footer')).toContainText(/Built \d+ \w+ \d{4}/);
  await expect(page.locator('#population')).not.toHaveText('0');

  const day = await page.evaluate(
    () => (window as unknown as { city: { state: { day: number } } }).city.state.day,
  );
  await expect
    .poll(
      () => page.evaluate(() => (window as unknown as { city: { state: { day: number } } }).city.state.day),
      { timeout: 60_000 },
    )
    .toBeGreaterThan(day);
  await page.selectOption('#weather', 'snow');
  await expect(page.locator('#sky')).toHaveText('Snow', { timeout: 30_000 });

  await page.goto('about:blank');
  await page.goto('/?debug');
  await expect(page.locator('#loading')).toHaveClass(/done/, { timeout: 60_000 });
  expect(
    await page.evaluate(() => (window as unknown as { city: { state: { seed: number } } }).city.state.seed),
  ).toBe(42);
  expect(problems).toEqual([]);
});
