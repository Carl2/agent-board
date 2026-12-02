// Minimal headless-Chrome driver (Chrome DevTools Protocol over a WebSocket; Node 22 has WebSocket built in).
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Browser {
  static async launch({ port = 9444, width = 1500, height = 950 } = {}) {
    const b = new Browser();
    b.proc = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "chrome-"))}`, "about:blank"], { stdio: "ignore" });
    let targets;
    for (let i = 0; i < 40; i++) {
      try {
        targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        if (targets.length) break;
      } catch {
        /* not up yet */
      }
      await sleep(250);
    }
    b.ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((r) => (b.ws.onopen = r));
    b.id = 0;
    b.pending = new Map();
    b.logs = [];
    b.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && b.pending.has(d.id)) {
        b.pending.get(d.id)(d);
        b.pending.delete(d.id);
      } else if (d.method === "Runtime.consoleAPICalled" && process.env.CDP_CONSOLE) console.log("  [page]", d.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 300));
      else if (d.method === "Runtime.exceptionThrown") b.logs.push(JSON.stringify(d.params.exceptionDetails).slice(0, 300));
    };
    await b.send("Runtime.enable");
    await b.send("Page.enable");
    await b.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    return b;
  }

  send(method, params = {}) {
    return new Promise((resolve) => {
      const id = ++this.id;
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async goto(url, preScript) {
    if (preScript) await this.send("Page.addScriptToEvaluateOnNewDocument", { source: preScript });
    await this.send("Page.navigate", { url });
  }

  async eval(expr) {
    const r = await this.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error("page error: " + JSON.stringify(r.result.exceptionDetails.exception ?? r.result.exceptionDetails).slice(0, 400));
    return r.result?.result?.value;
  }

  async waitFor(expr, secs = 20, label = expr) {
    for (let i = 0; i < secs * 4; i++) {
      try {
        if (await this.eval(expr)) return true;
      } catch {
        /* page still loading */
      }
      await sleep(250);
    }
    throw new Error("timed out waiting for: " + label);
  }

  click(selector) {
    return this.eval(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }

  clickSvg(selector) {
    return this.eval(`document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
  }

  setText(selector, value) {
    return this.eval(`(() => { const t = document.querySelector(${JSON.stringify(selector)}); t.value = ${JSON.stringify(value)}; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  }

  // A real mouse click (so double-click, gutter handlers and selections behave as for a person).
  async mouse(x, y, clickCount = 1) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (let i = 1; i <= clickCount; i++) {
      await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: i });
      await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: i });
    }
  }

  // Press at (x1, y1), move to (x2, y2) with the button down, release.
  async drag(x1, y1, x2, y2) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1, y: y1 });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 5; i++) await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1 + ((x2 - x1) * i) / 5, y: y1, button: "left", buttons: 1 });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", buttons: 0, clickCount: 1 });
  }

  async type(text) {
    await this.send("Input.insertText", { text });
  }

  async screenshot(path) {
    const r = await this.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path, Buffer.from(r.result.data, "base64"));
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
    this.proc.kill();
  }
}
