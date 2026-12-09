import { randomUUID } from "node:crypto";
import type { Visual, VisualRequest } from "../shared.ts";

const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Canned visual so the whole loop can be tried without any API key: a small interactive
 * gradient-descent demo. The real graphics model writes arbitrary HTML/CSS/JS.
 */
export async function mockVisual(req: VisualRequest): Promise<Visual> {
  const started = Date.now();
  await new Promise((r) => setTimeout(r, 600));
  const title = "Gradientenabstieg";
  const caption = req.description;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
  :root { --ink:#1A1C19; --muted:#5E6259; --line:#DEDAD0; --accent:#0B6E69; --soft:#D8EEEA; --hi:#8A5A00; --surface:#FBFAF7; }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body { font-family: "IBM Plex Sans", system-ui, sans-serif; background: var(--surface); color: var(--ink);
    display: flex; flex-direction: column; gap: 10px; padding: 18px 22px; }
  header h1 { font-size: 18px; margin: 0 0 2px; }
  header p { margin: 0; color: var(--muted); font-size: 13px; }
  .stage { flex: 1; min-height: 0; }
  svg { width: 100%; height: 100%; display: block; }
  .controls { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; font-size: 13px; }
  .controls label { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 220px; }
  input[type=range] { flex: 1; accent-color: var(--accent); }
  button { font: inherit; padding: 6px 14px; border: 1px solid var(--accent); background: var(--soft);
    color: var(--accent); border-radius: 8px; cursor: pointer; }
  button:hover { background: var(--accent); color: #fff; }
  .val { font-variant-numeric: tabular-nums; color: var(--hi); font-weight: 600; min-width: 4em; }
</style></head>
<body>
  <header><h1>${escape(title)}</h1><p>${escape(caption)}</p></header>
  <div class="stage">
    <svg viewBox="0 0 640 320" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Gradient descent on a parabola">
      <line x1="40" y1="280" x2="600" y2="280" stroke="#DEDAD0" stroke-width="2"/>
      <line x1="320" y1="28" x2="320" y2="290" stroke="#DEDAD0" stroke-width="2"/>
      <path id="curve" fill="none" stroke="#0B6E69" stroke-width="3"/>
      <circle id="ball" r="9" fill="#8A5A00"/>
      <text x="596" y="300" font-size="13" fill="#5E6259" text-anchor="end">x</text>
      <text x="332" y="40" font-size="13" fill="#5E6259">f(x)</text>
    </svg>
  </div>
  <div class="controls">
    <label>Lernrate <input id="lr" type="range" min="0.02" max="1.15" step="0.01" value="0.2">
      <span class="val" id="lrv">0.20</span></label>
    <button id="step" type="button">Schritt</button>
    <button id="reset" type="button">Zurücksetzen</button>
    <span class="val" id="xv">x = 2.80</span>
  </div>
<script>
  const X0 = 2.8, MIN = -3, MAX = 3;
  const toX = (x) => 320 + x * 84;
  const toY = (y) => 280 - y * 22;
  const f = (x) => x * x;
  let x = X0;

  const curve = document.getElementById("curve");
  let d = "";
  for (let i = 0; i <= 120; i++) {
    const v = MIN + ((MAX - MIN) * i) / 120;
    d += (i ? " L" : "M") + toX(v).toFixed(1) + " " + toY(f(v)).toFixed(1);
  }
  curve.setAttribute("d", d);

  const ball = document.getElementById("ball");
  const lr = document.getElementById("lr");
  const lrv = document.getElementById("lrv");
  const xv = document.getElementById("xv");

  function draw() {
    ball.setAttribute("cx", toX(x));
    ball.setAttribute("cy", toY(f(x)));
    xv.textContent = "x = " + x.toFixed(2);
  }
  function step() {
    const rate = Number(lr.value);
    x -= rate * 2 * x;
    x = Math.max(MIN, Math.min(MAX, x));
    draw();
  }
  lr.addEventListener("input", () => { lrv.textContent = Number(lr.value).toFixed(2); });
  document.getElementById("step").addEventListener("click", step);
  document.getElementById("reset").addEventListener("click", () => { x = X0; draw(); });
  draw();
</script>
</body></html>`;

  return { id: randomUUID(), title, caption, html, model: "mock", ms: Date.now() - started };
}
