// Records docs/demo.gif and its poster docs/demo-poster.png from the "demo" fixtures (made-up devices).
// The app runs headless; every step is a frame from capturePage(). capturePage() has no window frame
// and no cursor, so a hidden compose window draws them: rounded corners, traffic lights, a shadow on a
// backdrop and a cursor that eases to each control. ffmpeg turns the frames into the GIF.
const { execFileSync } = require("node:child_process");
const { mkdirSync, rmSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("@playwright/test");

const ROOT = path.join(__dirname, "..");
const WORK = path.join(ROOT, "tmp", "demo");
const DOCS = path.join(ROOT, "docs");
const WIDTH = 960;
const HEIGHT = 520;
const PAD = 48;
const FPS = 12;
const SCALE = 2;
// The GIF is drawn at 2x and scaled down: sharper text than a 1x capture.
const GIF_WIDTH = WIDTH + PAD * 2;

const COMPOSE_HTML = `<!DOCTYPE html>
<html>
<head>
<style>
  html, body { margin: 0; overflow: hidden; }
  body {
    position: relative;
    width: ${WIDTH + PAD * 2}px;
    height: ${HEIGHT + PAD * 2}px;
    background: linear-gradient(135deg, #5b6f8c, #23304a);
  }
  .window {
    position: absolute;
    top: ${PAD}px;
    left: ${PAD}px;
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    overflow: hidden;
    border-radius: 10px;
    box-shadow: 0 22px 50px rgba(0, 0, 0, 0.5), 0 0 0 0.5px rgba(0, 0, 0, 0.5);
  }
  .shot { display: block; width: ${WIDTH}px; height: ${HEIGHT}px; }
  .lights { position: absolute; top: 14px; left: 15px; display: flex; gap: 8px; }
  .light { width: 12px; height: 12px; border-radius: 50%; box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.2); }
  .close { background: #ff5f57; }
  .minimize { background: #febc2e; }
  .zoom { background: #28c840; }
  .cursor { position: absolute; top: 0; left: 0; width: 18px; height: 26px; transform-origin: 0 0; }
</style>
</head>
<body>
  <div class="window">
    <img class="shot" alt="" />
    <div class="lights"><span class="light close"></span><span class="light minimize"></span><span class="light zoom"></span></div>
  </div>
  <svg class="cursor" viewBox="0 0 18 26" aria-hidden="true">
    <path d="M1.5 1.5v20.2l5-4.8 3.3 7.4 3.6-1.6-3.2-7.2h6.9z" fill="#000" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" />
  </svg>
  <script>
    const shot = document.querySelector(".shot");
    const cursor = document.querySelector(".cursor");
    window.show = async (src, x, y, pressed) => {
      shot.src = src;
      await shot.decode();
      const scale = pressed ? 0.85 : 1;
      cursor.style.transform = "translate(" + (${PAD} + x) + "px, " + (${PAD} + y) + "px) scale(" + scale + ")";
      await new Promise((resolve) => setTimeout(resolve, 30));
    };
  </script>
</body>
</html>
`;

function cleanEnv(dataDir) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RUN_AS_NODE") {
      env[key] = value;
    }
  }
  return {
    ...env,
    APP_HEADLESS: "1",
    APP_DATA_DIR: dataDir,
    PRINTER_DOCTOR_FIXTURES: path.join(ROOT, "test", "fixtures", "demo"),
  };
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Captures the app window and keeps where the cursor was, for the compose step. */
class Recorder {
  constructor(app, page) {
    this.app = app;
    this.page = page;
    this.raws = 0;
    this.frames = [];
    this.cursor = { x: WIDTH * 0.55, y: HEIGHT * 0.75 };
  }

  async capture() {
    await this.page.waitForTimeout(40);
    const png = await this.app.evaluate(async ({ BrowserWindow }) => {
      const image = await BrowserWindow.getAllWindows()[0].webContents.capturePage();
      return image.toPNG().toString("base64");
    });
    const file = `raw/${String(this.raws).padStart(4, "0")}.png`;
    this.raws += 1;
    writeFileSync(path.join(WORK, file), Buffer.from(png, "base64"));
    return file;
  }

  async snap({ pressed = false, hold = 1 } = {}) {
    const raw = await this.capture();
    this.frames.push({ raw, x: this.cursor.x, y: this.cursor.y, pressed, hold });
  }

  async hold(seconds) {
    await this.page.waitForTimeout(150);
    await this.snap({ hold: Math.round(seconds * FPS) });
  }

  async input(event) {
    await this.app.evaluate(({ BrowserWindow }, e) => {
      BrowserWindow.getAllWindows()[0].webContents.sendInputEvent(e);
    }, event);
  }

  /** Eases the cursor to the middle of `locator`, hovering on the way like a real mouse. */
  async moveTo(locator, steps = 14) {
    const box = await locator.boundingBox();
    const from = { ...this.cursor };
    const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    for (let i = 1; i <= steps; i += 1) {
      const t = easeInOut(i / steps);
      this.cursor = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      await this.input({ type: "mouseMove", x: Math.round(this.cursor.x), y: Math.round(this.cursor.y) });
      await this.snap();
    }
  }

  async click(locator) {
    await this.moveTo(locator);
    const point = { x: Math.round(this.cursor.x), y: Math.round(this.cursor.y), button: "left", clickCount: 1 };
    await this.input({ type: "mouseDown", ...point });
    await this.snap({ pressed: true, hold: 2 });
    await this.input({ type: "mouseUp", ...point });
  }
}

async function record(app, page) {
  const rec = new Recorder(app, page);
  const tab = (name) => page.locator(".tabs .tab", { hasText: name }).first();
  const settings = page.locator(".topbar-link");
  const language = (lang) => page.locator(`.settings-language [data-lang="${lang}"]`);

  await page.waitForSelector("text=/toner/i");
  await rec.hold(2);

  // The printer tab: the toner level and every check with its printer code.
  await rec.click(tab(/brother/i));
  await page.locator("#page-device .printer").waitFor();
  await rec.hold(3);
  const poster = rec.frames.length - 1;

  // The scanner tab.
  await rec.click(tab(/canon/i));
  await page.locator("#page-device .scanner").waitFor();
  await rec.hold(1.5);

  // Polish, then back to the Overview.
  await rec.click(settings);
  await rec.click(language("pl"));
  await page.waitForFunction(() => document.documentElement.lang === "pl");
  await rec.hold(1);
  await rec.click(tab(/^Przegląd|^Overview/));
  await page.locator("#page-home").waitFor();
  await rec.hold(2.5);

  // English again, so the loop starts where it ends.
  await rec.click(settings);
  await rec.click(language("en"));
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await rec.hold(1);
  await rec.click(tab(/^Overview/));
  await page.locator("#page-home").waitFor();
  await rec.hold(1.5);
  return { frames: rec.frames, poster };
}

/** Draws the window frame and the cursor on every frame; returns the composed file names. */
async function compose(app, frames) {
  writeFileSync(path.join(WORK, "compose.html"), COMPOSE_HTML);
  await app.evaluate(
    async ({ BrowserWindow }, { file, width, height }) => {
      const win = new BrowserWindow({
        show: false,
        useContentSize: true,
        width,
        height,
        webPreferences: { backgroundThrottling: false },
      });
      globalThis.composeWindow = win;
      await win.loadFile(file);
    },
    { file: path.join(WORK, "compose.html"), width: WIDTH + PAD * 2, height: HEIGHT + PAD * 2 },
  );
  mkdirSync(path.join(WORK, "composed"), { recursive: true });
  const files = [];
  for (const [index, frame] of frames.entries()) {
    const png = await app.evaluate(async (_electron, f) => {
      const win = globalThis.composeWindow;
      await win.webContents.executeJavaScript(`show(${JSON.stringify(f.raw)}, ${f.x}, ${f.y}, ${f.pressed})`);
      const image = await win.webContents.capturePage();
      return image.toPNG().toString("base64");
    }, frame);
    const file = path.join(WORK, "composed", `${String(index).padStart(4, "0")}.png`);
    writeFileSync(file, Buffer.from(png, "base64"));
    files.push(file);
  }
  return files;
}

function encode(frames, files, poster) {
  // The concat demuxer holds each frame for its own time; the last entry is listed twice, as it asks.
  const lines = [];
  for (const [index, frame] of frames.entries()) {
    lines.push(`file '${files[index]}'`, `duration ${(frame.hold / FPS).toFixed(4)}`);
  }
  lines.push(`file '${files[files.length - 1]}'`);
  const list = path.join(WORK, "frames.txt");
  writeFileSync(list, `${lines.join("\n")}\n`);
  const scale = `scale=${GIF_WIDTH}:-1:flags=lanczos`;
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    list,
    "-vf",
    `fps=${FPS},${scale},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`,
    "-loop",
    "0",
    path.join(DOCS, "demo.gif"),
  ]);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-i",
    files[poster],
    "-vf",
    scale,
    path.join(DOCS, "demo-poster.png"),
  ]);
}

async function main() {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(path.join(WORK, "raw"), { recursive: true });
  const dataDir = path.join(WORK, "user-data");
  const args = [".", `--force-device-scale-factor=${SCALE}`, ...(process.platform === "linux" ? ["--no-sandbox"] : [])];
  const app = await electron.launch({ args, cwd: ROOT, env: cleanEnv(dataDir) });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height),
      { width: WIDTH, height: HEIGHT },
    );
    // A window off screen gets classic scrollbars; the demo shows the overlay ones.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.insertCSS("::-webkit-scrollbar { display: none; }"),
    );
    const { frames, poster } = await record(app, page);
    const files = await compose(app, frames);
    encode(frames, files, poster);
    console.log(`Saved docs/demo.gif (${frames.length} frames) and docs/demo-poster.png`);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
