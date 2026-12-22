import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const root = resolve("out");
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const mime = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".woff2": "font/woff2", ".wav": "audio/wav", ".txt": "text/plain",
  ".png": "image/png", ".ico": "image/vnd.microsoft.icon", ".webmanifest": "application/manifest+json",
};
let serveLegacyBata = false;
let homeRequests = 0;
const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  try {
    if (!pathname.startsWith(`${basePath}/`)) throw new Error("Outside export mount path");
    const path = pathname.slice(basePath.length);
    if (serveLegacyBata && path === "/sw.js") {
      response.writeHead(200, { "Content-Type": mime[".js"] }).end(`
        const scope = self.registration.scope;
        const index = new URL("index.html", scope).href;
        const name = "bata-pwa:" + scope + ":test";
        self.addEventListener("install", event => {
          event.waitUntil(caches.open(name).then(cache => cache.add(index)));
        });
        self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
        self.addEventListener("fetch", event => {
          if (event.request.mode === "navigate" && event.request.url === scope) {
            event.respondWith(caches.open(name).then(cache => cache.match(index)));
          }
        });
      `);
      return;
    }
    if (serveLegacyBata && (path === "/" || path === "/index.html")) {
      response.writeHead(200, { "Content-Type": mime[".html"], "Cache-Control": "no-store" }).end(`
        <!doctype html><h1>Old Bata</h1><script>navigator.serviceWorker.register("./sw.js")</script>
      `);
      return;
    }
    if (path === "/") homeRequests++;
    const file = resolve(root, "." + (path.endsWith("/") ? path + "index.html" : path));
    if (!file.startsWith(root + sep)) throw new Error("Outside export directory");
    const contents = await readFile(file);
    response.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" });
    response.end(contents);
  } catch {
    response.writeHead(404).end();
  }
});

let browser;
let siteUrl;
before(async () => {
  assert.ok(existsSync(resolve(root, "index.html")), "Run npm run build before testing the static export.");
  const executablePath = process.env.BATA2_CHROMIUM ??
    ["/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
  browser = await chromium.launch({ executablePath, args: ["--disable-dev-shm-usage"] });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  siteUrl = `http://localhost:${server.address().port}${basePath}/`;
});

after(async () => {
  await browser?.close();
  server.close();
});

test("the existing Bata worker upgrades in place and the export works offline", { timeout: 30000 }, async () => {
  const context = await browser.newContext({ locale: "en-GB" });
  context.setDefaultTimeout(6500);
  const page = await context.newPage();
  await page.addInitScript(() => {
    navigator.serviceWorker.addEventListener("controllerchange", () => { window.bataControllerChanged = true; });
  });
  try {
    serveLegacyBata = true;
    await page.goto(siteUrl);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    assert.ok((await page.reload()).fromServiceWorker());
    await page.evaluate(async () => {
      await caches.open("unrelated-site");
      localStorage.setItem("bata-test-preference", "saved");
    });

    serveLegacyBata = false;
    await page.reload();
    await page.waitForFunction(() => window.bataControllerChanged &&
      navigator.serviceWorker.controller?.state === "activated");
    assert.ok(await page.getByRole("heading", { name: "Old Bata" }).isVisible());

    const requestsBeforeReload = homeRequests;
    await page.reload();
    await page.getByRole("heading", { name: "Library" }).waitFor();
    assert.ok(homeRequests > requestsBeforeReload, "An online reload should reach the server");
    assert.equal(await page.evaluate(() => localStorage.getItem("bata-test-preference")), "saved");
    const cacheNames = await page.evaluate(() => caches.keys());
    assert.ok(cacheNames.includes("unrelated-site"));
    assert.ok(cacheNames.some(name => name.startsWith(`bata2-pwa:${siteUrl}:`)));
    assert.ok(!cacheNames.some(name => name.startsWith(`bata-pwa:${siteUrl}:`)));
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), `${siteUrl}sw.js`);

    const manifestUrl = `${siteUrl}manifest.webmanifest`;
    assert.equal(await page.locator('link[rel="manifest"]').evaluate(link => link.href), manifestUrl);
    const manifest = await (await context.request.get(manifestUrl)).json();
    assert.equal(new URL(manifest.start_url, manifestUrl).href, siteUrl);
    assert.equal(new URL(manifest.scope, manifestUrl).href, siteUrl);
    assert.equal(manifest.display, "standalone");
    for (const icon of manifest.icons) {
      assert.ok((await context.request.get(new URL(icon.src, manifestUrl).href)).ok());
    }

    await page.close();
    await context.setOffline(true);
    const offline = await context.newPage();
    await installMidiFixture(offline, { mappings: { 36: "kick", 38: "snare" } });
    assert.ok((await offline.goto(siteUrl)).fromServiceWorker());
    await offline.getByRole("heading", { name: "Library" }).waitFor();
    await offline.evaluate(() => { window.bataOfflineTab = true; });
    await offline.getByRole("link", { name: /Reading I — F/ }).click();
    await offline.waitForURL("**/practice/reading-f/");
    await offline.locator(".vf-notehead").first().waitFor({ state: "attached" });
    assert.ok(await offline.evaluate(() => window.bataOfflineTab), "Offline links should navigate within the app");
    const [samples] = await Promise.all([
      Promise.all(["hihat", "kick", "snare"].map(instrument => offline.waitForResponse(`${siteUrl}sounds/${instrument}.wav`))),
      offline.getByRole("button", { name: "Play", exact: true }).click(),
    ]);
    assert.ok(samples.every(sample => sample.ok() && sample.fromServiceWorker()));
    await offline.getByRole("button", { name: "Pause", exact: true }).waitFor();

    assert.ok((await offline.goto(`${siteUrl}practice/free/`)).fromServiceWorker());
    await offline.getByRole("heading", { name: "Free practice" }).waitFor();
    await offline.getByRole("button", { name: "Record", exact: true }).click();
    await offline.getByRole("button", { name: "Stop recording" }).waitFor();
  } finally {
    serveLegacyBata = false;
    await context.close();
  }
});

test("a first visit installs an offline-capable PWA", async () => {
  const context = await browser.newContext({ locale: "en-GB" });
  context.setDefaultTimeout(6500);
  try {
    const page = await context.newPage();
    await page.goto(siteUrl);
    const faviconUrl = `${siteUrl}favicon.ico`;
    assert.equal(await page.locator('head link[rel="icon"]').evaluate(link => link.href), faviconUrl);
    assert.ok((await context.request.get(faviconUrl)).ok());
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");
    const cdp = await context.newCDPSession(page);
    const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
    assert.deepEqual(installabilityErrors.filter(error => error.errorId !== "in-incognito"), []);
    await context.setOffline(true);
    assert.ok((await page.reload()).fromServiceWorker());
    await page.getByRole("heading", { name: "Library" }).waitFor();
    for (const id of ["reading-a", "reading-f", "reading-j", "fills-practice", "always-on-the-run"]) {
      assert.ok((await page.goto(`${siteUrl}practice/${id}/`)).fromServiceWorker());
      await page.locator(".vf-notehead").first().waitFor({ state: "attached" });
    }
  } finally {
    await context.close();
  }
});

test("browser language, live override and localized metadata on existing URLs", async () => {
  const page = await browser.newPage({ locale: "en-GB", viewport: { width: 320, height: 720 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error));
  try {
    await page.goto(siteUrl);
    await page.getByRole("heading", { name: "Library" }).waitFor();
    await page.waitForFunction(() => document.title === "Bata · Library");
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    assert.equal(await page.locator("head title").count(), 1);
    assert.equal(await page.locator('meta[name="description"]').getAttribute("content"), "Drum practice and rhythm library.");
    const libraryHeader = await page.getByRole("banner").boundingBox();
    const languageControl = await page.locator(".language-control").boundingBox();
    const midiButton = await page.locator(".pad-button").boundingBox();
    assert.equal(languageControl.height, midiButton.height);
    const filters = await page.locator(".filters").boundingBox();
    const freePractice = await page.getByRole("link", { name: "Free practice" }).boundingBox();
    assert.ok(freePractice.y >= filters.y + filters.height);
    await page.getByRole("searchbox").fill("reading f 16 bars");
    await page.getByText("1 result", { exact: true }).waitFor();
    await page.getByRole("link", { name: /Reading I — F/ }).click();
    await page.waitForURL("**/practice/reading-f/");
    await page.waitForFunction(() => document.title === "Reading I — F · Bata");
    assert.equal((await page.locator(".practice-header").boundingBox()).height, libraryHeader.height);
    assert.equal(await page.locator(".language-select").count(), 0);
    await page.getByRole("link", { name: "Back to library" }).click();
    await page.getByRole("combobox", { name: "Language" }).selectOption("es");
    await page.getByRole("heading", { name: "Biblioteca" }).waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "es-AR");
    await page.goto(`${siteUrl}practice/free/`);
    await page.getByRole("heading", { name: "Modo libre" }).waitFor();
    await page.waitForFunction(() => document.title === "Modo libre · Bata");
    assert.equal(await page.locator(".language-select").count(), 0);
    await page.getByRole("link", { name: "Volver a la biblioteca" }).click();
    await page.getByRole("combobox", { name: "Idioma" }).selectOption("browser");
    await page.getByRole("link", { name: "Free practice" }).click();
    await page.getByRole("heading", { name: "Free practice" }).waitFor();
    await page.waitForFunction(() => document.title === "Free practice · Bata");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    await page.reload();
    await page.getByRole("heading", { name: "Free practice" }).waitFor();
    await page.setViewportSize({ width: 1440, height: 900 });
    const practiceWidth = (await page.locator(".practice-title").boundingBox()).width;
    await page.getByRole("link", { name: "Back to library" }).click();
    assert.equal((await page.locator("main.library").boundingBox()).width, practiceWidth);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("the library theme follows the system or a saved choice throughout practice", async () => {
  const page = await browser.newPage({ locale: "en-GB", colorScheme: "dark", viewport: { width: 320, height: 720 } });
  const theme = page.getByRole("combobox", { name: "Theme" });
  const paper = () => page.locator("body").evaluate(body => getComputedStyle(body).backgroundColor);
  const light = "rgb(250, 248, 245)";
  const dark = "rgb(25, 25, 25)";
  const darkNotation = "rgb(232, 230, 226)";
  try {
    await page.goto(siteUrl);
    assert.equal(await theme.inputValue(), "system");
    assert.equal(await paper(), dark);
    const language = await page.getByRole("combobox", { name: "Language" }).boundingBox();
    const control = await theme.boundingBox();
    const midi = await page.locator(".pad-button").boundingBox();
    assert.ok(language.x + language.width <= control.x && control.x + control.width <= midi.x);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);

    await page.emulateMedia({ colorScheme: "light" });
    assert.equal(await paper(), light);
    await theme.selectOption("dark");
    assert.equal(await paper(), dark);
    await page.getByRole("link", { name: /Reading I — F/ }).click();
    await page.waitForURL("**/practice/reading-f/");
    await page.reload();
    const note = page.locator(".vf-notehead text").first();
    assert.equal(await note.evaluate(node => getComputedStyle(node).fill), darkNotation);
    const stem = page.locator(".vf-stem path").first();
    assert.equal(await stem.evaluate(node => getComputedStyle(node).stroke), darkNotation);
    const staffLine = page.locator(".vf-stave > path").first();
    assert.equal(await staffLine.evaluate(node => getComputedStyle(node).stroke), "rgb(119, 119, 119)");
    assert.equal(await paper(), dark);
    assert.equal(await theme.count(), 0);

    await page.getByRole("link", { name: "Back to library" }).click();
    assert.equal(await theme.inputValue(), "dark");
    await theme.selectOption("light");
    await page.emulateMedia({ colorScheme: "dark" });
    assert.equal(await paper(), light);
    await theme.selectOption("system");
    assert.equal(await paper(), dark);
    await page.reload();
    assert.equal(await theme.inputValue(), "system");
    assert.equal(await paper(), dark);
  } finally {
    await page.close();
  }
});

test("language and theme overrides work when browser storage is unavailable", async () => {
  const page = await browser.newPage({ locale: "fr-FR" });
  try {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Blocked", "SecurityError"); } });
    });
    await page.goto(siteUrl);
    await page.getByRole("heading", { name: "Biblioteca" }).waitFor();
    await page.getByRole("combobox", { name: "Tema" }).selectOption({ label: "Oscuro" });
    await page.getByRole("combobox", { name: "Idioma" }).selectOption("en");
    await page.getByRole("link", { name: /Reading I — A/ }).click();
    await page.getByRole("heading", { name: "Reading I — A" }).waitFor();
    assert.equal(await page.locator("html").evaluate(node => getComputedStyle(node).colorScheme), "dark");
  } finally {
    await page.close();
  }
});

test("search, filter, mobile navigation and direct desktop links in the export", async () => {
  const phone = await browser.newPage({ locale: "es-AR", viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  const errors = [];
  phone.on("pageerror", error => errors.push(error));
  try {
    await phone.goto(siteUrl);
    assert.equal(await phone.getByRole("heading", { name: "Biblioteca" }).count(), 1);
    await phone.getByRole("button", { name: "Canciones 3" }).click();
    await phone.getByText("3 resultados", { exact: true }).waitFor();
    await phone.getByRole("searchbox").fill("Red Hot");
    await phone.getByText("2 resultados", { exact: true }).waitFor();
    await phone.getByRole("searchbox").clear();
    const filters = phone.locator(".filters");
    const basics = phone.getByRole("button", { name: "Básicos 5" });
    assert.equal((await basics.boundingBox()).y, (await filters.locator("button").first().boundingBox()).y);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390);
    await basics.tap();
    await phone.getByText("5 resultados", { exact: true }).waitFor();
    assert.ok(await filters.evaluate(row => {
      const selected = row.querySelector('[aria-pressed="true"]').getBoundingClientRect();
      return row.scrollLeft > 0 && selected.right <= row.getBoundingClientRect().right;
    }));
    await phone.getByRole("searchbox").fill("lectúra j");
    await phone.getByText("1 resultado", { exact: true }).waitFor();
    assert.equal(await phone.locator(".catalog:not(.free-catalog) li").count(), 1);
    assert.ok(await phone.getByRole("link", { name: "Modo libre" }).isVisible());
    await phone.getByRole("searchbox").fill("sin coincidencias");
    await phone.getByText("No se encontraron ejercicios.").waitFor();
    await phone.getByRole("searchbox").fill("lectura f");
    await phone.getByRole("link", { name: /Lectura I — F/ }).click();
    await phone.waitForURL("**/practice/reading-f/");
    await phone.locator(".vf-clef").waitFor({ state: "attached" });
    assert.equal(await phone.locator(".vf-clef").count(), 1);
    assert.equal(await phone.locator(".sheet-row").count(), 16);
    assert.equal(await phone.locator("[data-measure]").count(), 16);
    const first = await phone.locator("[data-measure='1']").boundingBox();
    const second = await phone.locator("[data-measure='2']").boundingBox();
    assert.equal(first.x, second.x);
    assert.ok(first.y + first.height <= second.y);
    assert.equal(await phone.getByRole("button", { name: "Editar" }).count(), 0);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390);
    await phone.getByRole("link", { name: "Volver a la biblioteca" }).click();
    await phone.getByRole("heading", { name: "Biblioteca" }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await phone.close();
  }

  const desktop = await browser.newPage({ locale: "es-AR", viewport: { width: 1280, height: 820 } });
  try {
    for (const letter of ["a", "f", "j"]) {
      const response = await desktop.goto(`${siteUrl}practice/reading-${letter}/`);
      assert.equal(response.status(), 200);
      assert.equal(await desktop.locator("h1").textContent(), `Lectura I — ${letter.toUpperCase()}`);
    }
    await desktop.locator(".vf-clef").waitFor({ state: "attached" });
    assert.equal(await desktop.locator(".vf-clef").count(), 1);
    assert.equal(await desktop.locator(".sheet-row").count(), 6);
    const firstStaff = desktop.locator(".sheet-row").first().locator("svg");
    assert.equal(await firstStaff.count(), 1);
    assert.equal(await firstStaff.locator(".vf-clef").count(), 1);
    assert.equal(await firstStaff.locator(".vf-stavebarline rect").count(), 4);
    const staveLines = await firstStaff.locator(".vf-stave").evaluateAll(staves =>
      staves.map(stave => [...stave.querySelectorAll("path")].map(path => {
        const start = path.getPointAtLength(0);
        const end = path.getPointAtLength(path.getTotalLength());
        return { left: start.x, right: end.x, y: start.y };
      })));
    assert.deepEqual(staveLines.map(lines => lines.length), [5, 5, 5]);
    for (const [index, lines] of staveLines.slice(1).entries()) {
      for (const [line, { left, y }] of lines.entries()) {
        assert.ok(Math.abs(left - staveLines[index][line].right) < .01);
        assert.equal(y, staveLines[index][line].y);
      }
    }
    const bars = await Promise.all(["1", "2", "3"].map(number =>
      desktop.locator(`[data-measure="${number}"]`).boundingBox()));
    assert.ok(bars.every(bar => bar.y === bars[0].y));
    assert.ok(bars[0].x < bars[1].x && bars[1].x < bars[2].x);
    await desktop.setViewportSize({ width: 390, height: 820 });
    await desktop.locator(".sheet-row").nth(15).waitFor();
    assert.equal(await desktop.locator(".vf-clef").count(), 1);
    assert.equal(await desktop.locator(".sheet-row").first().locator(".vf-stave").count(), 1);
  } finally {
    await desktop.close();
  }
});

test("the fill lesson is searchable and engraves the full arrangement on mobile", async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  try {
    await page.goto(siteUrl);
    await page.getByRole("searchbox").fill("practica de fills");
    await page.getByRole("link", { name: /Práctica de fills.*42 compases/ }).tap();
    await page.waitForURL("**/practice/fills-practice/");
    const score = page.getByRole("group", { name: "Partitura de batería" });
    await score.getByRole("img", { name: /Compás 1\. Intro 1 · 2 compases/ }).waitFor();
    assert.equal(await score.locator("[data-measure]").count(), 42);
    assert.equal(await page.getByRole("spinbutton", { name: "BPM" }).inputValue(), "85");
    await score.getByRole("img", { name: "Compás 2. Hi-hat: 6 golpes, Redoblante: 4 golpes y Bombo: 3 golpes", exact: true }).waitFor();
    await score.getByRole("img", { name: "Compás 10. Hi-hat: 4 golpes, Redoblante: 7 golpes y Bombo: 1 golpe", exact: true }).waitFor();
    assert.equal(await score.getByRole("img", { name: /\. Fill [A-D]\b/ }).count(), 0);
    await score.getByRole("img", { name: /Compás 11\. Estribillo 1 · 2 compases/ }).waitFor();
    assert.ok(await score.getByText("Estribillo 1", { exact: true }).isVisible());
    await score.getByRole("img", { name: /Compás 35\. Outro · 8 compases/ }).waitFor();
    const fillStaff = score.locator(".sheet-row").nth(9);
    await fillStaff.locator(".vf-notehead").first().waitFor({ state: "attached" });
    assert.equal(await fillStaff.locator(".vf-tuplet").count(), 0);
    assert.equal(await score.getByRole("alert").count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  } finally {
    await page.close();
  }
});

test("audio, pause, tempo continuity and bar 16 to bar 1 loop in the export", { timeout: 35000 }, async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 390, height: 800 } });
  try {
    await page.addInitScript(() => {
      // Playback must also work in browsers without Web MIDI.
      Object.defineProperty(navigator, "requestMIDIAccess", { value: undefined });
      const { start, stop } = AudioBufferSourceNode.prototype;
      window.sampleStarts = [];
      window.sampleStops = [];
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer) window.sampleStarts.push(args[0]);
        return start.apply(this, args);
      };
      AudioBufferSourceNode.prototype.stop = function (...args) {
        window.sampleStops.push(performance.now());
        return stop.apply(this, args);
      };
    });
    await page.goto(`${siteUrl}practice/reading-a/`);
    await page.getByRole("button", { name: "MIDI", exact: true }).click();
    await page.getByText("Web MIDI no está disponible.").waitFor();
    await page.getByRole("button", { name: "Cerrar ajustes MIDI" }).click();

    const bpm = page.getByRole("spinbutton", { name: "BPM" });
    assert.equal(await bpm.inputValue(), "80");
    const loop = page.getByRole("button", { name: "Loop" });
    assert.equal(await loop.getAttribute("aria-pressed"), "false");
    await loop.click();
    assert.equal(await loop.getAttribute("aria-pressed"), "true");
    await page.getByRole("button", { name: "Reproducir" }).click();
    await page.waitForFunction(() => window.sampleStarts.length >= 2);
    const progress = () => page.locator(".progress > div").evaluate(node =>
      Number(node.style.getPropertyValue("--progress")));
    await page.waitForFunction(() =>
      Number(document.querySelector(".progress > div").style.getPropertyValue("--progress")) > .004);
    await page.getByRole("button", { name: "Pausar" }).click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const pausedAt = await progress();
    const samplesAtPause = await page.evaluate(() => window.sampleStarts.length);
    await new Promise(resolve => setTimeout(resolve, 480));
    assert.equal(await progress(), pausedAt);
    assert.equal(await page.evaluate(() => window.sampleStarts.length), samplesAtPause);
    assert.ok(await page.evaluate(() => window.sampleStops.length > 0));

    await page.getByRole("button", { name: "Reproducir" }).click();
    const before = await progress();
    await bpm.fill("240");
    await bpm.press("Enter");
    assert.equal(await bpm.inputValue(), "240");
    const after = await progress();
    assert.ok(after >= before && after - before < .05);
    await page.waitForSelector("[data-measure='7'][data-active]");
    for (const [width, rows] of [[1280, 6], [390, 16]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForFunction(expected => {
        const active = document.querySelector("[data-measure][data-active]")?.getBoundingClientRect();
        const viewport = document.querySelector(".score-viewport").getBoundingClientRect();
        return document.querySelectorAll(".sheet-row").length === expected &&
          active && active.top >= viewport.top && active.bottom <= viewport.bottom;
      }, rows);
    }
    await page.waitForSelector("[data-measure='16'][data-active]");
    const finalBar = await page.locator("[data-measure='16']").boundingBox();
    const viewport = await page.locator(".score-viewport").boundingBox();
    assert.ok(finalBar.y >= viewport.y && finalBar.y + finalBar.height <= viewport.y + viewport.height);
    await page.waitForSelector("[data-measure='1'][data-active]");
    assert.ok((await progress()) < .07);
    assert.ok(await page.evaluate(() => window.sampleStarts.length > 100));
  } finally {
    await page.close();
  }
});

test("score follow leaves room for upcoming bars and resumes after browsing ahead", { timeout: 25000 }, async () => {
  const page = await browser.newPage({ locale: "en", viewport: { width: 390, height: 800 } });
  try {
    await page.goto(`${siteUrl}practice/reading-a/`);
    const bpm = page.getByRole("spinbutton", { name: "BPM" });
    await bpm.fill("240");
    await bpm.press("Enter");
    const play = page.getByRole("button", { name: "Play", exact: true });
    const viewport = page.locator(".score-viewport");
    const active = bar => viewport.locator(`[data-measure="${bar}"][data-active]`);
    await play.click();
    await active(2).waitFor();
    const scrollFrames = await viewport.evaluate(element => new Promise(resolve => {
      const positions = [];
      const sample = () => {
        if (element.querySelector('[data-measure="3"][data-active]')) positions.push(element.scrollTop);
        if (positions.length < 20) requestAnimationFrame(sample);
        else resolve(positions);
      };
      requestAnimationFrame(sample);
    }));
    assert.ok(new Set(scrollFrames).size > 2, "Follow should scroll over several frames");
    await page.waitForFunction(() => {
      const view = document.querySelector(".score-viewport").getBoundingClientRect();
      const previous = document.querySelector('[data-measure="2"]').getBoundingClientRect();
      const current = document.querySelector('[data-measure="3"]').getBoundingClientRect();
      const upcoming = document.querySelector('[data-measure="5"]').getBoundingClientRect();
      return previous.bottom > view.top && current.top >= view.top &&
        current.top < view.top + view.height / 3 && upcoming.bottom <= view.bottom;
    });

    const scrollTop = () => viewport.evaluate(element => element.scrollTop);
    const beforeBrowsing = await scrollTop();
    await viewport.hover();
    await page.mouse.wheel(0, 860);
    await page.waitForFunction(before => document.querySelector(".score-viewport").scrollTop > before + 800, beforeBrowsing);
    const browsed = await scrollTop();
    await active(5).waitFor();
    assert.equal(await scrollTop(), browsed);

    await viewport.evaluate(element => {
      const current = element.querySelector("[data-active]").getBoundingClientRect();
      const view = element.getBoundingClientRect();
      element.scrollTop += current.top - view.top - element.clientHeight / 2;
    });
    await page.waitForFunction(() => {
      const view = document.querySelector(".score-viewport").getBoundingClientRect();
      const current = document.querySelector('[data-measure="5"][data-active]')?.getBoundingClientRect();
      return current && current.top >= view.top && current.top < view.top + view.height / 3;
    });
    await play.waitFor();
  } finally {
    await page.close();
  }
});

async function installMidiFixture(page, { startConnected = true, mappings } = {}) {
  await page.addInitScript(({ startConnected, mappings }) => {
    const access = Object.assign(new EventTarget(), { inputs: new Map() });
    window.midiCalls = { requests: 0, opens: 0, closes: 0 };
    window.setMidiDevice = (id, pluggedIn) => {
      if (pluggedIn) {
        access.inputs.set(id, {
          id, name: id === "kit" ? "Drum Kit" : "Other MIDI",
          state: "connected",
          async open() { window.midiCalls.opens++; },
          async close() { window.midiCalls.closes++; },
        });
      } else {
        const input = access.inputs.get(id);
        if (input) input.state = "disconnected";
        access.inputs.delete(id);
      }
      access.dispatchEvent(new Event("statechange"));
    };
    if (startConnected) window.setMidiDevice("kit", true);
    window.midiData = (bytes, onset = performance.now(), id = "kit") => {
      const event = new MIDIMessageEvent("midimessage", { data: new Uint8Array(bytes) });
      Object.defineProperty(event, "timeStamp", { value: onset });
      access.inputs.get(id)?.onmidimessage?.(event);
    };
    if (mappings) {
      const assignments = Object.fromEntries(Object.entries(mappings).map(([note, instrument]) => [
        JSON.stringify(["midi", JSON.stringify(["kit", 9, Number(note)])]), instrument,
      ]));
      localStorage.setItem("bata2.pad.assignments", JSON.stringify(assignments));
    }
    Object.defineProperty(navigator, "requestMIDIAccess", { value: async ({ sysex }) => {
      if (sysex !== false) throw new Error("The app should request basic MIDI access");
      window.midiCalls.requests++;
      return access;
    } });
  }, { startConnected, mappings });
}

test("guided practice counts in, keeps clicking, and can restart from the top after a pause", { timeout: 12000 }, async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true });
  try {
    await installMidiFixture(page, { mappings: { 36: "kick" } });
    await page.addInitScript(() => {
      window.clicks = [];
      window.drums = [];
      const oscillatorStart = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (time) {
        window.clicks.push({ time, pitch: this.frequency.value });
        return oscillatorStart.call(this, time);
      };
      const sampleStart = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (time) {
        if (this.buffer) window.drums.push(time);
        return sampleStart.call(this, time);
      };
    });
    await page.goto(`${siteUrl}practice/fills-practice/`);
    await page.getByRole("button", { name: "MIDI", exact: true }).tap();
    await page.getByText("MIDI conectado").waitFor();
    await page.getByRole("button", { name: "Cerrar ajustes MIDI" }).tap();
    const play = page.getByRole("button", { name: "Reproducir", exact: true });
    const pause = page.getByRole("button", { name: "Pausar", exact: true });
    const restart = page.getByRole("button", { name: "Reiniciar", exact: true });
    const countIn = page.getByText(/Cuenta previa \d/);
    const loop = page.getByRole("button", { name: "Loop" });
    const active = bar => page.locator(`[data-measure="${bar}"][data-active]`);
    assert.equal(await restart.count(), 0);
    assert.equal(await page.locator(".playback-options span:visible").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Metrónomo" }).getAttribute("aria-pressed"), "true");
    assert.equal(await page.getByRole("button", { name: "Cuenta previa" }).getAttribute("aria-pressed"), "true");
    const bpm = page.getByRole("spinbutton", { name: "BPM" });
    await bpm.fill("240");
    await bpm.press("Enter");
    assert.equal(await loop.getAttribute("aria-pressed"), "false");
    await play.tap();
    await countIn.waitFor();
    await page.waitForFunction(() => window.clicks.length >= 6 && window.drums.length > 0);
    const initial = await page.evaluate(() => ({ clicks: window.clicks.slice(0, 6), firstDrum: window.drums[0] }));
    assert.deepEqual(initial.clicks.map(({ pitch }) => pitch), [1400, 950, 950, 950, 1400, 950]);
    assert.ok(initial.clicks.every(({ time }, index) => Math.abs(time - initial.clicks[0].time - index * .25) < .001));
    assert.equal(initial.firstDrum, initial.clicks[4].time);

    await active(3).waitFor();
    await page.locator('.vf-notehead[data-grade="missed"]').first().waitFor({ state: "attached" });
    await pause.tap();
    await restart.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    assert.equal((await restart.boundingBox()).y, (await loop.boundingBox()).y);
    const beforeResume = await page.evaluate(() => ({ clicks: window.clicks.length, drums: window.drums.length }));
    await play.tap();
    await countIn.waitFor();
    await active(3).waitFor();
    await page.waitForFunction(previous => window.clicks.length >= previous.clicks + 5 && window.drums.length > previous.drums,
      beforeResume);
    const resumed = await page.evaluate(({ clicks }) => window.clicks.slice(clicks, clicks + 5), beforeResume);
    assert.deepEqual(resumed.slice(0, 4).map(({ pitch }) => pitch), [1400, 950, 950, 950]);
    assert.ok(resumed.every(({ time }, index) => Math.abs(time - resumed[0].time - index * .25) < .001));

    await countIn.waitFor({ state: "hidden" });
    await pause.tap();
    await restart.tap();
    await countIn.waitFor();
    await active(1).waitFor();
    assert.equal(await page.locator('.vf-notehead[data-grade="missed"]').count(), 0);
    assert.equal(await bpm.inputValue(), "240");
    assert.equal(await loop.getAttribute("aria-pressed"), "false");
    assert.equal(await restart.count(), 0);
    assert.equal(await page.locator(".score-viewport").evaluate(element => element.scrollTop), 0);
  } finally {
    await page.close();
  }
});

test("dragging across bars limits playback, looping and the scored take", { timeout: 15000 }, async () => {
  const page = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 820 } });
  try {
    await installMidiFixture(page, { mappings: { 38: "snare" } });
    await page.addInitScript(() => {
      window.clicks = [];
      const oscillatorStart = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function (time) {
        window.clicks.push(this.frequency.value);
        return oscillatorStart.call(this, time);
      };
      const sampleStart = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (time) {
        window.firstSound ??= { time, context: this.context };
        return sampleStart.call(this, time);
      };
    });
    await page.goto(`${siteUrl}practice/reading-a/`);
    const score = page.locator(".score-viewport");
    const active = bar => score.locator(`[data-measure="${bar}"][data-active]`);
    const jump = bar => score.getByRole("button", { name: `Go to bar ${bar}`, exact: true });
    await jump(6).click();
    await active(6).waitFor();
    const from = await jump(5).boundingBox();
    const to = await jump(4).boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.getByText("Focus: bars 4–5", { exact: true }).waitFor();
    await active(4).waitFor();
    assert.deepEqual(await score.locator("[data-focused-bar]").evaluateAll(bars => bars.map(bar => bar.dataset.measure)), ["4", "5"]);

    const bpm = page.getByRole("spinbutton", { name: "BPM" });
    await bpm.fill("240");
    await bpm.press("Enter");
    const loop = page.getByRole("button", { name: "Loop" });
    const play = page.getByRole("button", { name: "Play", exact: true });
    await loop.click();
    await play.click();
    await page.waitForFunction(() => window.firstSound?.context.getOutputTimestamp().performanceTime > 0);
    await page.evaluate(() => {
      const { context, time } = window.firstSound;
      const stamp = context.getOutputTimestamp();
      const expected = stamp.performanceTime + (time + .25 - stamp.contextTime) * 1000;
      setTimeout(() => window.midiData([0x99, 38, 95], expected), expected + 15 - performance.now());
    });
    await active(4).waitFor();
    await active(5).waitFor();
    await page.getByText("Pass 2", { exact: true }).waitFor();
    await active(4).waitFor();
    await loop.click();
    const report = page.locator(".take-report");
    await report.waitFor();
    assert.deepEqual(await page.evaluate(() => window.clicks), Array.from({ length: 5 }, () => [1400, 950, 950, 950]).flat());
    await report.getByRole("combobox").selectOption({ label: "1" });
    for (const pane of ["Exercise", "Your performance"]) {
      const bars = report.getByRole("region", { name: pane }).locator("[data-measure]");
      await bars.last().waitFor();
      assert.deepEqual(await bars.evaluateAll(items => items.map(bar => bar.dataset.measure)), ["4", "5"]);
    }
    assert.equal(await report.locator('.totals > [data-grade="onTime"] dd').textContent(), "1");
    const counts = await report.locator(".totals dd").evaluateAll(items => items.map(item => Number(item.textContent)));
    const total = counts.reduce((sum, count) => sum + count, 0);
    const distribution = report.locator(".grade-distribution");
    const width = (await distribution.boundingBox()).width;
    const segments = await distribution.locator("span").evaluateAll(items => items.map(item => item.getBoundingClientRect().width));
    assert.equal(segments.length, counts.length);
    counts.forEach((count, index) => assert.ok(Math.abs(segments[index] - width * count / total) < 1));

    await page.getByRole("button", { name: "Return to practice" }).click();
    await jump(5).click();
    await active(5).waitFor();
    await play.click();
    await jump(2).click();
    await active(2).waitFor();
    assert.equal(await score.locator("[data-focused-bar]").count(), 0);
    assert.ok(await page.getByRole("button", { name: "Pause", exact: true }).isVisible());
    await jump(4).press("Shift+Enter");
    await page.getByText("Focus: bars 2–4", { exact: true }).waitFor();
  } finally {
    await page.close();
  }
});

test("touching a bar seeks, holding and dragging focuses, and a quick swipe scrolls", { timeout: 10000 }, async () => {
  const page = await browser.newPage({ locale: "en", viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(3500);
  try {
    await page.goto(`${siteUrl}practice/reading-a/`);
    const score = page.locator(".score-viewport");
    const bar3 = score.getByRole("button", { name: "Go to bar 3", exact: true });
    await bar3.tap();
    await score.locator('[data-measure="3"][data-active]').waitFor();
    assert.equal(await page.locator(".practice-focus").count(), 0);
    const from = await bar3.boundingBox();
    const x = Math.round(from.x + from.width / 2);
    const y = Math.round(from.y + from.height / 2);
    const client = await page.context().newCDPSession(page);
    const touch = (type, at) => client.send("Input.dispatchTouchEvent", {
      type, touchPoints: at === undefined ? [] : [{ x, y: at }],
    });
    await touch("touchStart", y);
    await score.locator('[data-measure="3"][data-focused-bar]').waitFor();
    await touch("touchMove", y - 75);
    await touch("touchMove", y - 150);
    await score.locator('[data-measure="2"][data-focused-bar]').waitFor();
    await touch("touchEnd");
    await page.getByText("Focus: bars 2–3", { exact: true }).waitFor();
    await score.locator('[data-measure="2"][data-active]').waitFor();

    await score.evaluate(element => {
      element.addEventListener("scrollend", () => { element.dataset.swipeEnded = "true"; }, { once: true });
    });
    await touch("touchStart", y);
    for (const distance of [40, 90, 150, 220]) await touch("touchMove", y - distance);
    await touch("touchEnd");
    await page.waitForFunction(() => {
      const viewport = document.querySelector(".score-viewport");
      return viewport.scrollTop > 40 && viewport.dataset.swipeEnded === "true";
    });
    assert.ok(await page.getByText("Focus: bars 2–3", { exact: true }).isVisible());
    await page.getByRole("button", { name: "Clear focus" }).tap();
    await page.locator(".practice-focus").waitFor({ state: "hidden" });
    await score.locator('[data-measure="1"][data-active]').waitFor();
    assert.equal(await score.locator("[data-focused-bar]").count(), 0);
  } finally {
    await page.close();
  }
});

test("top-right MIDI settings and the same MIDI connection work across library, lesson and free mode", { timeout: 20000 }, async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  try {
    await installMidiFixture(page, { startConnected: false });
    await page.addInitScript(() => {
      const { start } = OscillatorNode.prototype;
      OscillatorNode.prototype.start = function (time) {
        window.calibrationStart ??= { time, context: this.context };
        return start.call(this, time);
      };
    });
    await page.goto(siteUrl);
    const pad = page.getByRole("button", { name: "MIDI", exact: true });
    const close = page.getByRole("button", { name: "Cerrar ajustes MIDI" });
    assert.equal(await page.locator("header").getByRole("button", { name: "MIDI", exact: true }).count(), 1);
    await pad.click();
    const triggerBounds = await pad.boundingBox();
    const panelBounds = await page.getByRole("region", { name: "MIDI", exact: true }).boundingBox();
    assert.ok(panelBounds.y > triggerBounds.y + triggerBounds.height);
    assert.ok(panelBounds.x >= 0 && panelBounds.x + panelBounds.width <= 390);
    await page.getByText("Esperando una entrada MIDI…", { exact: true }).waitFor();
    await page.evaluate(() => window.setMidiDevice("kit", true));
    await page.getByText("MIDI conectado").waitFor();
    const instrument = page.getByRole("combobox", { name: "Instrumento para asignar" });
    assert.equal(await instrument.inputValue(), "snare");
    await page.getByRole("button", { name: "Asignar pad" }).click();
    await page.evaluate(() => {
      window.midiData([0x89, 38, 100]); // Note Off
      window.midiData([0x99, 38, 0]); // Note On with zero velocity is also Note Off.
      window.midiData([0xb9, 4, 63]); // Hi-hat pedal position
      window.midiData([0xf8]); // Clock
    });
    assert.equal(await page.locator(".assignments li").count(), 0);
    await page.getByRole("button", { name: "Cancelar asignación" }).waitFor();
    await page.evaluate(() => window.midiData([0x99, 38, 96]));
    await page.locator(".assignments li").filter({ hasText: "Redoblante" }).waitFor();
    await page.getByText(/Canal 10 · Nota 38 · Vel 96/).waitFor();
    await instrument.selectOption("kick");
    await page.getByRole("button", { name: "Asignar pad" }).click();
    await page.evaluate(() => window.midiData([0x99, 38, 100]));
    await page.locator(".assignments li").filter({ hasText: "Bombo" }).waitFor();
    await page.getByRole("button", { name: "Probar con clics" }).click();
    await page.waitForFunction(() => window.calibrationStart?.context.getOutputTimestamp().performanceTime > 0);
    await page.evaluate(() => {
      const { time, context } = window.calibrationStart;
      const stamp = context.getOutputTimestamp();
      for (let beat = 1; beat <= 7; beat++) {
        const hitTime = time + beat * .75 + .024;
        const delivery = stamp.performanceTime + (hitTime - stamp.contextTime) * 1000 + 50;
        setTimeout(() => {
          const current = context.getOutputTimestamp();
          const onset = current.performanceTime + (hitTime - current.contextTime) * 1000;
          window.midiData([0x99, 38, 100], onset);
        }, delivery - performance.now());
      }
    });
    const apply = page.getByRole("button", { name: "Aplicar" });
    await apply.click();
    const correction = page.getByRole("spinbutton", { name: /Corrección/ });
    const savedCorrection = await correction.inputValue();
    assert.ok(Math.abs(Number(savedCorrection) - 24) <= 15, `Estimated correction was ${savedCorrection} ms`);
    await close.click();
    await page.getByRole("link", { name: /Lectura I — F/ }).click();
    await page.waitForURL("**/practice/reading-f/");
    assert.equal(await page.locator("header").getByRole("button", { name: "MIDI", exact: true }).count(), 1);
    await pad.click();
    await page.getByText("MIDI conectado").waitFor();
    assert.equal(await correction.inputValue(), savedCorrection);
    await close.click();
    await page.getByRole("link", { name: "Volver a la biblioteca" }).click();
    await page.getByRole("link", { name: "Modo libre" }).click();
    await page.waitForURL("**/practice/free/");
    await page.getByText("Listo para grabar").waitFor();
    assert.deepEqual(await page.evaluate(() => window.midiCalls), { requests: 1, opens: 1, closes: 0 });

    await pad.click();
    assert.equal(await correction.inputValue(), savedCorrection);
    assert.match(await page.locator(".assignments li").textContent(), /Bombo.*Drum Kit.*Canal 10 · Nota 38/);
    await page.evaluate(() => window.setMidiDevice("kit", false));
    await page.getByText(/Se perdió la conexión MIDI/).waitFor();
    await page.evaluate(() => {
      window.setMidiDevice("kit", true);
      window.setMidiDevice("other", true);
    });
    await page.getByText("Listo para grabar").waitFor();
    await page.evaluate(() => window.setMidiDevice("kit", false));
    await page.getByText("Other MIDI", { exact: true }).waitFor();
    await page.getByText("MIDI conectado").waitFor();
    assert.ok(await page.getByRole("button", { name: "Grabar", exact: true }).isDisabled());
    await page.evaluate(() => window.setMidiDevice("kit", true));
    await page.getByText("Listo para grabar").waitFor();
    await close.click();
    await page.getByRole("button", { name: "Grabar", exact: true }).tap();
    await page.waitForFunction(() =>
      Number(document.querySelector(".progress > div").style.getPropertyValue("--progress")) > .03);
    await page.evaluate(() => window.midiData([0x99, 38, 100]));
    await page.getByRole("img", { name: /Compás 1.*Bombo: 1 golpe/ }).waitFor();
    assert.equal(await page.locator(".language-select").count(), 0);
    assert.equal(await page.locator("html").getAttribute("lang"), "es-AR");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.getByRole("button", { name: "Detener grabación" }).tap();
    await page.getByText("Grabación detenida").waitFor();
    await pad.click();
    await page.getByRole("button", { name: "Desconectar" }).click();
    await page.getByText("Sin conexión").waitFor();
    assert.equal(await page.evaluate(() => window.midiCalls.requests), 1);
    await page.reload();
    await page.waitForFunction(() => window.midiCalls.requests === 1);
    await pad.click();
    await page.getByText("Esperando una entrada MIDI…", { exact: true }).waitFor();
    await page.evaluate(() => window.setMidiDevice("kit", true));
    await page.getByText("MIDI conectado").waitFor();
    assert.deepEqual(await page.evaluate(() => window.midiCalls), { requests: 1, opens: 1, closes: 0 });
    assert.equal(await correction.inputValue(), savedCorrection);
  } finally {
    await page.close();
  }
});

async function startReadingTake(page, mappings, hits) {
  await installMidiFixture(page, { mappings });
  await page.addInitScript(() => {
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (time, ...args) {
      window.firstSound ??= { time, context: this.context };
      return start.call(this, time, ...args);
    };
  });
  await page.goto(`${siteUrl}practice/reading-a/`);
  await page.getByRole("button", { name: "MIDI", exact: true }).click();
  await page.getByText("MIDI conectado").waitFor();
  await page.getByRole("button", { name: "Cerrar ajustes MIDI" }).click();
  await page.getByRole("button", { name: "Reproducir" }).click();
  const finish = page.locator(".feedback-strip").getByRole("button", { name: "Finalizar toma" });
  await finish.waitFor();
  await page.waitForFunction(() => window.firstSound?.context.getOutputTimestamp().performanceTime > 0);
  await page.evaluate(hits => {
    const { context, time } = window.firstSound;
    for (const [note, seconds] of hits) {
      const stamp = context.getOutputTimestamp();
      const expected = stamp.performanceTime + (time + seconds - stamp.contextTime) * 1000;
      setTimeout(() => window.midiData([0x99, note, 95], expected),
        expected + 15 - performance.now());
    }
  }, hits);
  return finish;
}

test("MIDI hits color the live score and appear in the finished take", { timeout: 12000 }, async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 390, height: 800 } });
  try {
    const finish = await startReadingTake(page, { 36: "kick", 38: "snare" },
      [[38, .75], [36, 1.05], [36, 1.435], [38, 2.32]]);
    for (const grade of ["missed", "onTime", "early", "late"]) {
      await page.locator(`.vf-notehead[data-grade="${grade}"]`).waitFor({ state: "attached" });
    }
    await page.locator(".extra-mark[data-grade='extra']").waitFor();
    assert.equal(await page.locator('.vf-notehead[data-grade="early"] text').first().evaluate(node =>
      getComputedStyle(node).fill), "rgb(38, 86, 135)");

    await finish.click();
    await page.getByRole("heading", { name: "Resultados de la toma" }).waitFor();
    const report = page.locator(".take-report");
    for (const grade of ["onTime", "early", "late", "missed", "extra"]) {
      assert.equal(await report.locator(`.totals > [data-grade="${grade}"] dd`).textContent(), "1");
    }
    assert.equal(await report.locator(".on-time-rate strong").textContent(), "20%");
    const summary = report.locator(".take-summary");
    assert.ok((await summary.boundingBox()).height <= 48);
    assert.ok(await summary.evaluate(node => node.scrollWidth <= node.clientWidth));
    const exercise = report.getByRole("region", { name: "Ejercicio" });
    const performance = report.getByRole("region", { name: "Tu interpretación" });
    const missed = exercise.locator('.vf-notehead[data-grade="missed"] text');
    assert.equal(await missed.evaluate(node => getComputedStyle(node).fill), "rgb(164, 32, 32)");
    assert.equal(await exercise.locator(".vf-notehead[data-grade]").count(), 1);
    await performance.locator('.vf-notehead[data-grade="extra"]').waitFor({ state: "attached" });
    const grades = await performance.locator(".vf-notehead[data-grade]").evaluateAll(heads => heads.map(head => head.dataset.grade));
    assert.deepEqual(grades.sort(), ["early", "extra", "late", "onTime"]);
    assert.equal(await exercise.locator("[data-measure]").count(), 1);
    assert.equal(await performance.locator("[data-measure]").count(), 1);
    await page.locator(".practice-header").getByRole("button", { name: "Volver a la práctica" }).click();
    assert.ok(await page.getByRole("link", { name: "Volver a la biblioteca" }).isVisible());
    assert.ok(page.url().endsWith("/practice/reading-a/"));
    await page.getByRole("button", { name: "Ver resultados" }).click();
    await page.getByRole("heading", { name: "Resultados de la toma" }).waitFor();
  } finally {
    await page.close();
  }
});

test("hi-hat timing colors appear only on the performance on a small screen", { timeout: 12000 }, async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  try {
    const finish = await startReadingTake(page, { 42: "hihat" }, [[42, .69], [42, 1.56]]);
    await page.locator('.vf-notehead[data-grade="late"]').waitFor({ state: "attached" });
    await finish.tap();
    const exercise = page.getByRole("region", { name: "Ejercicio" });
    const performance = page.getByRole("region", { name: "Tu interpretación" });
    const hihat = '.vf-notehead[data-instrument="hihat"]';
    await exercise.locator(`${hihat}[data-grade="missed"]`).waitFor({ state: "attached" });
    const unmarked = exercise.locator(`${hihat}:not([data-grade]) text`);
    assert.ok(await unmarked.count() >= 2);
    assert.ok(await unmarked.evaluateAll(notes => notes.every(note => getComputedStyle(note).fill === "rgb(26, 25, 23)")));
    for (const [grade, color] of [["early", "rgb(38, 86, 135)"], ["late", "rgb(132, 72, 0)"]]) {
      const cross = performance.locator(`${hihat}[data-grade="${grade}"] text`);
      assert.deepEqual(await cross.evaluate(node => [getComputedStyle(node).stroke, getComputedStyle(node).fill]), [color, color]);
    }
    await page.emulateMedia({ colorScheme: "dark" });
    assert.equal(await unmarked.first().evaluate(node => getComputedStyle(node).fill), "rgb(232, 230, 226)");
    const early = performance.locator(`${hihat}[data-grade="early"] text`);
    assert.equal(await early.evaluate(node => getComputedStyle(node).fill), "rgb(160, 189, 221)");
    assert.ok(await page.locator(".take-summary").evaluate(node => node.offsetHeight <= 48 && node.scrollWidth <= node.clientWidth));
  } finally {
    await page.close();
  }
});

test("take scores include gray reference instruments and scroll together on mobile and desktop", { timeout: 12000 }, async () => {
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 390, height: 800 } });
  try {
    await installMidiFixture(page, { mappings: { 36: "kick", 38: "snare" } });
    await page.goto(`${siteUrl}practice/reading-f/`);
    await page.waitForFunction(() => document.querySelector(".pad-button [data-connected='true']"));
    assert.equal(await page.locator(".practice-header").getByText("4/4", { exact: true }).count(), 0);
    const bpm = page.getByRole("spinbutton", { name: "BPM" });
    await bpm.fill("240");
    await bpm.press("Enter");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    const finish = page.getByRole("button", { name: "Finish take" });
    await finish.waitFor();
    await page.evaluate(() => window.midiData([0x99, 38, 95]));
    await page.locator('[data-measure="4"][data-active]').waitFor();
    await finish.click();
    const report = page.locator(".take-report");
    await report.waitFor();
    assert.equal(await report.getByRole("combobox").count(), 0);
    assert.equal(await page.locator(".practice footer").count(), 0);
    assert.equal(await report.getByText(/Matched hits are written/).count(), 0);

    const exercise = page.getByRole("region", { name: "Exercise" });
    const performance = page.getByRole("region", { name: "Your performance" });
    await exercise.locator("[data-measure='4']").waitFor({ state: "attached" });
    await performance.locator("[data-measure='4']").waitFor({ state: "attached" });
    assert.ok((await exercise.boundingBox()).y < (await performance.boundingBox()).y);
    const leftScore = await exercise.locator(".report-score").elementHandle();
    const rightScore = await performance.locator(".report-score").elementHandle();
    const title = page.getByRole("heading", { level: 1, name: "Take Results" });
    assert.equal(await page.locator(".practice-heading p").textContent(), "Reading I — F");
    assert.equal(await report.getByText(/bars played/).count(), 0);
    for (const score of [exercise, performance]) {
      await score.getByRole("img", { name: /Bar 1.*Reference notes: Hi-hat.*Kick/ }).waitFor();
      const ink = await score.locator(".sheet-row").first().locator(".vf-notehead text").evaluateAll(
        notes => notes.map(note => getComputedStyle(note).fill),
      );
      assert.ok(ink.includes("rgb(138, 133, 125)"));
    }
    assert.ok(await exercise.getByRole("img", { name: /Bar 1.*Snare.*Reference notes: Hi-hat.*Kick/ }).isVisible());
    const summaryTop = (await title.boundingBox()).y;
    assert.ok((await leftScore.boundingBox()).height > 250);
    assert.ok((await rightScore.boundingBox()).height > 250);
    await leftScore.evaluate(node => { node.scrollTop = 150; });
    await page.waitForFunction(node => node.scrollTop === 150, rightScore);
    assert.equal((await title.boundingBox()).y, summaryTop);
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), 800);

    await page.setViewportSize({ width: 1000, height: 640 });
    const [left, right] = await Promise.all([exercise.boundingBox(), performance.boundingBox()]);
    assert.equal(left.y, right.y);
    assert.ok(left.x < right.x);
    await rightScore.evaluate(node => { node.scrollTop = 50; });
    await page.waitForFunction(node => node.scrollTop === 50, leftScore);
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight), 640);
  } finally {
    await page.close();
  }
});

test("free recording writes assigned pads onto the score and retains the take on stop", { timeout: 12000 }, async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 390, height: 800 } });
  try {
    await installMidiFixture(page, { mappings: { 36: "kick", 38: "snare" } });
    await page.addInitScript(() => {
      window.freeClicks = [];
      const { start } = OscillatorNode.prototype;
      OscillatorNode.prototype.start = function (time) {
        window.freeClicks.push({ time, context: this.context, pitch: this.frequency.value });
        return start.call(this, time);
      };
    });
    await page.goto(siteUrl);
    await page.getByRole("link", { name: "Modo libre" }).click();
    await page.waitForURL("**/practice/free/");
    const record = page.getByRole("button", { name: "Grabar", exact: true });
    await page.getByText("Listo para grabar").waitFor();
    assert.ok(await record.isEnabled());
    await page.getByRole("button", { name: "MIDI", exact: true }).click();
    await page.getByText("MIDI conectado").waitFor();
    await page.getByRole("button", { name: "Cerrar ajustes MIDI" }).click();
    const tempo = page.getByRole("spinbutton", { name: "BPM" });
    await tempo.fill("240");
    await tempo.press("Enter");
    const click = page.getByRole("button", { name: "Metrónomo" });
    assert.equal(await click.getAttribute("aria-pressed"), "true");
    await record.click();
    await page.waitForFunction(() => window.freeClicks[0]?.context.getOutputTimestamp().performanceTime > 0);
    await page.evaluate(() => {
      const { context, time } = window.freeClicks[0];
      for (const [notes, seconds] of [[[36, 38], 1.27], [[36, 36], 2.25]]) {
        const stamp = context.getOutputTimestamp();
        const expected = stamp.performanceTime + (time + seconds - stamp.contextTime) * 1000;
        setTimeout(() => {
          for (const note of notes) window.midiData([0x99, note, 100], expected);
        }, expected + 15 - performance.now());
      }
    });
    await page.getByRole("img", { name: /Compás 1.*Redoblante: 1 golpe.*Bombo: 1 golpe/ }).waitFor();
    await page.getByRole("img", { name: /Compás 2.*Bombo: 2 golpes/ }).waitFor();
    await page.getByText("×2", { exact: true }).waitFor();
    assert.equal(await page.locator('[data-active="true"]').getAttribute("data-measure"), "2");
    const intervals = await page.evaluate(() => window.freeClicks.slice(0, 5).map(({ time, pitch }) => ({ time, pitch })));
    assert.deepEqual(intervals.map(({ pitch }) => pitch), [1400, 950, 950, 950, 1400]);
    assert.ok(intervals.slice(1).every(({ time }, index) => Math.abs(time - intervals[index].time - .25) < .001));
    await click.click();
    assert.equal(await click.getAttribute("aria-pressed"), "false");
    await page.getByRole("button", { name: "Detener grabación" }).click();
    await page.getByText("Grabación detenida").waitFor();
    assert.equal(await page.locator("[data-measure]").count(), 2);
    assert.equal(await page.locator("[data-active]").count(), 0);
    assert.equal(await page.getByRole("heading", { name: "Resultados de la toma" }).count(), 0);
    await record.click();
    await page.getByRole("img", { name: "Compás 1. Silencio" }).waitFor();
    assert.equal(await page.locator("[data-measure]").count(), 1);
  } finally {
    await page.close();
  }
});

test("free recording engraves mixed rhythms and supports touch editing and undo in the static export", { timeout: 15000 }, async () => {
  const page = await browser.newPage({ locale: "es-AR", viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", error => errors.push(error));
  try {
    await installMidiFixture(page, { mappings: { 36: "kick", 38: "snare", 42: "hihat" } });
    await page.addInitScript(() => {
      const { start } = OscillatorNode.prototype;
      OscillatorNode.prototype.start = function (time) {
        window.freeStart ??= { time, context: this.context };
        return start.call(this, time);
      };
    });
    await page.goto(`${siteUrl}practice/free/`);
    await page.getByRole("button", { name: "MIDI", exact: true }).tap();
    await page.getByText("MIDI conectado").waitFor();
    await page.getByRole("button", { name: "Cerrar ajustes MIDI" }).tap();
    const tempo = page.getByRole("spinbutton", { name: "BPM" });
    await tempo.fill("240");
    await tempo.press("Enter");

    const emptyBars = page.getByRole("combobox", { name: "Compases vacíos" });
    assert.equal(await emptyBars.inputValue(), "repeat");
    assert.equal(await page.getByRole("heading", { name: "Editar compás" }).count(), 0);
    await page.getByRole("button", { name: "Grabar", exact: true }).tap();
    await emptyBars.selectOption("keep");
    await page.waitForFunction(() => {
      const { context, time } = window.freeStart ?? {};
      return context?.getOutputTimestamp().contextTime > time + .2;
    });
    await page.evaluate(() => {
      const { context, time } = window.freeStart;
      const stamp = context.getOutputTimestamp();
      const attacks = [
        [1, [36, 38, 42]], [1.125, [38]], [1.25, [38]], [1 + 1 / 3, [36]], [1.5, [38]],
        [1.5 + 1 / 12, [38]], [1 + 2 / 3, [36, 38]], [1.75, [42]],
        [2, [36]], [2 + 1 / 6, [36]], [2 + 1 / 3, [36]],
      ];
      for (const [seconds, notes] of attacks) {
        const onset = stamp.performanceTime + (time + seconds + .007 - stamp.contextTime) * 1000;
        setTimeout(() => {
          for (const note of notes) window.midiData([0x99, note, 100], onset);
        }, onset + 15 - performance.now());
      }
      document.querySelector('[aria-label="Detener grabación"]').addEventListener("click", () => {
        const onset = Math.floor(performance.now() - 20);
        setTimeout(() => window.midiData([0x99, 38, 112], onset), 32);
      }, { once: true, capture: true });
    });

    const sheet = page.getByRole("group", { name: "Partitura de batería" });
    const mixed = sheet.getByRole("img", { name: /Compás 2.*Hi-hat: 2 golpes.*Redoblante: 6 golpes.*Bombo: 3 golpes/ });
    await mixed.waitFor();
    await sheet.locator(".sheet-row").nth(1).locator(".vf-tuplet").nth(1).waitFor({ state: "attached" });
    const mixedBrackets = await sheet.locator(".sheet-row").nth(1).locator(".vf-tuplet").evaluateAll(tuplets =>
      tuplets.map(tuplet => {
        const lines = Array.from(tuplet.querySelectorAll("rect:not([opacity])"), line => line.getBBox());
        return { width: tuplet.getBBox().width, visible: lines.length === 4 && lines.every(line => line.y >= 0 && line.y + line.height <= 188) };
      }));
    assert.equal(mixedBrackets.length, 2);
    assert.ok(mixedBrackets.every(bracket => bracket.width > 20 && bracket.visible), JSON.stringify(mixedBrackets));
    assert.ok(Math.max(...mixedBrackets.map(bracket => bracket.width)) > 2 * Math.min(...mixedBrackets.map(bracket => bracket.width)));
    assert.equal(await page.getByRole("heading", { name: "Editar compás" }).count(), 0);

    await sheet.getByRole("img", { name: /Compás 3.*Bombo: 3 golpes/ }).waitFor();
    await page.getByRole("button", { name: "Detener grabación" }).tap();
    await page.getByText("Grabación detenida").waitFor();
    await sheet.getByRole("img", { name: /Compás 3.*Redoblante: 1 golpe.*Bombo: 3 golpes/ }).waitFor();
    assert.equal(await sheet.locator(".sheet-row").nth(2).locator(".vf-tuplet").count(), 1);

    await emptyBars.selectOption("repeat");
    await sheet.getByRole("img", { name: /Compás 1.*Bombo: 3 golpes/ }).waitFor();
    assert.equal(await sheet.locator("[data-measure]").count(), 2);
    await emptyBars.selectOption("keep");
    await sheet.getByRole("img", { name: "Compás 1. Silencio" }).waitFor();

    const editor = page.getByRole("region", { name: "Editar compás" });
    const bar = editor.getByRole("combobox", { name: "Compás para editar" });
    await bar.selectOption({ label: "Compás 2" });
    await editor.getByRole("combobox", { name: "Instrumento" }).selectOption("kick");
    const beatOne = editor.getByRole("button", { name: "Tiempo 1, 1 golpe", exact: true });
    await beatOne.tap();
    await editor.getByRole("button", { name: "Quitar" }).tap();
    await sheet.getByRole("img", { name: /Compás 2.*Bombo: 2 golpes/ }).waitFor();
    const beatOneEmpty = editor.getByRole("button", { name: "Tiempo 1, 0 golpes", exact: true });
    await beatOneEmpty.tap();
    await editor.getByRole("button", { name: "Agregar" }).tap();
    await mixed.waitFor();
    await beatOne.tap();
    await editor.getByRole("button", { name: "Mover" }).tap();
    await editor.getByRole("button", { name: "Tiempo 2+1/3, 1 golpe", exact: true }).tap();
    await editor.getByRole("button", { name: "Tiempo 2+1/3, 2 golpes", exact: true }).waitFor();

    const reading = editor.getByRole("combobox", { name: "Lectura" });
    assert.equal(await reading.locator('option[value="4"], option[value="8"]').count(), 0);
    await reading.selectOption("11");
    await editor.getByRole("combobox", { name: "Valor escrito" }).selectOption("8");
    await editor.getByRole("button", { name: "Reinterpretar" }).tap();
    await mixed.waitFor();
    await sheet.locator(".sheet-row").nth(1).locator(".vf-tuplet text").filter({ hasText: "\uE881\uE881" }).first()
      .waitFor({ state: "attached" });
    await editor.getByRole("button", { name: "Deshacer" }).tap();
    assert.equal(await reading.inputValue(), "auto");
    await editor.getByRole("combobox", { name: "Instrumento" }).selectOption("kick");
    await editor.getByRole("button", { name: "Tiempo 2+1/3, 2 golpes", exact: true }).waitFor();
    await editor.getByRole("button", { name: "Reinterpretar" }).tap();
    await beatOne.waitFor();
    assert.equal(await sheet.getByRole("alert").count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("a four-bar hi-hat variation can be selected for looping", async () => {
  const page = await browser.newPage({ locale: "en", viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(siteUrl);
    await page.getByRole("button", { name: /^Practice \d+$/ }).click();
    await page.getByRole("link", { name: /Hi-hat variations.*72 bars/ }).click();
    const score = page.locator(".score-viewport");
    await score.getByText("1a", { exact: true }).waitFor();
    const bar = number => score.getByRole("button", { name: `Go to bar ${number}`, exact: true });
    await bar(5).dragTo(bar(8));
    await page.getByText("Focus: bars 5–8", { exact: true }).waitFor();
    const loop = page.getByRole("button", { name: "Loop" });
    await loop.click();
    assert.equal(await loop.getAttribute("aria-pressed"), "true");
  } finally {
    await page.close();
  }
});

test("guided count-in and live metronome can be switched independently", { timeout: 10000 }, async () => {
  const page = await browser.newPage({ locale: "en" });
  try {
    await page.addInitScript(() => {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        if (this instanceof GainNode && target instanceof DynamicsCompressorNode && !window.clickBus) {
          window.clickBus = this;
        }
        return connect.call(this, target, ...args);
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (time) {
        if (this.buffer) window.drumDelay ??= time - this.context.currentTime;
        return start.call(this, time);
      };
    });
    await page.goto(`${siteUrl}practice/reading-a/`);
    const button = name => page.getByRole("button", { name, exact: true });
    const count = button("Count-in");
    const click = button("Metronome");
    await count.click();
    await click.click();
    await button("Play").click();
    await page.waitForFunction(() => window.drumDelay !== undefined);
    assert.ok(await page.evaluate(() => window.drumDelay < .2));
    assert.equal(await page.evaluate(() => window.clickBus.gain.value), 0);
    await click.click();
    await page.waitForFunction(() => window.clickBus.gain.value === 1);
    assert.equal(await count.getAttribute("aria-pressed"), "false");
    await button("Pause").click();
    await count.click();
    await click.click();
    await button("Play").click();
    await page.getByText(/Count-in 1\/4/).waitFor();
    assert.equal(await page.evaluate(() => window.clickBus.gain.value), 0);
  } finally {
    await page.close();
  }
});

test("playback settings follow each song and the tempo stays put when paused", async () => {
  const page = await browser.newPage({ locale: "en", viewport: { width: 360, height: 780 } });
  try {
    const options = page.locator(".playback-options button");
    const states = () => options.evaluateAll(buttons => buttons.map(button => button.getAttribute("aria-pressed")));
    const defaults = ["true", "true", "false"];
    const changed = ["false", "false", "true"];
    const back = page.getByRole("link", { name: "Back to library" });
    const ready = () => page.waitForSelector(".play-button:enabled");
    await page.goto(`${siteUrl}practice/reading-a/`);
    await ready();
    for (const button of await options.all()) await button.click();
    assert.deepEqual(await states(), changed);
    await back.click();
    await page.getByRole("link", { name: /Reading I — F/ }).click();
    await ready();
    assert.deepEqual(await states(), defaults);
    await back.click();
    await page.getByRole("link", { name: /Reading I — A/ }).click();
    await ready();
    assert.deepEqual(await states(), changed);
    await page.reload();
    await ready();
    assert.deepEqual(await states(), changed);
    for (const width of [360, 320, 640, 1280]) {
      await page.setViewportSize({ width, height: 780 });
      const tempo = page.locator(".tempo-control");
      await page.getByRole("button", { name: "Play", exact: true }).click();
      const pause = page.getByRole("button", { name: "Pause", exact: true });
      await pause.waitFor();
      const before = await tempo.boundingBox();
      await pause.click();
      const restartIcon = page.locator(".restart-button svg");
      await restartIcon.waitFor();
      assert.equal((await restartIcon.boundingBox()).width, 19);
      assert.deepEqual(await tempo.boundingBox(), before);
    }
  } finally {
    await page.close();
  }
});

test("motion preferences apply to controls and panel entrances without animating the score", async () => {
  const page = await browser.newPage({ locale: "en", reducedMotion: "no-preference" });
  try {
    await page.goto(`${siteUrl}practice/reading-a/`);
    const loop = page.getByRole("button", { name: "Loop" });
    const midi = page.getByRole("button", { name: "MIDI", exact: true });
    const panel = page.locator(".pad-panel");
    const motion = locator => locator.evaluate(node => {
      const style = getComputedStyle(node);
      return [style.animationName, style.transitionDuration];
    });
    await page.locator(".play-button:enabled").waitFor();
    assert.notEqual((await motion(loop))[1], "0s");
    assert.deepEqual(await motion(page.locator(".playhead").first()), ["none", "0s"]);
    await midi.click();
    assert.notEqual((await motion(panel))[0], "none");
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.deepEqual(await motion(panel), ["none", "0s"]);
    assert.deepEqual(await motion(loop), ["none", "0s"]);
    await loop.click();
    assert.equal(await loop.getAttribute("aria-pressed"), "true");
  } finally {
    await page.close();
  }
});
