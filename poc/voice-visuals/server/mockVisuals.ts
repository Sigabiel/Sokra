import { randomUUID } from "node:crypto";
import type { Visual, VisualRequest } from "../shared.ts";

/** Canned visuals so the whole loop can be tried without any API key. */
export async function mockVisual(req: VisualRequest): Promise<Visual> {
  const started = Date.now();
  await new Promise((r) => setTimeout(r, 600));
  const text = `${req.topic} ${req.description}`.toLowerCase();
  const kind = req.kindHint ?? (/(process|flow|steps|ablauf|schritte|cycle|zyklus)/.test(text)
    ? "mermaid"
    : /(formula|formel|equation|gleichung|derive|herleit)/.test(text)
      ? "math"
      : "svg");
  const base = { id: randomUUID(), model: "mock", title: req.topic, caption: req.description };
  const done = (v: Omit<Visual, "ms">): Visual => ({ ...v, ms: Date.now() - started });

  if (kind === "mermaid") {
    return done({
      ...base,
      kind,
      code: `flowchart LR
  A["Start at θ₀"] --> B["Compute gradient ∇L(θ)"]
  B --> C["Step: θ ← θ − η∇L(θ)"]
  C --> D{"Converged?"}
  D -- no --> B
  D -- yes --> E["Minimum found"]`,
    });
  }
  if (kind === "math") {
    return done({
      ...base,
      kind,
      code: String.raw`\theta_{t+1} = \theta_t - \eta \, \nabla L(\theta_t)
L(\theta) = \tfrac{1}{2}\theta^2 \;\Rightarrow\; \nabla L(\theta) = \theta
\theta_{t+1} = (1-\eta)\,\theta_t`,
    });
  }
  return done({
    ...base,
    kind: "svg",
    code: `<svg viewBox="0 0 640 400" xmlns="http://www.w3.org/2000/svg" font-family="IBM Plex Sans, sans-serif">
  <line x1="60" y1="340" x2="600" y2="340" stroke="#5E6259"/>
  <line x1="330" y1="40" x2="330" y2="360" stroke="#5E6259"/>
  <path d="M90 60 Q330 620 570 60" fill="none" stroke="#0B6E69" stroke-width="2.5"/>
  <g fill="#8A5A00">
    <circle cx="140" cy="167" r="6"/><circle cx="205" cy="246" r="6"/>
    <circle cx="255" cy="290" r="6"/><circle cx="292" cy="314" r="6"/><circle cx="330" cy="340" r="6"/>
  </g>
  <path d="M146 174 L198 238 M211 252 L248 284 M261 294 L286 310" stroke="#8A5A00" stroke-width="1.5" marker-end="url(#a)"/>
  <defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#8A5A00"/></marker></defs>
  <text x="590" y="362" font-size="14" fill="#5E6259">θ</text>
  <text x="340" y="52" font-size="14" fill="#5E6259">L(θ)</text>
  <text x="150" y="150" font-size="14" fill="#1A1C19">θ₀</text>
  <text x="345" y="330" font-size="14" fill="#1A1C19">minimum</text>
</svg>`,
  });
}
