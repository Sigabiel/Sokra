/**
 * Makes the sample material of the demo (src/demo): page images of a lecture script and two slide
 * decks, the PDFs behind them, and where the quoted passages sit on each page.
 *
 *   node scripts/demo-material.mjs
 *
 * Writes public files to src/demo/material/. Run it after changing a page below. Quotes that the
 * sessions highlight are marked with {{…}}.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import katex from "katex";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "src/demo/material");

const font = (pkg, file) =>
  `url(data:font/woff2;base64,${readFileSync(join(dirname(require.resolve(`${pkg}/400.css`)), "files", file)).toString("base64")})`;
const katexCss = readFileSync(require.resolve("katex/dist/katex.min.css"), "utf8").replace(
  /url\(fonts\/([^)]+\.woff2)\)[^;}]*/g,
  (_, file) =>
    `url(data:font/woff2;base64,${readFileSync(join(dirname(require.resolve("katex/dist/katex.min.css")), "fonts", file)).toString("base64")}) format("woff2")`,
);

const CSS = `${katexCss}
@font-face{font-family:Notes;src:${font("@fontsource/source-serif-4", "source-serif-4-latin-400-normal.woff2")}}
@font-face{font-family:Notes;font-weight:600;src:${font("@fontsource/source-serif-4", "source-serif-4-latin-500-normal.woff2")}}
@font-face{font-family:Sans;src:${font("@fontsource/ibm-plex-sans", "ibm-plex-sans-latin-400-normal.woff2")}}
@font-face{font-family:Sans;font-weight:600;src:${font("@fontsource/ibm-plex-sans", "ibm-plex-sans-latin-600-normal.woff2")}}
*{box-sizing:border-box}body{margin:0;background:#fff;color:#1a1c19}
.page{position:relative;overflow:hidden;break-after:page}
.script{width:794px;height:1123px;padding:72px 84px;font:19px/1.6 Notes}
.script h1{font:600 28px/1.25 Notes;margin:0 0 22px}.script h2{font:600 20px/1.3 Notes;margin:26px 0 10px}
.script p{margin:0 0 12px}.script .foot{position:absolute;left:84px;right:84px;bottom:44px;display:flex;justify-content:space-between;color:#777;font-size:13px}
.box{border-left:3px solid #44546a;background:#f4f5f7;padding:12px 16px;margin:14px 0}.box b{display:block;font-weight:600}
.box p:last-child{margin:0}
.slide{width:960px;height:600px;padding:54px 64px;font:23px/1.45 Sans}
.slide h1{font:600 36px/1.2 Sans;margin:0 0 26px;color:#26397c}.slide p{margin:0 0 16px}.slide ul{margin:0;padding-left:26px}.slide li{margin:0 0 12px}
.slide .foot{position:absolute;left:64px;right:64px;bottom:22px;display:flex;justify-content:space-between;color:#888;font-size:14px}
.title{background:#26397c;color:#fff;display:flex;flex-direction:column;justify-content:center}.title h1{color:#fff;font-size:50px}.title .foot{color:#c4cbe6}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:36px;align-items:center}
svg text{font:16px Sans}`;

const curve = (f, x0, x1, X, Y) =>
  Array.from({ length: 81 }, (_, i) => x0 + ((x1 - x0) * i) / 80)
    .map((x) => `${X(x).toFixed(1)},${Y(f(x)).toFixed(1)}`)
    .join(" ");
const X = (x) => 200 + x * 60;
const Y = (y) => 250 - y * 24;
const bowl = (x) => x * x;
/** Gradient descent on x² from x = 2.8 with the given step size, as a zigzag. */
const descent = (eta, steps, color) => {
  const xs = [2.8];
  for (let i = 0; i < steps; i++) xs.push(xs.at(-1) * (1 - 2 * eta));
  const pts = xs.map((x) => [X(x), Y(bowl(x))]);
  return `<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="${color}" stroke-width="2.5"/>${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="${color}"/>`).join("")}`;
};
const parabola = (eta, steps, color, label) =>
  `<svg viewBox="0 0 400 290" width="100%"><polyline points="${curve(bowl, -3, 3, X, Y)}" fill="none" stroke="#9aa0ad" stroke-width="3"/>${descent(eta, steps, color)}<text x="200" y="282" text-anchor="middle">${label}</text></svg>`;

const ellipses = [0.5, 1, 1.6]
  .map(
    (k) =>
      `<ellipse cx="230" cy="120" rx="${110 * k}" ry="${58 * k}" fill="none" stroke="#9aa0ad" stroke-width="2"/>`,
  )
  .join("");

const DOCS = [
  {
    id: "an-notes",
    kind: "script",
    foot: "Analysis II · Lecture notes",
    pages: [
      String.raw`<h1>1 Metric spaces</h1>
<p>To say that points are close to each other, we do not need coordinates. We only need a distance. The following definition keeps exactly the three properties of distance that proofs use.</p>
<div class="box"><b>Definition 1.1 (Metric).</b><p>Let $X$ be a set. A map $d\colon X\times X\to[0,\infty)$ is a <i>metric</i> if for all $x,y,z\in X$</p>
<p>(i) $d(x,y)=0$ if and only if $x=y$,<br>(ii) $d(x,y)=d(y,x)$,<br>(iii) $d(x,z)\le d(x,y)+d(y,z)$ (triangle inequality).</p></div>
<p><b>Examples.</b> On $\mathbb{R}^n$ the Euclidean distance</p>$$d(x,y)=\sqrt{\sum_{i=1}^n (x_i-y_i)^2}$$
<p>is a metric. On any set, the <i>discrete metric</i> is $d(x,y)=0$ for $x=y$ and $d(x,y)=1$ otherwise.</p>
<div class="box"><b>Definition 1.2 (Open ball).</b><p>For $x\in X$ and $r>0$ let $B_r(x)=\{\,y\in X: d(x,y)&lt;r\,\}$.</p></div>
<p>A set $U\subseteq X$ is <i>open</i> if around each of its points there is an open ball that lies in $U$. In the discrete metric every set is open: the ball $B_{1/2}(x)$ contains only $x$ itself.</p>
<p><b>Exercise.</b> Draw $B_1(0)\subset\mathbb{R}^2$ for the metric $d(x,y)=\max_i|x_i-y_i|$.</p>`,
      String.raw`<h2 style="margin-top:0">1.2 Cauchy sequences and completeness</h2>
<div class="box"><b>Definition 1.3 (Cauchy sequence).</b><p>A sequence $(x_n)$ in $X$ is a <i>Cauchy sequence</i> if for every $\varepsilon>0$ there is an $N$ such that $d(x_n,x_m)&lt;\varepsilon$ for all $n,m\ge N$.</p></div>
<p>The definition does not mention a limit. Every convergent sequence is Cauchy, but not the other way round: in $\mathbb{Q}$ the sequence $1,\ 1.4,\ 1.41,\ 1.414,\dots$ is a Cauchy sequence {{without a limit in the space}}, because $\sqrt2\notin\mathbb{Q}$.</p>
<div class="box"><b>Definition 1.4 (Completeness).</b><p>A metric space is <i>complete</i> if every Cauchy sequence in it converges.</p></div>
<p>$\mathbb{R}^n$ is complete. So is every closed subset of a complete space.</p>
<div class="box"><b>Theorem 1.5 (Banach fixed-point theorem).</b><p>Let $X\ne\emptyset$ be complete and $f\colon X\to X$ a contraction, i.e. $d(f(x),f(y))\le q\,d(x,y)$ with a fixed $q&lt;1$. Then $f$ has exactly one fixed point $x^*$, and $x_{n+1}=f(x_n)$ converges to it from every start $x_0$.</p></div>
<p><b>Proof idea.</b> The steps shrink at least like a geometric series:</p>$$d(x_{n+1},x_n)\le q^n\,d(x_1,x_0).$$
<p>So $(x_n)$ is a Cauchy sequence. Completeness gives the limit $x^*$, and since $f$ is continuous, $f(x^*)=x^*$. Two fixed points would have distance $d\le q\,d$, hence $d=0$. $\square$</p>`,
      String.raw`<h1>2 Differentiation in $\mathbb{R}^n$</h1><h2>2.1 Partial derivatives</h2>
<p>Fix all variables but one and differentiate as in Analysis I.</p>
<div class="box"><b>Definition 2.1.</b><p>For $f\colon U\subseteq\mathbb{R}^n\to\mathbb{R}$ the <i>partial derivative</i> in $x_i$ is</p>$$\partial_i f(x)=\lim_{h\to0}\frac{f(x+he_i)-f(x)}{h}.$$</div>
<p><b>Example.</b> For $f(x,y)=x^2y$ we get $\partial_x f=2xy$ and $\partial_y f=x^2$.</p>
<p><b>Warning.</b> Partial derivatives only look along the axes. A function can have all of them at a point and still not be continuous there:</p>
$$f(x,y)=\frac{xy}{x^2+y^2},\qquad f(0,0)=0.$$
<div class="box"><b>Theorem 2.2 (Schwarz).</b><p>If the second partial derivatives of $f$ exist and are continuous, then</p>$$\partial_i\partial_j f=\partial_j\partial_i f.$$</div>
<p>So for $f\in C^2$ the order of differentiation does not matter. We will use this for the Hessian matrix in 2.4.</p>`,
      `${String.raw`<h2 style="margin-top:0">2.2 The gradient</h2>
<div class="box"><b>Definition 2.3 (Gradient).</b><p>For a differentiable $f\colon U\subseteq\mathbb{R}^n\to\mathbb{R}$ let</p>$$\nabla f(x)=\big(\partial_1 f(x),\dots,\partial_n f(x)\big).$$</div>
<p>The slope of $f$ in a direction $v$ with $\lVert v\rVert=1$ is the <i>directional derivative</i></p>$$D_vf(x)=\langle\nabla f(x),v\rangle.$$
<div class="box"><b>Theorem 2.4.</b><p>Let $\nabla f(x)\neq0$. {{The gradient points in the direction of steepest ascent}}, and the slope in this direction is $\lVert\nabla f(x)\rVert$. It is perpendicular to the level set $\{f=f(x)\}$.</p></div>`}
<svg viewBox="0 0 460 240" width="430" style="display:block;margin:14px auto">${ellipses}<circle cx="308" cy="79" r="5" fill="#1a1c19"/><path d="M308 79 L348 18" stroke="#b3261e" stroke-width="3"/><path d="M352 11 l-12 6 l9 6 z" fill="#b3261e"/><text x="358" y="32" fill="#b3261e">∇f(x)</text><text x="292" y="98">x</text><text x="230" y="236" text-anchor="middle" fill="#666">level sets of f</text></svg>
<p><b>Example.</b> For $f(x,y)=x^2+y^2$ the gradient is $(2x,2y)$. It points away from the origin, and the level sets are circles.</p>`,
      String.raw`<h2 style="margin-top:0">2.3 Jacobian matrix and chain rule</h2>
<p>A function $f\colon\mathbb{R}^n\to\mathbb{R}^m$ has $m$ outputs, and each one has a gradient. Written below each other, they form a matrix.</p>
<div class="box"><b>Definition 2.5 (Jacobian matrix).</b>$$Df(x)=\begin{pmatrix}\partial_1f_1(x)&\cdots&\partial_nf_1(x)\\\vdots&&\vdots\\\partial_1f_m(x)&\cdots&\partial_nf_m(x)\end{pmatrix}\in\mathbb{R}^{m\times n}$$</div>
<p>It is the best linear approximation: $f(x+h)=f(x)+Df(x)\,h+o(\lVert h\rVert)$.</p>
<div class="box"><b>Theorem 2.6 (Chain rule).</b><p>If $f$ is differentiable at $x$ and $g$ at $f(x)$, then</p>$$D(g\circ f)(x)=Dg(f(x))\cdot Df(x).$$</div>
<p>The derivative of a composition is the product of the matrices, in the order in which the functions are written.</p>
<p><b>Example.</b> Polar coordinates $f(r,\varphi)=(r\cos\varphi,\,r\sin\varphi)$ have</p>$$Df(r,\varphi)=\begin{pmatrix}\cos\varphi&-r\sin\varphi\\\sin\varphi&r\cos\varphi\end{pmatrix},\qquad\det Df=r.$$`,
      String.raw`<h2 style="margin-top:0">2.4 Local extrema</h2>
<div class="box"><b>Theorem 2.7.</b><p>If $f$ has a local extremum at an interior point $x_0$ and is differentiable there, then $\nabla f(x_0)=0$. Such a point is called a <i>critical point</i>.</p></div>
<p>The converse is false: $f(x,y)=x^2-y^2$ has a critical point at the origin, but it rises along one axis and falls along the other. This is a <i>saddle point</i>.</p>
<div class="box"><b>Definition 2.8 (Hessian matrix).</b>$$H_f(x)=\big(\partial_i\partial_jf(x)\big)_{i,j=1,\dots,n}$$</div>
<p>By Schwarz's theorem $H_f$ is symmetric for $f\in C^2$, so its eigenvalues are real.</p>
<div class="box"><b>Theorem 2.9.</b><p>Let $f\in C^2$ and $\nabla f(x_0)=0$. If $H_f(x_0)$ is</p><p>positive definite, then $x_0$ is a strict local minimum,<br>negative definite, then $x_0$ is a strict local maximum,<br>indefinite, then $x_0$ is a saddle point.</p></div>
<p>If the matrix is only semidefinite, the theorem says nothing. Compare $x^4+y^4$ and $x^4-y^4$ at the origin.</p>`,
      String.raw`<h1>3 Inverse and implicit functions</h1>
<p>Both theorems of this chapter say the same thing: if the linear approximation can be solved, then so can the function, near the point.</p>
<div class="box"><b>Theorem 3.1 (Inverse function theorem).</b><p>Let $f\colon U\subseteq\mathbb{R}^n\to\mathbb{R}^n$ be $C^1$ and $Df(x_0)$ invertible. Then $f$ is bijective between neighborhoods of $x_0$ and $f(x_0)$, the inverse is $C^1$, and</p>$$D(f^{-1})(f(x_0))=Df(x_0)^{-1}.$$</div>
<p>The proof turns $f(x)=y$ into a fixed-point problem and applies Theorem 1.5.</p>
<div class="box"><b>Theorem 3.2 (Implicit function theorem).</b><p>Let $F\colon\mathbb{R}^n\times\mathbb{R}^m\to\mathbb{R}^m$ be $C^1$, $F(a,b)=0$ and $\partial_yF(a,b)$ invertible. Then near $(a,b)$ the equation $F(x,y)=0$ holds exactly for $y=g(x)$ with a $C^1$ function $g$.</p></div>
<p><b>Example.</b> On the circle $F(x,y)=x^2+y^2-1=0$ we have $\partial_yF=2y$. Away from $y=0$ we can solve for $y$. At $(\pm1,0)$ we cannot: the circle has a vertical tangent there.</p>`,
    ],
  },
  {
    id: "ml-lecture-4",
    kind: "slide",
    foot: "Machine Learning · Lecture 4",
    pages: [
      `!<h1>Optimization</h1><p>Machine Learning, Lecture 4</p><p style="font-size:20px;opacity:.85">After this lecture you can explain gradient descent, choose a step size, and say what SGD and momentum change.</p>`,
      `${String.raw`<h1>The loss as a landscape</h1><div class="cols"><div><p>Every choice of weights $\theta$ has a loss:</p>$$L(\theta)=\frac1N\sum_{i=1}^N\ell\big(f_\theta(x_i),y_i\big)$$<p>Training means finding a low point.</p></div>`}<svg viewBox="0 0 400 290" width="100%"><polyline points="${curve((x) => 4 + 2.2 * Math.sin(1.7 * x) + 0.35 * x * x, -3, 3, X, Y)}" fill="none" stroke="#26397c" stroke-width="4"/><text x="200" y="282" text-anchor="middle">all possible weights</text></svg></div>`,
      String.raw`<h1>Which way is down?</h1><p>The <b>gradient</b> collects the slopes in all directions:</p>$$\nabla L(\theta)=\left(\frac{\partial L}{\partial\theta_1},\dots,\frac{\partial L}{\partial\theta_n}\right)$$<ul><li>It points uphill, where the loss grows fastest.</li><li>So $-\nabla L(\theta)$ is the direction in which it falls fastest.</li><li>At the bottom of a valley it is zero.</li></ul>`,
      String.raw`<h1>Gradient descent</h1><p>Take a small step downhill, look around, repeat.</p>$$\theta_{t+1}=\theta_t-\eta\,\nabla L(\theta_t)$$<ul><li>$\eta>0$ is the <b>step size</b> (or learning rate).</li><li>Stop when the loss no longer falls.</li><li>It finds <i>a</i> valley, not always the deepest one.</li></ul>`,
      `<h1>Choosing the step size</h1><div class="cols">${parabola(0.06, 7, "#1b7f5c", "η too small: slow")}${parabola(0.93, 6, "#c2410c", "η too large: back and forth")}</div><p style="margin-top:14px">Too small: training takes forever. Too large: {{the steps overshoot the minimum}} and can diverge.</p>`,
      String.raw`<h1>Stochastic gradient descent</h1><p>The full gradient looks at every example before every step. Instead, take a small random <b>batch</b> $B$:</p>$$\nabla L(\theta)\approx\frac1{|B|}\sum_{i\in B}\nabla\ell_i(\theta)$$<ul><li>Noisy, but right on average.</li><li>Many cheap steps beat a few exact ones.</li></ul>`,
      String.raw`<h1>Momentum</h1><p>In a narrow valley, plain gradient descent zigzags. Average the past gradients:</p>$$v_{t+1}=\beta v_t+\nabla L(\theta_t),\qquad\theta_{t+1}=\theta_t-\eta\,v_{t+1}$$<ul><li>Steps across the valley cancel out.</li><li>Steps along the valley add up.</li><li>Common choice: $\beta=0.9$.</li></ul>`,
    ],
  },
  {
    id: "ml-lecture-5",
    kind: "slide",
    foot: "Machine Learning · Lecture 5",
    pages: [
      `!<h1>Backpropagation</h1><p>Machine Learning, Lecture 5</p><p style="font-size:20px;opacity:.85">How a network gets the derivative of the loss for every single weight.</p>`,
      String.raw`<h1>One neuron, one nonlinearity</h1>$$a=\sigma(Wx+b)$$<ul><li>$W$ and $b$ are learned, $\sigma$ is the <b>activation function</b>.</li><li>Without $\sigma$, two layers are one: $W_2(W_1x)=(W_2W_1)x$.</li><li>Most common: $\mathrm{ReLU}(z)=\max(0,z)$.</li></ul>`,
      `<h1>The computational graph</h1><p>Break the calculation into small operations. For $L=(wx+b-y)^2$:</p><svg viewBox="0 0 820 200" width="100%"><g fill="#eef1fb" stroke="#26397c" stroke-width="2.5"><circle cx="230" cy="60" r="32"/><circle cx="420" cy="60" r="32"/><circle cx="610" cy="60" r="32"/><circle cx="770" cy="60" r="32"/></g><g stroke="#1a1c19" stroke-width="2.5"><path d="M70 30L196 54M70 96L198 68M262 60H386M452 60H576M642 60H736M420 160V94M610 160V94"/></g><g text-anchor="middle" style="font-size:22px"><text x="52" y="36">w</text><text x="52" y="102">x</text><text x="230" y="67">×</text><text x="420" y="67">+</text><text x="610" y="67">−</text><text x="770" y="67">( )²</text><text x="420" y="184">b</text><text x="610" y="184">y</text></g></svg><p>Forward pass: compute the values from left to right.</p>`,
      String.raw`<h1>The chain rule on a graph</h1><p>Along one path, the local derivatives <b>multiply</b>:</p>$$\frac{\partial L}{\partial w}=\frac{\partial L}{\partial s}\cdot\frac{\partial s}{\partial p}\cdot\frac{\partial p}{\partial w}$$<p>If a value is used in several places, the paths <b>add up</b>.</p>`,
      String.raw`<h1>Backpropagation</h1><ul><li>Run the forward pass and keep the values.</li><li>Start at the loss with $\partial L/\partial L=1$.</li><li>Going backward, each node {{multiplies what comes in by its local derivative}} and passes it on.</li></ul><p style="margin-top:22px">One backward pass gives the derivative for <b>every</b> weight, at about the cost of the forward pass.</p>`,
    ],
  },
];

const math = (html) =>
  html
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => katex.renderToString(decode(m), { displayMode: true }))
    .replace(/\$([^$]+?)\$/g, (_, m) => katex.renderToString(decode(m)))
    .replace(/\{\{(.+?)\}\}/g, '<span data-quote="$1">$1</span>');
const decode = (m) => m.replace(/&lt;/g, "<");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const highlights = {};
for (const doc of DOCS) {
  const slide = doc.kind === "slide";
  const width = slide ? 960 : 794;
  const height = slide ? 600 : 1123;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1.6 });
  const body = doc.pages
    .map((raw, i) => {
      const title = raw.startsWith("!");
      return `<div class="page ${doc.kind}${title ? " title" : ""}">${math(title ? raw.slice(1) : raw)}<div class="foot"><span>${doc.foot}</span><span>${i + 1}</span></div></div>`;
    })
    .join("");
  await page.setContent(
    `<!doctype html><html lang="en"><title>${doc.foot}</title><style>${CSS}</style>${body}</html>`,
  );
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: join(out, `${doc.id}.pdf`),
    width: `${width}px`,
    height: `${height}px`,
    printBackground: true,
  });
  const pages = await page.locator(".page").all();
  for (const [i, el] of pages.entries()) {
    const overflow = await el.evaluate((n) => n.scrollHeight - n.clientHeight);
    if (overflow > 0) console.warn(`${doc.id} page ${i + 1} overflows by ${overflow}px`);
    // Rectangles in fractions of the page, one per line of the quote.
    for (const [quote, rects] of await el.evaluate((n) => {
      const box = n.getBoundingClientRect();
      return [...n.querySelectorAll("[data-quote]")].map((q) => [
        q.dataset.quote,
        [...q.getClientRects()].map((r) => ({
          x: +((r.x - box.x) / box.width).toFixed(4),
          y: +((r.y - box.y) / box.height).toFixed(4),
          w: +(r.width / box.width).toFixed(4),
          h: +(r.height / box.height).toFixed(4),
        })),
      ]);
    }))
      highlights[`${doc.id}:${i + 1}:${quote}`] = rects;
    const png = (await el.screenshot()).toString("base64");
    const webp = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), {
        width: img.width,
        height: img.height,
      });
      canvas.getContext("2d").drawImage(img, 0, 0);
      return canvas.toDataURL("image/webp", 0.85).split(",")[1];
    }, png);
    writeFileSync(join(out, `${doc.id}-${i + 1}.webp`), Buffer.from(webp, "base64"));
  }
  await page.close();
}
await browser.close();
writeFileSync(join(out, "highlights.json"), `${JSON.stringify(highlights, null, 2)}\n`);
