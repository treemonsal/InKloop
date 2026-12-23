import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css"))
      return {
        format: "module",
        source: "export default {};",
        shortCircuit: true,
      };
    return next(url, context);
  },
});
import { Window as HappyWindow } from "happy-dom";
import "fake-indexeddb/auto";
const happyWindow = new HappyWindow({
  url: "https://inkloop.test",
  width: 1280,
  height: 800,
});
/** The simulated window, seen with the types of a real one. */
export const window = happyWindow as unknown as Window & typeof globalThis;
window.document.write("<!doctype html><html><head></head><body></body></html>");
Object.defineProperty(window.document, "compatMode", {
  value: "CSS1Compat",
  configurable: true,
});
for (const name of [
  "window",
  "document",
  "HTMLElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "HTMLCanvasElement",
  "HTMLDialogElement",
  "HTMLButtonElement",
  "Event",
  "MouseEvent",
  "PointerEvent",
  "File",
  "Blob",
  "navigator",
  "location",
  "requestAnimationFrame",
  "cancelAnimationFrame",
]) {
  const value = (window as unknown as Record<string, unknown>)[name];
  Object.defineProperty(globalThis, name, {
    value:
      typeof value === "function" &&
      ["requestAnimationFrame", "cancelAnimationFrame"].includes(name)
        ? value.bind(window)
        : value,
    configurable: true,
    writable: true,
  });
}
Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", {
  value: true,
  configurable: true,
});
Object.defineProperty(globalThis, "BroadcastChannel", {
  value: undefined,
  configurable: true,
});
const no: (...args: never[]) => void = () => {};
/** Stands in for the canvas; a test may listen in on single calls. */
export const ctx = {
  canvas: { width: 900, height: 1200 },
  clearRect: no,
  rect: no,
  clip: no,
  setTransform: no,
  save: no,
  restore: no,
  beginPath: no,
  arc: no,
  quadraticCurveTo: no,
  closePath: no,
  fill: no,
  stroke: no,
  moveTo: no,
  lineTo: no,
  translate: no,
  scale: no,
  fillRect: no,
  fillText: no,
  measureText: (s: string) => ({ width: s.length * 8 }),
};
window.HTMLCanvasElement.prototype.getContext = function () {
  return ctx;
} as never;
window.HTMLCanvasElement.prototype.toBlob = function (callback: BlobCallback) {
  callback(new Blob(["PNG"], { type: "image/png" }));
} as never;
window.HTMLCanvasElement.prototype.getBoundingClientRect = function () {
  return {
    left: 0,
    top: 0,
    width: 900,
    height: 1200,
    right: 900,
    bottom: 1200,
    x: 0,
    y: 0,
    toJSON: no,
  };
} as never;
window.HTMLCanvasElement.prototype.setPointerCapture = no;
window.HTMLCanvasElement.prototype.hasPointerCapture = () => false;
window.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute("open", "");
};
window.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute("open");
};
Object.defineProperty(URL, "createObjectURL", {
  value: () => "blob:inkloop-test",
  configurable: true,
});
Object.defineProperty(URL, "revokeObjectURL", {
  value: no,
  configurable: true,
});
const React = await import("react");
export const { act } = React;
Object.defineProperty(globalThis, "React", {
  value: React,
  configurable: true,
});
const { createRoot } = await import("react-dom/client");
const { default: App } = await import("../../src/App");
export const { initialData, newPage } = await import("../../src/model");
export const { saveData, loadData, readStoredData } =
  await import("../../src/storage");
export const { mapPage } = await import("../../src/updates");
export const delay = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));
export const click = async (text: string) => {
  // A disabled button swallows the click, so a test on it would prove nothing.
  const b = [...document.querySelectorAll("button")].find(
    (b) =>
      !b.disabled &&
      (b.textContent?.trim() === text || b.getAttribute("aria-label") === text),
  );
  assert.ok(b, `button ${text}`);
  await act(async () => {
    b.click();
    await delay(20);
  });
};
export const setInput = async (
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) => {
  const prototype =
    input.tagName === "TEXTAREA"
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      input,
      value,
    );
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
};
/** Starts the app on the stored data, as opening the page would. */
export const openApp = async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const app = createRoot(host);
  await act(async () => {
    app.render(<App />);
    await delay(60);
  });
  await act(async () => {
    await delay(80);
  });
  return {
    close: async () => {
      await act(async () => {
        app.unmount();
      });
      host.remove();
      await happyWindow.happyDOM.abort();
    },
  };
};

/** Opens the notebook "Mathematik" of a fresh app for a test that writes. */
export const openNotebookApp = async (d = initialData()) => {
  await saveData(d);
  const app = await openApp();
  await click("Mathematik");
  const canvas = () => document.querySelector('[data-testid="ink-canvas"]')!;
  const pen = (type: string, x: number, y: number, pointerId = 1) =>
    canvas().dispatchEvent(
      new window.PointerEvent(type, {
        pointerId,
        pointerType: "pen",
        button: 0,
        clientX: x,
        clientY: y,
        pressure: 0.6,
        bubbles: true,
      }),
    );
  return {
    canvas,
    pen,
    stroke: (y: number, pointerId = 1) =>
      act(async () => {
        pen("pointerdown", 80, y, pointerId);
        pen("pointermove", 120, y + 4, pointerId);
        pen("pointerup", 160, y, pointerId);
      }),
    close: app.close,
  };
};
