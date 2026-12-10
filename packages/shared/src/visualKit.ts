/**
 * A small drawing kit that runs inside every generated visual (injected by the web app before the
 * model's markup). Models are bad at hand-placing SVG coordinates: the y axis points down, angles
 * are measured from the wrong line, arrow heads and arc flags come out flipped. The kit works in
 * math coordinates (y up, angles in degrees counterclockwise from +x), draws arrows, angle arcs and
 * labels that keep their distance to lines, and scales without distorting angles.
 *
 * `VISUAL_KIT_API` is the documentation the visual model gets; keep it in step with the code.
 */

export const VISUAL_KIT_API = `A drawing kit is preloaded as the global \`Sokra\`. Use it for every geometric drawing, plot and
diagram: do not hand-place SVG coordinates. Coordinates are math coordinates: x to the right, y UP.
Angles are in degrees, counterclockwise from the +x axis (0 = right, 90 = up, 180 = left, 270 = down).
Points are {x, y} objects or [x, y] arrays.

- Sokra.stage(target, {xMin, xMax, yMin, yMax}) -> stage. target is an element or CSS selector; the
  stage fills it with an SVG that keeps the aspect ratio, so angles are never distorted. Give the
  container a size with CSS (e.g. flex: 1; min-height: 0).
- stage.clear() removes everything; redraw the whole scene from the current parameters on each change.
- stage.line(a, b, opts), stage.arrow(from, to, opts) (head at \`to\`), stage.ray(origin, angle, length, opts)
  (an arrow from origin in direction angle), stage.point(p, opts), stage.circle(center, r, opts),
  stage.polygon(points, opts), stage.polyline(points, opts), stage.rect(a, b, opts) (a, b opposite corners),
  stage.plot(f, x0, x1, opts) (graph of y = f(x)), stage.axes({ticks: 1, labels: true, x: "x", y: "y"}).
- stage.angleArc(center, fromAngle, toAngle, radius, opts) draws the arc counterclockwise from fromAngle to
  toAngle; use Sokra.between(a, b) to get the pair that spans the smaller angle. opts.label puts a label
  at the middle of the arc, outside it.
- stage.label(p, text, {away, dx, dy, size, color, weight, align}) writes text near p. away: a point or an
  angle; the label is pushed away from it so it never sits on the line it describes.
- stage.labelLine(a, b, text, {at: 0.6, side: "left" | "right", gap}) writes text beside segment a-b,
  offset perpendicular to it.
- Text supports subscripts and superscripts: "θ_i", "η_{t}", "x^2", "e^{-x}".
- opts for shapes: {color, width, dash: true | [6, 4], fill, opacity}. Sizes and gaps are in screen
  pixels (at the default size), independent of the coordinate range.
- Math helpers: Sokra.rad(deg), Sokra.deg(rad), Sokra.polar(r, angle, origin?), Sokra.add(a, b),
  Sokra.sub(a, b), Sokra.scale(a, k), Sokra.len(a), Sokra.angleOf(a) (direction of a vector, degrees),
  Sokra.lerp(a, b, t), Sokra.clamp(v, lo, hi), Sokra.fmt(number, digits) (locale-aware, e.g. "41,8").
- Controls: Sokra.slider(target, {label, min, max, step, value, unit, onInput}) and
  Sokra.buttons(target, [{label, onClick}]) build labelled, keyboard-reachable controls.
- Colors: Sokra.color.ink, muted, line, accent, accentSoft, highlight, surface, raised, and
  Sokra.color.series[0..4] for distinct elements (blue, orange, green, purple, red).`;

export const VISUAL_KIT = `(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var W = 1000;
  var color = {
    ink: "#1A1C19", muted: "#5E6259", line: "#DEDAD0", accent: "#0B6E69", accentSoft: "#D8EEEA",
    highlight: "#8A5A00", surface: "#F7F5F0", raised: "#FFFFFF",
    series: ["#1F5FB4", "#C2410C", "#0B6E69", "#6D28D9", "#B91C1C"]
  };
  var lang = document.documentElement.lang || navigator.language || "en";
  function P(p) { return Array.isArray(p) ? { x: +p[0], y: +p[1] } : { x: +p.x, y: +p.y }; }
  function rad(d) { return d * Math.PI / 180; }
  function deg(r) { return r * 180 / Math.PI; }
  function add(a, b) { a = P(a); b = P(b); return { x: a.x + b.x, y: a.y + b.y }; }
  function sub(a, b) { a = P(a); b = P(b); return { x: a.x - b.x, y: a.y - b.y }; }
  function scale(a, k) { a = P(a); return { x: a.x * k, y: a.y * k }; }
  function len(a) { a = P(a); return Math.hypot(a.x, a.y); }
  function angleOf(a) { a = P(a); var d = deg(Math.atan2(a.y, a.x)); return d < 0 ? d + 360 : d; }
  function polar(r, angle, origin) { var o = origin ? P(origin) : { x: 0, y: 0 }; return { x: o.x + r * Math.cos(rad(angle)), y: o.y + r * Math.sin(rad(angle)) }; }
  function lerp(a, b, t) { a = P(a); b = P(b); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function norm360(d) { d = d % 360; return d < 0 ? d + 360 : d; }
  function between(a, b) { a = norm360(a); b = norm360(b); var ccw = norm360(b - a); return ccw <= 180 ? [a, b] : [b, a]; }
  function fmt(n, digits) { return Number(n).toLocaleString(lang, { maximumFractionDigits: digits == null ? 1 : digits, minimumFractionDigits: digits == null ? 0 : digits }); }
  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function anchorFor(nx) { return nx > 0.3 ? "start" : nx < -0.3 ? "end" : "middle"; }
  function target(t) { return typeof t === "string" ? document.querySelector(t) : t; }
  function richText(node, text) {
    var s = String(text), i = 0, shift = null;
    function push(str, mode) {
      if (!str) return;
      var t = el("tspan", {}, node);
      t.textContent = str;
      if (mode) {
        t.setAttribute("font-size", "70%");
        t.setAttribute("dy", mode === "sub" ? "0.3em" : "-0.45em");
        shift = mode;
      } else if (shift) {
        t.setAttribute("dy", shift === "sub" ? "-0.3em" : "0.45em");
        shift = null;
      }
    }
    var plain = "";
    while (i < s.length) {
      var c = s[i];
      if ((c === "_" || c === "^") && i + 1 < s.length) {
        push(plain, null); plain = "";
        var mode = c === "_" ? "sub" : "sup", part;
        if (s[i + 1] === "{") { var end = s.indexOf("}", i + 2); if (end < 0) end = s.length; part = s.slice(i + 2, end); i = end + 1; }
        else { part = s[i + 1]; i += 2; }
        push(part, mode);
      } else { plain += c; i++; }
    }
    push(plain, null);
  }
  function stage(t, range) {
    var host = target(t);
    var r = range || {};
    var xMin = r.xMin == null ? -1 : r.xMin, xMax = r.xMax == null ? 1 : r.xMax;
    var yMin = r.yMin == null ? -1 : r.yMin, yMax = r.yMax == null ? 1 : r.yMax;
    var k = W / (xMax - xMin);
    var H = (yMax - yMin) * k;
    var pad = 40;
    var svg = el("svg", { viewBox: (-pad) + " " + (-pad) + " " + (W + 2 * pad) + " " + (H + 2 * pad), preserveAspectRatio: "xMidYMid meet", width: "100%", height: "100%", "font-family": "IBM Plex Sans, system-ui, sans-serif", role: "img" });
    svg.style.display = "block";
    var defs = el("defs", {}, svg);
    var layer = el("g", {}, svg);
    host.appendChild(svg);
    var markers = {};
    function S(p) { p = P(p); return { x: (p.x - xMin) * k, y: (yMax - p.y) * k }; }
    function marker(c) {
      if (markers[c]) return markers[c];
      var id = "head" + Object.keys(markers).length;
      var m = el("marker", { id: id, viewBox: "0 0 10 10", refX: "8", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse", markerUnits: "strokeWidth" }, defs);
      el("path", { d: "M0,0 L10,5 L0,10 z", fill: c }, m);
      markers[c] = "url(#" + id + ")";
      return markers[c];
    }
    function stroke(o, fallback) {
      o = o || {};
      var dash = o.dash === true ? "10 7" : Array.isArray(o.dash) ? o.dash.join(" ") : null;
      return { stroke: o.color || fallback || color.ink, "stroke-width": o.width || 3, "stroke-dasharray": dash, fill: o.fill || "none", opacity: o.opacity, "stroke-linecap": "round", "stroke-linejoin": "round" };
    }
    function textNode(p, text, o) {
      o = o || {};
      var q = S(p);
      var t = el("text", { x: q.x + (o.dx || 0), y: q.y + (o.dy || 0), fill: o.color || color.ink, "font-size": o.size || 26, "font-weight": o.weight || 500, "text-anchor": o.align || "middle", "dominant-baseline": "central" }, layer);
      richText(t, text);
      return t;
    }
    var api = {
      svg: svg, toScreen: S,
      clear: function () { while (layer.firstChild) layer.removeChild(layer.firstChild); },
      line: function (a, b, o) { var p = S(a), q = S(b); return el("line", Object.assign({ x1: p.x, y1: p.y, x2: q.x, y2: q.y }, stroke(o)), layer); },
      arrow: function (a, b, o) { var p = S(a), q = S(b), s = stroke(o); s["marker-end"] = marker(s.stroke); return el("line", Object.assign({ x1: p.x, y1: p.y, x2: q.x, y2: q.y }, s), layer); },
      ray: function (origin, angle, length, o) { return api.arrow(origin, polar(length, angle, origin), o); },
      point: function (p, o) { o = o || {}; var q = S(p); return el("circle", { cx: q.x, cy: q.y, r: o.r || 6, fill: o.color || color.ink }, layer); },
      circle: function (c, radius, o) { var q = S(c); return el("circle", Object.assign({ cx: q.x, cy: q.y, r: radius * k }, stroke(o)), layer); },
      polyline: function (pts, o) { return el("polyline", Object.assign({ points: pts.map(function (p) { var q = S(p); return q.x + "," + q.y; }).join(" ") }, stroke(o)), layer); },
      polygon: function (pts, o) { return el("polygon", Object.assign({ points: pts.map(function (p) { var q = S(p); return q.x + "," + q.y; }).join(" ") }, stroke(o)), layer); },
      rect: function (a, b, o) { var p = S(a), q = S(b); return el("rect", Object.assign({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) }, stroke(o)), layer); },
      plot: function (f, x0, x1, o) {
        var pts = [], n = (o && o.steps) || 240;
        for (var i = 0; i <= n; i++) { var x = x0 + (x1 - x0) * i / n, y = f(x); if (isFinite(y)) pts.push({ x: x, y: y }); }
        return api.polyline(pts, o);
      },
      angleArc: function (center, from, to, radius, o) {
        o = o || {};
        var sweep = norm360(to - from);
        var a = polar(radius, from, center), b = polar(radius, from + sweep, center);
        var p = S(a), q = S(b), rr = radius * k;
        var d = "M" + p.x + "," + p.y + " A" + rr + "," + rr + " 0 " + (sweep > 180 ? 1 : 0) + " 0 " + q.x + "," + q.y;
        var path = el("path", Object.assign({ d: d }, stroke(Object.assign({ width: 2.5 }, o))), layer);
        if (o.label) {
          var mid = from + sweep / 2;
          var at = polar(radius, mid, center);
          var q2 = S(at), dir = { x: Math.cos(rad(mid)), y: -Math.sin(rad(mid)) };
          var gap = (o.gap || 22);
          var t = el("text", { x: q2.x + dir.x * gap, y: q2.y + dir.y * gap, fill: o.color || color.ink, "font-size": o.size || 24, "font-weight": 600, "text-anchor": "middle", "dominant-baseline": "central" }, layer);
          richText(t, o.label);
        }
        return path;
      },
      label: function (p, text, o) {
        o = Object.assign({}, o || {});
        if (o.away != null) {
          var angle = typeof o.away === "number" ? o.away + 180 : angleOf(sub(p, o.away));
          var gap = o.gap || 24;
          o.dx = (o.dx || 0) + Math.cos(rad(angle)) * gap;
          o.dy = (o.dy || 0) - Math.sin(rad(angle)) * gap;
          if (!o.align) o.align = anchorFor(Math.cos(rad(angle)));
        }
        return textNode(p, text, o);
      },
      labelLine: function (a, b, text, o) {
        o = Object.assign({ at: 0.6, side: "left", gap: 24 }, o || {});
        var p = lerp(a, b, o.at), dir = sub(b, a), n = o.side === "right" ? { x: dir.y, y: -dir.x } : { x: -dir.y, y: dir.x };
        var l = len(n) || 1;
        o.dx = (o.dx || 0) + n.x / l * o.gap;
        o.dy = (o.dy || 0) - n.y / l * o.gap;
        // Text grows sideways: anchor it on the side facing the line so it cannot run back over it.
        if (!o.align) o.align = anchorFor(n.x / l);
        return textNode(p, text, o);
      },
      axes: function (o) {
        o = o || {};
        var tick = o.ticks || 1, c = color.muted;
        api.arrow([xMin, 0], [xMax, 0], { color: c, width: 2 });
        api.arrow([0, yMin], [0, yMax], { color: c, width: 2 });
        if (o.labels !== false) {
          for (var x = Math.ceil(xMin / tick) * tick; x < xMax; x += tick) if (Math.abs(x) > 1e-9) textNode([x, 0], fmt(x, 0), { dy: 22, size: 18, color: c });
          for (var y = Math.ceil(yMin / tick) * tick; y < yMax; y += tick) if (Math.abs(y) > 1e-9) textNode([0, y], fmt(y, 0), { dx: -20, size: 18, color: c, align: "end" });
        }
        if (o.x) textNode([xMax, 0], o.x, { dx: -10, dy: -24, size: 22, color: c, align: "end" });
        if (o.y) textNode([0, yMax], o.y, { dx: 16, dy: 10, size: 22, color: c, align: "start" });
      }
    };
    return api;
  }
  var uid = 0;
  function slider(t, o) {
    var host = target(t), id = "sokra-slider-" + (++uid);
    var wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;align-items:center;gap:12px;font:500 15px 'IBM Plex Sans',system-ui,sans-serif;color:" + color.ink;
    var label = document.createElement("label"); label.htmlFor = id; richHtml(label, o.label || "");
    var input = document.createElement("input"); input.type = "range"; input.id = id;
    input.min = o.min; input.max = o.max; input.step = o.step || "any"; input.value = o.value;
    input.style.cssText = "flex:1;accent-color:" + color.accent;
    var out = document.createElement("output"); out.htmlFor = id; out.style.cssText = "min-width:4.5em;text-align:right;font-variant-numeric:tabular-nums";
    function update() { var v = +input.value; out.textContent = fmt(v, o.digits == null ? 1 : o.digits) + (o.unit || ""); if (o.onInput) o.onInput(v); }
    input.addEventListener("input", update);
    wrap.appendChild(label); wrap.appendChild(input); wrap.appendChild(out); host.appendChild(wrap);
    update();
    return { input: input, set: function (v) { input.value = v; update(); } };
  }
  function buttons(t, list) {
    var host = target(t), wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
    list.forEach(function (b) {
      var btn = document.createElement("button"); btn.type = "button"; richHtml(btn, b.label);
      btn.style.cssText = "font:500 14px 'IBM Plex Sans',system-ui,sans-serif;padding:6px 12px;border-radius:6px;border:1px solid " + color.line + ";background:" + color.raised + ";color:" + color.ink + ";cursor:pointer";
      btn.addEventListener("click", b.onClick); wrap.appendChild(btn);
    });
    host.appendChild(wrap);
    return wrap;
  }
  function richHtml(node, text) {
    var s = String(text), i = 0, plain = "";
    function flush() { if (plain) { node.appendChild(document.createTextNode(plain)); plain = ""; } }
    while (i < s.length) {
      var c = s[i];
      if ((c === "_" || c === "^") && i + 1 < s.length) {
        flush();
        var part;
        if (s[i + 1] === "{") { var end = s.indexOf("}", i + 2); if (end < 0) end = s.length; part = s.slice(i + 2, end); i = end + 1; }
        else { part = s[i + 1]; i += 2; }
        var e = document.createElement(c === "_" ? "sub" : "sup"); e.textContent = part; node.appendChild(e);
      } else { plain += c; i++; }
    }
    flush();
  }
  window.Sokra = { stage: stage, slider: slider, buttons: buttons, color: color, rad: rad, deg: deg, add: add, sub: sub, scale: scale, len: len, angleOf: angleOf, polar: polar, lerp: lerp, clamp: clamp, between: between, fmt: fmt };
})();`;
