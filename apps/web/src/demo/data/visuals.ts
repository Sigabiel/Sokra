import type { SessionVisual } from "@sokra/shared";

/**
 * Visuals as a model would have drawn them in a session: self-contained HTML that runs in the
 * sandboxed frame and draws with the kit (`window.Sokra`, packages/shared/src/visualKit.ts).
 */
const STYLE = `<style>
  html, body { height: 100%; margin: 0; }
  body { display: flex; flex-direction: column; gap: 12px; padding: 16px; box-sizing: border-box;
    background: #fff; color: #1A1C19; font: 15px/1.5 "IBM Plex Sans", system-ui, sans-serif; }
  #stage { flex: 1; min-height: 0; }
  #note { margin: 0; min-height: 3em; color: #5E6259; }
  #controls { display: flex; flex-direction: column; gap: 8px; }
</style>`;

const visual = (id: string, title: string, caption: string, body: string): SessionVisual => ({
  id,
  title,
  caption,
  html: `<!doctype html><html lang="en"><head>${STYLE}</head><body>${body}</body></html>`,
  model: "anthropic:claude-haiku-5-5",
  ms: 14_200,
});

export const VISUALS = {
  stepSize: visual(
    "v-step-size",
    "Step size on a parabola",
    "Drag the slider: from about 1 on, the steps no longer reach the minimum.",
    `<div id="stage"></div><p id="note"></p><div id="controls"></div>
<script>
  var stage = Sokra.stage("#stage", { xMin: -3.6, xMax: 3.6, yMin: -0.6, yMax: 4.4 });
  var c = Sokra.color, note = document.getElementById("note");
  function f(x) { return 0.4 * x * x; }
  function draw(eta) {
    stage.clear();
    stage.axes({ ticks: 1, labels: false, x: "θ", y: "L(θ)" });
    stage.plot(f, -3.3, 3.3, { color: c.muted, width: 3 });
    var x = 2.8, pts = [x];
    for (var i = 0; i < 12; i++) { x = x - eta * 2 * x; pts.push(x); }
    for (var j = 0; j < pts.length - 1; j++) {
      if (Math.abs(pts[j + 1]) > 3.3) break;
      stage.arrow([pts[j], f(pts[j])], [pts[j + 1], f(pts[j + 1])], { color: c.series[1], width: 2.5, opacity: 0.85 });
    }
    pts.forEach(function (p, k) { if (Math.abs(p) <= 3.3) stage.point([p, f(p)], { color: k ? c.series[1] : c.accent, r: k ? 5 : 8 }); });
    stage.label([2.8, f(2.8)], "start", { away: 200, color: c.accent });
    var q = Math.abs(1 - 2 * eta);
    note.textContent = "Each step multiplies θ by " + Sokra.fmt(1 - 2 * eta, 2) + ". " +
      (q < 0.02 ? "One step lands exactly in the minimum." : q > 1.005 ? "The steps grow: gradient descent diverges." :
       q > 0.995 ? "It jumps back and forth forever." : eta > 0.5 ? "It overshoots every time, but still gets there." :
       eta < 0.08 ? "It gets there, but very slowly." : "It walks straight down to the minimum.");
  }
  Sokra.slider("#controls", { label: "Step size η", min: 0.02, max: 1.1, step: 0.01, value: 0.15, digits: 2, onInput: draw });
</script>`,
  ),
  levelSets: visual(
    "v-level-sets",
    "Gradient and level sets",
    "Move the point along the level set, and turn the direction v.",
    `<div id="stage"></div><p id="note"></p><div id="controls"></div>
<script>
  var stage = Sokra.stage("#stage", { xMin: -3.4, xMax: 3.4, yMin: -2.5, yMax: 2.5 });
  var c = Sokra.color, note = document.getElementById("note"), at = 50, dir = 100;
  // f(x, y) = x²/4 + y²: the level sets are ellipses with half axes 2√k and √k.
  function ellipse(k) { var p = []; for (var i = 0; i <= 120; i++) { var t = Sokra.rad(i * 3); p.push([2 * Math.sqrt(k) * Math.cos(t), Math.sqrt(k) * Math.sin(t)]); } return p; }
  function draw() {
    stage.clear();
    stage.axes({ ticks: 1, labels: false, x: "x", y: "y" });
    [0.25, 0.6, 1.8, 2.4].forEach(function (k) { stage.polyline(ellipse(k), { color: c.line, width: 2.5 }); });
    stage.polyline(ellipse(1.1), { color: c.series[0], width: 4 });
    var t = Sokra.rad(at), p = { x: 2 * Math.sqrt(1.1) * Math.cos(t), y: Math.sqrt(1.1) * Math.sin(t) };
    var g = { x: p.x / 2, y: 2 * p.y }, len = Sokra.len(g);
    var tip = Sokra.add(p, Sokra.scale(g, 0.6)), v = Sokra.polar(1.1, dir, p);
    stage.arrow(p, tip, { color: c.accent, width: 5 });
    stage.label(tip, "∇f", { away: p, color: c.accent });
    stage.arrow(p, v, { color: c.series[1], width: 4 });
    stage.label(v, "v", { away: p, color: c.series[1] });
    stage.point(p, { r: 8 });
    var slope = (g.x * Math.cos(Sokra.rad(dir)) + g.y * Math.sin(Sokra.rad(dir)));
    note.textContent = "Slope in direction v: " + Sokra.fmt(slope, 2) + ". The steepest slope here is " + Sokra.fmt(len, 2) + ", in the direction of the gradient. " +
      (Math.abs(slope) < 0.06 ? "Along the level set nothing changes." : slope > 0.98 * len ? "v points along the gradient." : slope < 0 ? "Going this way, f falls." : "");
  }
  Sokra.slider("#controls", { label: "Point on the level set", min: 0, max: 360, step: 1, value: at, digits: 0, unit: "°", onInput: function (x) { at = x; draw(); } });
  Sokra.slider("#controls", { label: "Direction v", min: 0, max: 360, step: 1, value: dir, digits: 0, unit: "°", onInput: function (x) { dir = x; draw(); } });
</script>`,
  ),
  backprop: visual(
    "v-backprop",
    "Backpropagation, step by step",
    "L = (w · x + b − y)² with w = 2, x = 3, b = −1, y = 4.",
    `<div id="stage"></div><p id="note"></p><div id="controls"></div>
<script>
  var stage = Sokra.stage("#stage", { xMin: 0, xMax: 10.6, yMin: 0, yMax: 5.6 });
  var c = Sokra.color, note = document.getElementById("note"), step = 0;
  var N = { w: [0.7, 4.8], x: [0.7, 2.8], b: [3.1, 0.9], y: [5.7, 0.9], mul: [3.1, 3.8], add: [5.7, 3.8], sub: [8, 3.8], L: [10, 3.8] };
  var sign = { mul: "×", add: "+", sub: "−y", L: "( )²" };
  // [from, to, value forward, step it appears, derivative backward, step it appears]
  var E = [["w", "mul", "2", 0, "6", 7], ["x", "mul", "3", 0, "4", 7], ["b", "add", "−1", 0, "2", 6], ["mul", "add", "6", 1, "2", 6],
    ["y", "sub", "4", 0, "", 99], ["add", "sub", "5", 2, "2", 6], ["sub", "L", "1", 3, "2", 5]];
  var text = ["The inputs are known. Now compute from left to right.", "Forward: w · x = 2 · 3 = 6.", "Forward: 6 + b = 6 − 1 = 5.", "Forward: 5 − y = 5 − 4 = 1.",
    "Forward: L = 1² = 1. Now go back. We start with ∂L/∂L = 1.", "Backward: the square has the local derivative 2 · 1 = 2, so 2 arrives here.",
    "Backward: subtracting y and adding b pass the derivative on unchanged. So ∂L/∂b = 2.", "Backward: a product multiplies by the other input: ∂L/∂w = 2 · 3 = 6 and ∂L/∂x = 2 · 2 = 4."];
  function draw() {
    stage.clear();
    E.forEach(function (e) {
      var a = N[e[0]], b = N[e[1]], u = Sokra.sub(b, a), l = Sokra.len(u), r = 0.5;
      var p = Sokra.add(a, Sokra.scale(u, r / l)), q = Sokra.add(b, Sokra.scale(u, -(r + 0.08) / l));
      var back = step >= e[5];
      stage.arrow(p, q, { color: back ? c.series[1] : step >= e[3] ? c.ink : c.line, width: 3 });
      if (step >= e[3]) stage.labelLine(p, q, e[2], { at: 0.5, side: "left", gap: 24, size: 24 });
      if (back) stage.labelLine(p, q, e[4], { at: 0.5, side: "right", gap: 24, size: 24, color: c.series[1], weight: 600 });
    });
    Object.keys(N).forEach(function (k) {
      var op = sign[k];
      stage.circle(N[k], 0.5, { color: op ? c.accent : c.muted, fill: op ? c.accentSoft : c.surface, width: 2.5 });
      stage.label(N[k], op || k, { size: 24, weight: 600 });
    });
    if (step >= 4) stage.label([10, 4.75], "L = 1", { size: 24 });
    note.textContent = text[step];
  }
  Sokra.buttons("#controls", [
    { label: "Back", onClick: function () { step = Math.max(0, step - 1); draw(); } },
    { label: "Next step", onClick: function () { step = Math.min(7, step + 1); draw(); } },
    { label: "Start over", onClick: function () { step = 0; draw(); } }]);
  draw();
</script>`,
  ),
  layers: visual(
    "v-layers",
    "What runs again after a change?",
    "Pick what you changed, then swap the order of the Dockerfile.",
    `<div id="stage"></div><p id="note"></p><div id="controls"></div>
<script>
  var stage = Sokra.stage("#stage", { xMin: 0, xMax: 10, yMin: 0, yMax: 5.4 });
  var c = Sokra.color, note = document.getElementById("note"), good = false, change = "code";
  var naive = [["FROM node:22-slim", "", 0], ["COPY . .", "all", 1], ["RUN npm ci", "", 42]];
  var smart = [["FROM node:22-slim", "", 0], ["COPY package.json ./", "deps", 1], ["RUN npm ci", "", 42], ["COPY . .", "all", 1]];
  function draw() {
    stage.clear();
    var list = good ? smart : naive, miss = false, time = 0;
    list.forEach(function (l, i) {
      if (l[1] === "all" || (l[1] === "deps" && change === "deps")) miss = true;
      if (miss) time += l[2];
      var y = 0.3 + i * 1.2;
      stage.rect([0.3, y], [9.7, y + 1], { color: miss ? c.series[1] : c.accent, fill: miss ? "#FBE9DF" : c.accentSoft, width: 2.5 });
      stage.label([0.6, y + 0.5], l[0], { align: "start", size: 26 });
      stage.label([9.4, y + 0.5], miss ? "runs again" : "from cache", { align: "end", size: 24, color: miss ? c.series[1] : c.accent });
    });
    note.textContent = "Rebuild after changing " + (change === "code" ? "one line of code" : "a dependency") + ": about " + time + " seconds. " +
      (time > 5 && change === "code" ? "Every dependency is installed again, although none changed." : time < 5 ? "Only your code is copied again." : "A new dependency has to be installed, so this is right.");
  }
  Sokra.buttons("#controls", [
    { label: "I changed my code", onClick: function () { change = "code"; draw(); } },
    { label: "I changed a dependency", onClick: function () { change = "deps"; draw(); } },
    { label: "Swap the order", onClick: function () { good = !good; draw(); } }]);
  draw();
</script>`,
  ),
};
