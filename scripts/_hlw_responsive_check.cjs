const { chromium } = require('@playwright/test');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge' });
  const widths = [320, 360, 390, 640, 960, 1440, 1920];
  const routes = [
    ['login', '/login'],
    ['home', '/home'],
    ['bazi', '/bazi'],
    ['settings', '/account/settings'],
  ];
  for (const [name, path] of routes) {
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await page.goto('http://localhost:3200' + path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => {
        const box = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
        };
        return {
          url: location.pathname,
          title: document.title,
          innerWidth: window.innerWidth,
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
          login: box('.login'),
          panel: box('.login__panel'),
          form: box('.lf'),
          nav: box('.nav'),
          menu: box('.nav__menu'),
          layoutAside: box('.layout__aside'),
          portalSide: box('.portal-page__side'),
          hero: box('.hero'),
          channels: box('.channels__grid'),
        };
      });
      console.log(name, width, JSON.stringify(m));
      await context.close();
    }
  }
  await browser.close();
})();
