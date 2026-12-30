import { test, expect, type Page } from '@playwright/test';

/**
 * Static content section (articles, topic pages, info pages). These pages are plain HTML
 * generated at build time (scripts/content/build.mjs), so no API mocking is needed.
 */

const MOBILE = { width: 390, height: 844 };

// Hermetic: never report test page views to Cloudflare Web Analytics. An empty script (not an
// abort) keeps the console free of load errors, which the hub test asserts on.
test.beforeEach(async ({ page }) => {
  await page.route('https://static.cloudflareinsights.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );
});

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function expectValidJsonLd(page: Page) {
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(blocks.length).toBeGreaterThan(0);
  for (const block of blocks) {
    const data = JSON.parse(block);
    expect(data['@context']).toBe('https://schema.org');
    expect(data['@type']).toBeTruthy();
  }
}

for (const hub of ['/artikler/', '/en/guides/']) {
  test(`hub ${hub} lists articles and every article renders on mobile`, async ({ page }) => {
    await page.setViewportSize(MOBILE);
    const errors = collectErrors(page);
    await page.goto(hub);
    await expect(page.locator('h1')).toBeVisible();
    await expectValidJsonLd(page);
    const hrefs = await page
      .locator('.cards .card a')
      .evaluateAll((as) =>
        Array.from(new Set(as.map((a) => (a as HTMLAnchorElement).getAttribute('href') ?? ''))),
      );
    expect(hrefs.length).toBeGreaterThanOrEqual(15);

    for (const href of hrefs) {
      const res = await page.goto(href);
      expect(res?.status(), href).toBe(200);
      await expect(page.locator('article h1')).toBeVisible();
      await expect(page.locator('.crumbs')).toBeVisible();
      await expect(page.locator('.sources li').first()).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /^https:\/\//);
      await expectValidJsonLd(page);
      await expectNoHorizontalOverflow(page);
    }
    expect(errors).toEqual([]);
  });
}

test('info pages exist in both languages', async ({ page }) => {
  for (const path of [
    '/om/',
    '/kontakt/',
    '/personvern/',
    '/vilkar/',
    '/en/about/',
    '/en/contact/',
    '/en/privacy/',
    '/en/terms/',
  ]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.locator('h1')).toBeVisible();
  }
});

test('privacy page carries the Google ads cookie disclosure', async ({ page }) => {
  await page.goto('/personvern/');
  await expect(
    page.locator('a[href="https://policies.google.com/technologies/partner-sites"]'),
  ).toHaveCount(1);
  await page.goto('/en/privacy/');
  await expect(
    page.locator('a[href="https://policies.google.com/technologies/partner-sites"]'),
  ).toHaveCount(1);
});

test('the app home page links to the guides without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.home-guides a[href="/artikler/"]')).toHaveCount(1);
  await expect(page.locator('.home-guides li a')).toHaveCount(6);
  await context.close();
});

test('every page carries the agentprose and Cloudflare Web Analytics snippets exactly once in <head>', async ({
  request,
}) => {
  const snippets = [
    '<script src="https://agentprose.cloud/v/0/agentprose.min.js" data-key="pk_WEUJLvFOv75ICLN_" defer></script>',
    `<script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "edac0b0609444360b0ef1180980d92f9"}'></script>`,
  ];
  for (const path of [
    '/',
    '/artikler/',
    '/artikler/kp-indeksen/',
    '/en/guides/kp-index/',
    '/om/',
    '/en/privacy/',
  ]) {
    const html = await (await request.get(path)).text();
    const head = html.slice(0, html.indexOf('</head>'));
    for (const snippet of snippets) {
      expect(head.split(snippet).length - 1, `${path}: ${snippet.slice(0, 60)}`).toBe(1);
    }
  }
});

test('the contact page shows the e-mail as a mailto link (nb + en)', async ({ page }) => {
  for (const path of ['/kontakt/', '/en/contact/']) {
    await page.goto(path);
    const link = page.locator('.prose a[href^="mailto:"]').first();
    await expect(link).toHaveAttribute('href', /^mailto:[^@\s]+@[^@\s]+\.[a-z]+$/);
    await expect(link).toHaveText(/@/);
  }
});

test('<html lang> follows the app language toggle', async ({ page }) => {
  // Keep the app offline: the language switch does not need any data.
  await page.route(/\/api\//, (route) => route.fulfill({ status: 503, body: '' }));
  await page.route(/^https:\/\/(?!localhost)/, (route) => route.abort());
  await page.addInitScript(() => window.localStorage.setItem('i18nextLng', 'nb'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'nb');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // The static guide links below the app stay Norwegian and say so.
  await expect(page.locator('section.home-guides')).toHaveAttribute('lang', 'nb');
  await page.getByRole('button', { name: 'NO', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'nb');
  // ?lang=en (links from the English guides) sets it on first load.
  await page.goto('/?lang=en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
