import type { DemoConcept, DemoMatch, DemoModule, DemoRelation } from "./types.ts";

export const MODULES: DemoModule[] = [
  {
    id: "analysis-2",
    name: "Analysis II",
    semester: "current",
    lecturer: "Prof. Kessler",
    examIn: 41,
    kind: "material",
    outline: [
      {
        id: "an-metric",
        title: "Metric spaces",
        terms: [
          { concept: "metric", goal: "long_term" },
          { concept: "open-ball", goal: "until_exam" },
          { concept: "cauchy-sequence", goal: "long_term" },
          { concept: "completeness", goal: "until_exam", examHint: true },
          { concept: "banach", goal: "until_exam", examHint: true },
        ],
      },
      {
        id: "an-diff",
        title: "Differentiation in ℝⁿ",
        children: [
          {
            id: "an-partial",
            title: "Partial derivatives",
            terms: [
              { concept: "partial-derivative", goal: "long_term" },
              { concept: "schwarz", goal: "reference" },
            ],
          },
          {
            id: "an-gradient",
            title: "The gradient",
            terms: [
              { concept: "gradient", goal: "long_term", examHint: true },
              { concept: "directional-derivative", goal: "until_exam" },
            ],
          },
          {
            id: "an-jacobian",
            title: "Jacobian and chain rule",
            terms: [
              { concept: "jacobian", goal: "until_exam", examHint: true },
              { concept: "chain-rule", goal: "long_term" },
            ],
          },
          {
            id: "an-extrema",
            title: "Local extrema",
            terms: [
              { concept: "critical-point", goal: "until_exam", state: "not_covered" },
              { concept: "hessian", goal: "long_term", examHint: true, state: "not_covered" },
            ],
          },
        ],
      },
      {
        id: "an-implicit",
        title: "Implicit functions",
        terms: [
          { concept: "inverse-function", goal: null, state: "not_covered" },
          { concept: "implicit-function", goal: null, examHint: true, state: "not_covered" },
        ],
      },
    ],
  },
  {
    id: "machine-learning",
    name: "Machine Learning",
    semester: "current",
    lecturer: "Prof. Okafor",
    examIn: 55,
    kind: "material",
    outline: [
      {
        id: "ml-supervised",
        title: "Learning from examples",
        terms: [
          { concept: "loss", goal: "long_term" },
          { concept: "overfitting", goal: "long_term", examHint: true },
          { concept: "regularization", goal: "until_exam" },
        ],
      },
      {
        id: "ml-optimization",
        title: "Optimization",
        terms: [
          { concept: "gradient", goal: "long_term" },
          { concept: "gradient-descent", goal: "long_term", examHint: true },
          { concept: "step-size", goal: "long_term" },
          { concept: "sgd", goal: "until_exam", examHint: true },
          { concept: "momentum", goal: "until_exam" },
        ],
      },
      {
        id: "ml-backprop",
        title: "Backpropagation",
        terms: [
          { concept: "activation", goal: "until_exam" },
          { concept: "computational-graph", goal: "until_exam" },
          { concept: "chain-rule", goal: "long_term" },
          { concept: "backpropagation", goal: "long_term", examHint: true },
        ],
      },
    ],
  },
  {
    id: "containers",
    name: "Containers from the ground up",
    semester: null,
    lecturer: null,
    examIn: null,
    kind: "research",
    outline: [
      {
        id: "co-linux",
        title: "What Linux provides",
        terms: [
          { concept: "process", goal: "long_term", state: "known" },
          { concept: "namespace", goal: "long_term" },
          { concept: "cgroup", goal: "long_term" },
        ],
      },
      {
        id: "co-images",
        title: "Images",
        terms: [
          { concept: "container-image", goal: "long_term" },
          { concept: "image-layer", goal: "long_term", state: "not_covered" },
          { concept: "dockerfile", goal: "long_term", state: "not_covered" },
          { concept: "build-cache", goal: "long_term", state: "not_covered" },
        ],
      },
      {
        id: "co-data",
        title: "Data and networking",
        terms: [
          { concept: "volume", goal: "long_term", state: "not_covered" },
          { concept: "bridge-network", goal: "long_term", state: "not_covered" },
          { concept: "port-publishing", goal: "long_term", state: "not_covered" },
        ],
      },
      {
        id: "co-compose",
        title: "Several services together",
        terms: [
          { concept: "compose-file", goal: "long_term", state: "not_covered" },
          { concept: "health-check", goal: "long_term", state: "not_covered" },
        ],
      },
    ],
  },
  {
    id: "memory",
    name: "How memory works",
    semester: null,
    lecturer: null,
    examIn: null,
    kind: "research",
    outline: [],
  },
  {
    id: "linear-algebra",
    name: "Linear Algebra I",
    semester: "previous",
    lecturer: "Prof. Lindqvist",
    examIn: -140,
    archived: true,
    kind: "material",
    outline: [
      {
        id: "la-eigen",
        title: "Eigenvalues",
        terms: [
          { concept: "eigenvalue", goal: "long_term" },
          { concept: "positive-definite", goal: "long_term" },
        ],
      },
    ],
  },
];

const AN = "analysis-2";
const ML = "machine-learning";
const CO = "containers";
const LA = "linear-algebra";

export const CONCEPTS: DemoConcept[] = [
  // ---------- Analysis II ----------
  {
    id: "metric",
    name: "Metric",
    aliases: ["Distance function"],
    short:
      "A function $d$ that gives the distance between two points: never negative, zero only for equal points, symmetric, and with the triangle inequality.",
    contexts: [
      {
        module: AN,
        definition:
          "A map $d\\colon X \\times X \\to [0,\\infty)$ with $d(x,y)=0 \\iff x=y$, $d(x,y)=d(y,x)$ and $d(x,z) \\le d(x,y)+d(y,z)$.",
        notation: "$d(x,y)$",
        examples: ["Euclidean distance on $\\mathbb{R}^n$", "Discrete metric: $0$ if $x=y$, else $1$"],
        sources: ["an-s1"],
      },
    ],
  },
  {
    id: "open-ball",
    name: "Open ball",
    short: "All points whose distance to a center $x$ is less than a radius $r$.",
    contexts: [
      {
        module: AN,
        definition: "$B_r(x) = \\{\\, y \\in X : d(x,y) < r \\,\\}$. Open sets are unions of open balls.",
        notation: "$B_r(x)$",
        sources: ["an-s1"],
      },
    ],
  },
  {
    id: "cauchy-sequence",
    name: "Cauchy sequence",
    short: "A sequence whose terms get arbitrarily close to each other, without mentioning a limit.",
    contexts: [
      {
        module: AN,
        definition:
          "$(x_n)$ is Cauchy if for every $\\varepsilon > 0$ there is an $N$ with $d(x_n, x_m) < \\varepsilon$ for all $n, m \\ge N$.",
        examples: [
          "Decimal approximations of $\\sqrt{2}$: Cauchy in $\\mathbb{Q}$, but without a limit there",
        ],
        sources: ["an-s2"],
      },
    ],
  },
  {
    id: "completeness",
    name: "Completeness",
    aliases: ["Complete metric space"],
    short: "A metric space is complete if every Cauchy sequence in it has a limit in it.",
    contexts: [
      {
        module: AN,
        definition: "$(X,d)$ is complete if every Cauchy sequence converges to a point of $X$.",
        examples: ["$\\mathbb{R}^n$ is complete, $\\mathbb{Q}$ is not"],
        sources: ["an-s2"],
      },
    ],
  },
  {
    id: "banach",
    name: "Banach fixed-point theorem",
    aliases: ["Contraction mapping theorem"],
    short: "A contraction on a complete, non-empty metric space has exactly one fixed point.",
    contexts: [
      {
        module: AN,
        definition:
          "If $X \\neq \\emptyset$ is complete and $d(f(x),f(y)) \\le q\\, d(x,y)$ with $q < 1$, then $f$ has exactly one fixed point, and $x_{n+1} = f(x_n)$ converges to it from any start.",
        sources: ["an-s2"],
      },
    ],
  },
  {
    id: "partial-derivative",
    name: "Partial derivative",
    short: "The derivative of a function of several variables in one variable while the others stay fixed.",
    contexts: [
      {
        module: AN,
        definition: "$\\partial_i f(x) = \\lim_{h \\to 0} \\frac{f(x + h e_i) - f(x)}{h}$",
        notation: "$\\partial_i f$, $\\frac{\\partial f}{\\partial x_i}$",
        examples: ["$f(x,y) = x^2 y$: $\\partial_x f = 2xy$, $\\partial_y f = x^2$"],
        sources: ["an-s3"],
      },
    ],
  },
  {
    id: "schwarz",
    name: "Schwarz's theorem",
    aliases: ["Symmetry of second derivatives", "Clairaut's theorem"],
    short: "If the second partial derivatives are continuous, their order does not matter.",
    contexts: [
      {
        module: AN,
        definition: "For $f \\in C^2$: $\\partial_i \\partial_j f = \\partial_j \\partial_i f$.",
        sources: ["an-s3"],
      },
    ],
  },
  {
    id: "gradient",
    name: "Gradient",
    aliases: ["∇f", "Gradient vector"],
    short:
      "The vector of all partial derivatives of a scalar function. It points in the direction of steepest ascent.",
    contexts: [
      {
        module: AN,
        definition:
          "$\\nabla f(x) = (\\partial_1 f(x), \\dots, \\partial_n f(x))$. It is perpendicular to the level set through $x$ and points in the direction of steepest ascent.",
        notation: "$\\nabla f$",
        examples: ["$f(x,y) = x^2 + y^2$: $\\nabla f = (2x, 2y)$, pointing away from the origin"],
        sources: ["an-s4"],
      },
      {
        module: ML,
        definition:
          "The derivative of the loss with respect to all weights, $\\nabla L(\\theta)$. Its negative is the direction in which the loss falls fastest.",
        notation: "$\\nabla L(\\theta)$",
        sources: ["ml4-s3"],
      },
    ],
  },
  {
    id: "directional-derivative",
    name: "Directional derivative",
    short: "The slope of a function at a point when walking in a given direction.",
    contexts: [
      {
        module: AN,
        definition:
          "For differentiable $f$ and $\\lVert v \\rVert = 1$: $D_v f(x) = \\langle \\nabla f(x), v \\rangle$.",
        notation: "$D_v f$",
        sources: ["an-s4"],
      },
    ],
  },
  {
    id: "jacobian",
    name: "Jacobian matrix",
    aliases: ["Jacobian", "Df"],
    short: "The matrix of all first partial derivatives of a vector-valued function.",
    contexts: [
      {
        module: AN,
        definition:
          "For $f\\colon \\mathbb{R}^n \\to \\mathbb{R}^m$: $(Df(x))_{ij} = \\partial_j f_i(x)$, an $m \\times n$ matrix. Row $i$ is the gradient of $f_i$.",
        notation: "$Df(x)$, $J_f(x)$",
        sources: ["an-s5"],
      },
    ],
  },
  {
    id: "chain-rule",
    name: "Chain rule",
    short: "The derivative of a composition is the product of the derivatives.",
    contexts: [
      {
        module: AN,
        definition: "$D(g \\circ f)(x) = Dg(f(x)) \\cdot Df(x)$, a product of Jacobian matrices.",
        sources: ["an-s5"],
      },
      {
        module: ML,
        definition:
          "Along a path in the computational graph the local derivatives multiply; over several paths the products add up.",
        sources: ["ml5-s4"],
      },
    ],
  },
  {
    id: "critical-point",
    name: "Critical point",
    aliases: ["Stationary point"],
    short: "A point where the gradient is zero: a candidate for a minimum, a maximum or a saddle.",
    contexts: [
      {
        module: AN,
        definition:
          "$x_0$ with $\\nabla f(x_0) = 0$. Necessary for a local extremum in the interior, not sufficient.",
        examples: ["$f(x,y) = x^2 - y^2$ has a critical point at the origin that is a saddle"],
        sources: ["an-s6"],
      },
    ],
  },
  {
    id: "hessian",
    name: "Hessian matrix",
    aliases: ["Hessian"],
    short: "The matrix of second partial derivatives. It describes how a function curves.",
    contexts: [
      {
        module: AN,
        definition:
          "$(H_f(x))_{ij} = \\partial_i \\partial_j f(x)$. At a critical point: positive definite means a strict local minimum, negative definite a maximum, indefinite a saddle.",
        notation: "$H_f(x)$",
        sources: ["an-s6"],
      },
    ],
  },
  {
    id: "inverse-function",
    name: "Inverse function theorem",
    short: "Where the Jacobian matrix is invertible, the function has a differentiable inverse nearby.",
    contexts: [
      {
        module: AN,
        definition:
          "If $f \\in C^1$ and $Df(x_0)$ is invertible, then $f$ is locally invertible at $x_0$ with $D(f^{-1})(f(x_0)) = Df(x_0)^{-1}$.",
        sources: ["an-s7"],
      },
    ],
  },
  {
    id: "implicit-function",
    name: "Implicit function theorem",
    short: "Says when an equation $F(x,y)=0$ can be solved for $y$ near a point.",
    contexts: [
      {
        module: AN,
        definition:
          "If $F(a,b) = 0$ and $\\partial_y F(a,b)$ is invertible, then near $(a,b)$ the solutions of $F(x,y)=0$ are exactly the graph of a differentiable function $y = g(x)$.",
        sources: ["an-s7"],
      },
    ],
  },
  // ---------- Machine Learning ----------
  {
    id: "loss",
    name: "Loss function",
    aliases: ["Cost function", "Objective"],
    short: "A number that says how wrong a model's predictions are. Training makes it small.",
    contexts: [
      {
        module: ML,
        definition:
          "$L(\\theta) = \\frac{1}{N} \\sum_{i=1}^{N} \\ell(f_\\theta(x_i), y_i)$, the average error over the training examples.",
        notation: "$L(\\theta)$",
        examples: ["Squared error $(\\hat y - y)^2$", "Cross-entropy for classification"],
        sources: ["ml4-s2"],
      },
    ],
  },
  {
    id: "overfitting",
    name: "Overfitting",
    short: "The model fits the training data, noise included, and does worse on new data.",
    contexts: [
      {
        module: ML,
        definition: "Training error keeps falling while the error on held-out data rises again.",
        sources: [
          {
            section: "web-overfit-1",
            quote:
              "The training error keeps falling while the error on data the model has not seen starts to rise.",
          },
        ],
      },
    ],
  },
  {
    id: "regularization",
    name: "Regularization",
    aliases: ["Weight decay"],
    short: "Anything that keeps a model simpler than the data would allow, to reduce overfitting.",
    contexts: [
      {
        module: ML,
        definition:
          "For example an extra term in the loss: $L(\\theta) + \\lambda \\lVert \\theta \\rVert^2$ punishes large weights.",
        notation: "$\\lambda$",
        sources: ["web-overfit-1"],
      },
    ],
  },
  {
    id: "gradient-descent",
    name: "Gradient descent",
    short: "Walk downhill: repeatedly step against the gradient until the loss stops falling.",
    contexts: [
      {
        module: ML,
        definition:
          "$\\theta_{t+1} = \\theta_t - \\eta\\, \\nabla L(\\theta_t)$, repeated until the loss stops falling.",
        examples: ["$L(\\theta) = \\theta^2$, $\\eta = 0.1$: every step multiplies $\\theta$ by $0.8$"],
        sources: ["ml4-s4"],
      },
    ],
  },
  {
    id: "step-size",
    name: "Step size",
    aliases: ["Learning rate", "η"],
    short: "How far one step of gradient descent goes. Too small is slow, too large overshoots.",
    contexts: [
      {
        module: ML,
        definition:
          "The factor $\\eta > 0$ in front of the gradient. On a parabola with curvature $a$, gradient descent converges only for $\\eta < 2/a$.",
        notation: "$\\eta$",
        sources: ["ml4-s5"],
      },
    ],
  },
  {
    id: "sgd",
    name: "Stochastic gradient descent",
    aliases: ["SGD", "Mini-batch gradient descent"],
    short: "Gradient descent that estimates the gradient from a small random batch instead of all the data.",
    contexts: [
      {
        module: ML,
        definition:
          "Uses $\\frac{1}{|B|}\\sum_{i \\in B} \\nabla \\ell_i(\\theta)$ for a random batch $B$: noisy, but right on average and far cheaper per step.",
        sources: ["ml4-s6"],
      },
    ],
  },
  {
    id: "momentum",
    name: "Momentum",
    short: "Averages past gradients, so steps speed up along steady directions and zigzags cancel out.",
    contexts: [
      {
        module: ML,
        definition:
          "$v_{t+1} = \\beta v_t + \\nabla L(\\theta_t)$ and $\\theta_{t+1} = \\theta_t - \\eta v_{t+1}$, often with $\\beta = 0.9$.",
        notation: "$\\beta$",
        sources: ["ml4-s7"],
      },
    ],
  },
  {
    id: "activation",
    name: "Activation function",
    aliases: ["Nonlinearity"],
    short: "The nonlinear function after each layer. Without it, a deep network is just one linear map.",
    contexts: [
      {
        module: ML,
        definition: "Applied to each entry of $z = Wx + b$, for example $\\mathrm{ReLU}(z) = \\max(0, z)$.",
        notation: "$\\sigma(z)$",
        sources: ["ml5-s2"],
      },
    ],
  },
  {
    id: "computational-graph",
    name: "Computational graph",
    short: "A calculation drawn as a graph: nodes are operations, edges carry values.",
    contexts: [
      {
        module: ML,
        definition:
          "The forward pass computes values along the edges; the backward pass sends derivatives the other way.",
        sources: ["ml5-s3"],
      },
    ],
  },
  {
    id: "backpropagation",
    name: "Backpropagation",
    aliases: ["Backprop"],
    short: "Computes the gradient of the loss for all weights in one backward pass, by the chain rule.",
    contexts: [
      {
        module: ML,
        definition:
          "Start with $\\partial L / \\partial L = 1$ at the output. Each node multiplies what comes in by its local derivative and passes it on.",
        sources: ["ml5-s5"],
      },
    ],
  },
  // ---------- Containers ----------
  {
    id: "process",
    name: "Process",
    short: "A running program with its own memory and process ID.",
    contexts: [
      { module: CO, definition: "What a container is in the end: one or more ordinary Linux processes." },
    ],
  },
  {
    id: "namespace",
    name: "Namespace",
    aliases: ["Linux namespace"],
    short:
      "A kernel feature that gives a process its own view of a resource, such as process IDs or the network.",
    contexts: [
      {
        module: CO,
        definition:
          "What a container can see: its own process list, network interfaces, mounts and host name.",
        examples: ["Inside a container the main process has PID 1, on the host it has another number"],
        sources: [
          {
            section: "web-ns-1",
            quote: "A namespace limits what a process can see.",
          },
          "web-vm-1",
        ],
      },
    ],
  },
  {
    id: "cgroup",
    name: "Control group",
    aliases: ["cgroup"],
    short: "A kernel feature that limits and measures the resources a group of processes may use.",
    contexts: [
      {
        module: CO,
        definition: "How much a container can use: limits on memory, CPU time and the number of processes.",
        sources: [
          {
            section: "web-cg-1",
            quote: "A control group limits how much a group of processes can use.",
          },
        ],
      },
    ],
  },
  {
    id: "container-image",
    name: "Container image",
    aliases: ["Image"],
    short: "A read-only template with everything a program needs, from which containers are started.",
    contexts: [
      {
        module: CO,
        definition:
          "A stack of read-only layers plus settings such as the start command. One image can start many containers.",
        sources: [
          {
            section: "web-img-1",
            quote: "An image is a read-only template: a stack of layers and a small configuration.",
          },
        ],
      },
    ],
  },
  {
    id: "image-layer",
    name: "Image layer",
    aliases: ["Layer"],
    short: "The file changes made by one build step, stored once and shared between images.",
    contexts: [
      {
        module: CO,
        definition:
          "Files added, changed or removed compared to the layer below. A container adds one writable layer on top.",
        sources: [
          {
            section: "web-img-2",
            quote: "Each layer holds only what changed compared to the layer below it.",
          },
        ],
      },
    ],
  },
  {
    id: "dockerfile",
    name: "Dockerfile",
    short: "The recipe for an image: one instruction per line, run from top to bottom.",
    contexts: [
      {
        module: CO,
        definition:
          "Instructions such as `FROM`, `COPY`, `RUN` and `CMD`. Those that change files each add a layer.",
        sources: ["web-img-2"],
      },
    ],
  },
  {
    id: "build-cache",
    name: "Build cache",
    aliases: ["Layer cache"],
    short: "Reuses layers from earlier builds until the first instruction whose input changed.",
    contexts: [
      {
        module: CO,
        definition:
          "After the first changed instruction, every later one runs again. So what changes often belongs at the end.",
        sources: [
          {
            section: "web-cache-1",
            quote: "Once one instruction misses the cache, every instruction after it runs again.",
          },
        ],
      },
    ],
  },
  {
    id: "volume",
    name: "Volume",
    short: "Storage outside the container's writable layer. It survives when the container is removed.",
    contexts: [
      {
        module: CO,
        definition:
          "Where databases and uploads belong, since the writable layer goes away with the container.",
        sources: [{ section: "web-data-1", quote: "A volume lives outside the container and outlives it." }],
      },
    ],
  },
  {
    id: "bridge-network",
    name: "Bridge network",
    short: "A virtual switch on the host that connects containers with each other.",
    contexts: [
      {
        module: CO,
        definition: "Containers on the same user-defined bridge reach each other by name.",
        sources: ["web-data-2"],
      },
    ],
  },
  {
    id: "port-publishing",
    name: "Port publishing",
    aliases: ["Port mapping"],
    short: "Forwards a port of the host to a port of a container, so it can be reached from outside.",
    contexts: [
      {
        module: CO,
        definition: "`-p 8080:80` sends traffic on host port 8080 to port 80 in the container.",
        sources: ["web-data-2"],
      },
    ],
  },
  {
    id: "compose-file",
    name: "Compose file",
    short: "One YAML file that describes several containers, their networks and volumes.",
    contexts: [
      {
        module: CO,
        definition:
          "Lets one command start a whole application: web server, database and what connects them.",
        sources: ["web-compose-1"],
      },
    ],
  },
  {
    id: "health-check",
    name: "Health check",
    short: "A command that tells whether the service in a container works, not only whether it runs.",
    contexts: [
      {
        module: CO,
        definition:
          "Lets other services wait until a database answers, instead of only until its process started.",
        sources: [
          { section: "web-compose-1", quote: "A running process is not the same as a working service." },
        ],
      },
    ],
  },
  // ---------- Linear Algebra I (archived) ----------
  {
    id: "eigenvalue",
    name: "Eigenvalue",
    short:
      "A factor $\\lambda$ by which a matrix stretches some vector without turning it: $Av = \\lambda v$.",
    contexts: [
      {
        module: LA,
        definition: "$\\lambda$ with $Av = \\lambda v$ for some $v \\neq 0$.",
        notation: "$\\lambda$",
      },
    ],
  },
  {
    id: "positive-definite",
    name: "Positive definite matrix",
    short: "A symmetric matrix with $x^\\top A x > 0$ for all $x \\neq 0$. All its eigenvalues are positive.",
    contexts: [
      {
        module: LA,
        definition: "Symmetric $A$ with $x^\\top A x > 0$ for all $x \\neq 0$.",
        notation: "$A \\succ 0$",
      },
    ],
  },
];

export const RELATIONS: DemoRelation[] = [
  ["open-ball", "prerequisite", "metric"],
  ["cauchy-sequence", "prerequisite", "metric"],
  ["completeness", "prerequisite", "cauchy-sequence"],
  ["banach", "prerequisite", "completeness"],
  ["inverse-function", "prerequisite", "jacobian"],
  ["inverse-function", "prerequisite", "banach"],
  ["implicit-function", "related", "inverse-function"],
  ["schwarz", "prerequisite", "partial-derivative"],
  ["hessian", "related", "schwarz"],
  ["gradient", "prerequisite", "partial-derivative"],
  ["directional-derivative", "prerequisite", "gradient"],
  ["jacobian", "prerequisite", "partial-derivative"],
  ["gradient", "related", "jacobian"],
  ["chain-rule", "prerequisite", "jacobian"],
  ["critical-point", "prerequisite", "gradient"],
  ["hessian", "prerequisite", "partial-derivative"],
  ["hessian", "related", "critical-point"],
  ["hessian", "related", "positive-definite"],
  ["positive-definite", "related", "eigenvalue"],
  ["gradient-descent", "prerequisite", "gradient"],
  ["gradient-descent", "prerequisite", "loss"],
  ["step-size", "related", "gradient-descent"],
  ["sgd", "is_a", "gradient-descent"],
  ["momentum", "related", "sgd"],
  ["regularization", "related", "overfitting"],
  ["overfitting", "prerequisite", "loss"],
  ["backpropagation", "prerequisite", "chain-rule"],
  ["backpropagation", "prerequisite", "computational-graph"],
  ["backpropagation", "related", "gradient-descent"],
  ["activation", "related", "computational-graph"],
  ["namespace", "prerequisite", "process"],
  ["cgroup", "prerequisite", "process"],
  ["namespace", "distinct_from", "cgroup"],
  ["image-layer", "prerequisite", "container-image"],
  ["dockerfile", "prerequisite", "container-image"],
  ["build-cache", "prerequisite", "image-layer"],
  ["build-cache", "prerequisite", "dockerfile"],
  ["volume", "related", "image-layer"],
  ["bridge-network", "prerequisite", "namespace"],
  ["port-publishing", "prerequisite", "bridge-network"],
  ["compose-file", "prerequisite", "container-image"],
  ["compose-file", "related", "bridge-network"],
  ["health-check", "related", "compose-file"],
];

export const MATCHES: DemoMatch[] = [
  {
    a: "critical-point",
    b: "step-size",
    kind: "related",
    confidence: "low",
    reason: "Gradient descent stops moving at critical points, whatever the step size is.",
  },
  {
    a: "step-size",
    b: "hessian",
    kind: "prerequisite",
    confidence: "medium",
    reason:
      "The largest step size that still converges depends on the curvature, which the Hessian describes.",
  },
  {
    a: "positive-definite",
    b: "critical-point",
    kind: "related",
    confidence: "high",
    reason: "A positive definite Hessian at a critical point is the test for a strict local minimum.",
  },
];
