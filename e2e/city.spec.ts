import { expect, type Page, test } from '@playwright/test';

interface Debug {
  readonly city: {
    readonly state: {
      readonly seed: number;
      readonly day: number;
      readonly roads: readonly number[];
      readonly diagonals?: readonly number[];
      readonly lots: readonly unknown[];
    };
    readonly skip: (days: number) => void;
    readonly setSpeed: (speed: number) => void;
    readonly view: {
      readonly controls: { readonly target: { x: number; z: number } };
      readonly pick: (x: number, y: number) => { readonly x: number; readonly z: number } | undefined;
    };
  };
}

const ready = (page: Page) => expect(page.locator('#loading')).toHaveClass(/done/, { timeout: 60_000 });
const glance = (page: Page) =>
  page.evaluate(() => {
    const { state, view } = (window as unknown as Debug).city;
    return { seed: state.seed, day: state.day, x: Math.round(view.controls.target.x) };
  });

test('the city loads, survives a disaster and is there when you come back', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto('/?seed=42&debug');
  await ready(page);
  await expect(page.locator('footer')).toContainText(/Built \d+ \w+ \d{4}/);
  await expect(page.locator('#population')).not.toHaveText('0');

  const { day } = await glance(page);
  await expect.poll(async () => (await glance(page)).day, { timeout: 60_000 }).toBeGreaterThan(day);

  await page.click('#report-toggle');
  await expect(page.locator('#plans button').first()).toContainText(/ in [A-Z].*\. /, { timeout: 30_000 });
  await page.click('#report-close');

  await page.selectOption('#disaster', 'fire');
  await page.evaluate(() => (window as unknown as Debug).city.skip(6));
  await expect(page.locator('#alert')).toBeVisible({ timeout: 30_000 });

  // Leave with the camera moved and the game paused, then come back without a seed in the address.
  await page.evaluate(() => {
    const { city } = window as unknown as Debug;
    city.setSpeed(0);
    city.view.controls.target.x = 40;
  });
  const left = await glance(page);
  await page.goto('about:blank');
  await page.goto('/?debug');
  await ready(page);
  expect(await glance(page)).toEqual({ ...left, x: 40 });
  await expect(page.locator('#speeds button[aria-pressed=true]')).toHaveAttribute('aria-label', 'Pause');
  await expect(page.locator('#saved')).toContainText('Saved at');

  // Another city does not replace the first.
  await page.goto('/?seed=7&debug');
  await ready(page);
  await expect(page.locator('#cities option')).toHaveCount(2);
  expect(problems).toEqual([]);
});

test('overlays colour the map and explain themselves', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto('/?seed=42&debug');
  await ready(page);
  await expect(page.locator('#legend')).toBeHidden();
  await page.selectOption('#layer', 'police');
  await expect(page.locator('#legend-title')).toHaveText('Police', { timeout: 30_000 });
  await expect(page.locator('#legend-keys li')).toHaveCount(3);
  await expect(page.locator('#legend-summary')).toContainText('police station');

  // M puts it away and brings the same one back.
  await page.keyboard.press('m');
  await expect(page.locator('#legend')).toBeHidden();
  await page.keyboard.press('m');
  await expect(page.locator('#legend-title')).toHaveText('Police', { timeout: 30_000 });
  await page.click('#legend-close');
  await expect(page.locator('#legend')).toBeHidden();
  await expect(page.locator('#layer')).toHaveValue('');
  expect(problems).toEqual([]);
});

test('a player can draw a road and undo it, even before the first frame', async ({ page }) => {
  // Slow machines can receive a click before anything is drawn. This makes every machine do it.
  await page.addInitScript(() => {
    const draw = window.requestAnimationFrame.bind(window);
    let held = true;
    window.requestAnimationFrame = (frame) =>
      held
        ? window.setTimeout(() => {
            held = false;
            draw(frame);
          }, 5000)
        : draw(frame);
  });
  await page.goto('/?seed=42&start=build&debug');
  await ready(page);
  await expect(page.locator('#build')).toBeVisible();
  await expect(page.locator('#auto-mayor')).not.toBeChecked();
  await page.evaluate(() => (window as unknown as Debug).city.setSpeed(0));
  const size = () =>
    page.evaluate(() => {
      const { roads, lots } = (window as unknown as Debug).city.state;
      return { roads: roads.length, lots: lots.length };
    });
  const before = await size();

  await page.keyboard.press('2');
  await page.mouse.move(700, 180);
  await page.mouse.down();
  await page.mouse.move(900, 180);
  await expect(page.locator('#hint')).toContainText('road tile', { timeout: 30_000 });
  await page.mouse.up();
  await expect.poll(async () => (await size()).roads, { timeout: 30_000 }).toBeGreaterThan(before.roads);

  await page.keyboard.press('Control+z');
  await expect.poll(size, { timeout: 30_000 }).toEqual(before);
});

test('new cities have maps of their own, unless the test map is wanted', async ({ page }) => {
  await page.goto('/?seed=7&debug');
  await ready(page);
  const start = async (testMap: boolean) => {
    await page.click('#new-city');
    await expect(page.locator('#test-map')).not.toBeChecked();
    if (testMap) await page.check('#test-map');
    await Promise.all([page.waitForNavigation(), page.click('#start-build')]);
    await ready(page);
    return glance(page);
  };
  expect((await start(false)).seed).toBeGreaterThanOrEqual(1_000_000);
  expect((await start(true)).seed).toBe(42);

  // The test map starts afresh, even when there is already a city on it.
  await page.evaluate(() => (window as unknown as Debug).city.skip(100));
  const later = await glance(page);
  const again = await start(true);
  expect(again.seed).toBe(42);
  expect(again.day).toBeLessThan(later.day);
  await expect(page.locator('#cities option')).toHaveCount(3);
});

test('clicks land on the right tile where the streets curve', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto('/?seed=1277650&start=build&debug');
  await ready(page);
  await page.evaluate(() => (window as unknown as Debug).city.setSpeed(0));
  const roads = () => page.evaluate(() => (window as unknown as Debug).city.state.roads);
  const before = await roads();

  await page.keyboard.press('2');
  const [from, to] = [
    { x: 700, y: 180 },
    { x: 900, y: 180 },
  ];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await expect(page.locator('#hint')).toContainText('road tile', { timeout: 30_000 });
  const under = await page.evaluate(
    (points) => {
      const { view } = (window as unknown as Debug).city;
      return points.map(({ x, y }) => view.pick(x, y)).map((tile) => (tile ? tile.z * 120 + tile.x : -1));
    },
    [from, to],
  );
  await page.mouse.up();
  await expect.poll(async () => (await roads()).length, { timeout: 30_000 }).toBeGreaterThan(before.length);
  expect(await roads()).toEqual(expect.arrayContaining(under));
  expect(problems).toEqual([]);
});

test('pressing 2 twice draws a diagonal road, and undo removes it', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  await page.goto('/?seed=42&start=build&debug');
  await ready(page);
  await page.evaluate(() => (window as unknown as Debug).city.setSpeed(0));
  const links = () => page.evaluate(() => (window as unknown as Debug).city.state.diagonals?.length ?? 0);
  await page.keyboard.press('2');
  await page.keyboard.press('2');
  await expect(page.locator('#tools button[aria-pressed=true]')).toContainText('Diagonal');
  await page.mouse.move(700, 130);
  await page.mouse.down();
  await page.mouse.move(860, 200);
  await expect(page.locator('#hint')).toContainText('road tile', { timeout: 30_000 });
  await page.mouse.up();
  await expect.poll(links, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.keyboard.press('Control+z');
  await expect.poll(links, { timeout: 30_000 }).toBe(0);
  expect(problems).toEqual([]);
});
