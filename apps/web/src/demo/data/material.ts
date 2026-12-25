import type { DemoDocument } from "./types.ts";

/**
 * The sample material. The PDFs are written for the demo (apps/web/scripts/demo-material.mjs makes
 * their page images), and so are the "web pages": their addresses use the reserved example domains.
 */
export const DOCUMENTS: DemoDocument[] = [
  {
    id: "an-notes",
    title: "Analysis II – Lecture notes",
    module: "analysis-2",
    kind: "script",
    pages: 7,
    addedDaysAgo: 33,
    sections: [
      {
        id: "an-s1",
        title: "1 Metric spaces",
        page: 1,
        node: "an-metric",
        text: "To say that points are close, we only need a distance. A metric keeps the three properties of distance that proofs actually use.",
      },
      {
        id: "an-s2",
        title: "1.2 Cauchy sequences and completeness",
        page: 2,
        node: "an-metric",
        text: "A Cauchy sequence bunches up without telling us where. In a complete space there is always a point where it bunches up.",
      },
      {
        id: "an-s3",
        title: "2.1 Partial derivatives",
        page: 3,
        node: "an-partial",
        text: "Fix all variables but one and differentiate as in Analysis I. The result is the slope along one coordinate axis.",
      },
      {
        id: "an-s4",
        title: "2.2 The gradient",
        page: 4,
        node: "an-gradient",
        text: "The gradient collects all partial derivatives in one vector. The gradient points in the direction of steepest ascent and is perpendicular to the level set.",
      },
      {
        id: "an-s5",
        title: "2.3 Jacobian matrix and chain rule",
        page: 5,
        node: "an-jacobian",
        text: "For functions with several outputs, one gradient per output gives a matrix. The chain rule then is a matrix product.",
      },
      {
        id: "an-s6",
        title: "2.4 Local extrema",
        page: 6,
        node: "an-extrema",
        text: "In the interior, an extremum can only sit where the gradient is zero. The Hessian matrix tells what kind of point it is.",
      },
      {
        id: "an-s7",
        title: "3 Inverse and implicit functions",
        page: 7,
        node: "an-implicit",
        text: "Both theorems say the same thing: if the linear approximation can be solved, so can the function, near the point.",
      },
    ],
  },
  {
    id: "ml-lecture-4",
    title: "ML Lecture 4 – Optimization",
    module: "machine-learning",
    kind: "slides",
    pages: 7,
    addedDaysAgo: 28,
    sections: [
      {
        id: "ml4-s1",
        title: "Title and learning outcomes",
        page: 1,
        role: "frame",
        text: "Lecture 4: Optimization. After this lecture you can explain gradient descent and choose a step size.",
      },
      {
        id: "ml4-s2",
        title: "The loss as a landscape",
        page: 2,
        node: "ml-supervised",
        text: "Every choice of weights has a loss. Training means finding a low point of this landscape.",
      },
      {
        id: "ml4-s3",
        title: "Which way is down?",
        page: 3,
        node: "ml-optimization",
        text: "The gradient of the loss points uphill. Its negative is the direction in which the loss falls fastest.",
      },
      {
        id: "ml4-s4",
        title: "Gradient descent",
        page: 4,
        node: "ml-optimization",
        text: "Take a small step against the gradient, look around, repeat.",
      },
      {
        id: "ml4-s5",
        title: "Choosing the step size",
        page: 5,
        node: "ml-optimization",
        text: "Too small: training takes forever. Too large: the steps overshoot the minimum and can diverge.",
      },
      {
        id: "ml4-s6",
        title: "Stochastic gradient descent",
        page: 6,
        node: "ml-optimization",
        text: "Estimate the gradient from a small random batch. Noisy, but right on average.",
      },
      {
        id: "ml4-s7",
        title: "Momentum",
        page: 7,
        node: "ml-optimization",
        text: "Average past gradients: speed up along steady directions, cancel out the zigzag.",
      },
    ],
  },
  {
    id: "ml-lecture-5",
    title: "ML Lecture 5 – Backpropagation",
    module: "machine-learning",
    kind: "slides",
    pages: 5,
    addedDaysAgo: 21,
    sections: [
      { id: "ml5-s1", title: "Title", page: 1, role: "frame", text: "Lecture 5: Backpropagation." },
      {
        id: "ml5-s2",
        title: "One neuron, one nonlinearity",
        page: 2,
        node: "ml-backprop",
        text: "Without a nonlinearity between the layers, a deep network collapses into a single linear map.",
      },
      {
        id: "ml5-s3",
        title: "The computational graph",
        page: 3,
        node: "ml-backprop",
        text: "Break the calculation into small operations and draw them as nodes.",
      },
      {
        id: "ml5-s4",
        title: "The chain rule on a graph",
        page: 4,
        node: "ml-backprop",
        text: "Multiply the local derivatives along a path. Add up the products over all paths.",
      },
      {
        id: "ml5-s5",
        title: "Backpropagation",
        page: 5,
        node: "ml-backprop",
        text: "One backward pass gives the derivative for every weight, at about the cost of the forward pass.",
      },
    ],
  },
  {
    id: "web-overfit",
    title: "Overfitting and regularization",
    module: "machine-learning",
    kind: "web",
    pages: 1,
    addedDaysAgo: 24,
    web: {
      url: "https://example.org/ml-notes/overfitting",
      site: "ml-notes.example.org",
      trust: "reference",
    },
    sections: [
      {
        id: "web-overfit-1",
        title: "Overfitting and regularization",
        page: 1,
        node: "ml-supervised",
        text: `## Overfitting and regularization

A model with enough freedom can learn its training data by heart. The training error keeps falling while the error on data the model has not seen starts to rise. That gap is overfitting.

**How to notice it.** Keep some data aside and never train on it. Compare the two errors after every pass over the data.

**What helps**

- More data, or changed copies of the data you have.
- A smaller model.
- Regularization: an extra term in the loss that punishes large weights, so the model only uses a weight when it pays off.
- Early stopping: stop training when the held-out error no longer falls.`,
      },
    ],
  },
  {
    id: "web-ns",
    title: "Namespaces: what a process can see",
    module: "containers",
    kind: "web",
    pages: 1,
    addedDaysAgo: 12,
    web: {
      url: "https://example.org/linux-handbook/namespaces",
      site: "linux-handbook.example.org",
      trust: "primary",
    },
    sections: [
      {
        id: "web-ns-1",
        title: "Namespaces",
        page: 1,
        node: "co-linux",
        text: `## Namespaces: what a process can see

A container is not a small virtual machine. It is an ordinary process that the kernel shows a smaller world.

A namespace limits what a process can see. There is one kind for each sort of resource:

| Namespace | Gives the process its own … |
| --- | --- |
| \`pid\` | process list, starting at PID 1 |
| \`net\` | network interfaces, routes and ports |
| \`mnt\` | file system mounts |
| \`uts\` | host name |
| \`user\` | user and group IDs |

Processes in the same namespace see each other's changes, processes outside do not. On the host, all of them are still visible.`,
      },
    ],
  },
  {
    id: "web-cg",
    title: "Control groups: what a process can use",
    module: "containers",
    kind: "web",
    pages: 1,
    addedDaysAgo: 12,
    web: {
      url: "https://example.org/linux-handbook/cgroups",
      site: "linux-handbook.example.org",
      trust: "primary",
    },
    sections: [
      {
        id: "web-cg-1",
        title: "Control groups",
        page: 1,
        node: "co-linux",
        text: `## Control groups: what a process can use

Namespaces hide things. They do not stop a process from eating all the memory.

A control group limits how much a group of processes can use. Typical limits are memory, CPU time and the number of processes. The kernel also counts what the group really used, which is where container monitoring gets its numbers.

What happens at the limit depends on the resource. CPU time is throttled: the process gets slower. Memory cannot be throttled in the same way, so the kernel ends a process of the group when nothing can be freed.`,
      },
    ],
  },
  {
    id: "web-img",
    title: "How images and layers work",
    module: "containers",
    kind: "web",
    pages: 2,
    addedDaysAgo: 12,
    web: {
      url: "https://example.org/container-docs/images",
      site: "container-docs.example.org",
      trust: "primary",
    },
    sections: [
      {
        id: "web-img-1",
        title: "Images",
        page: 1,
        node: "co-images",
        text: `## Images

An image is a read-only template: a stack of layers and a small configuration. The configuration says which command to start, as which user, and with which environment variables.

Starting a container does not copy the image. The container gets a thin writable layer on top, and everything below is shared with every other container of the same image. That is why a second container starts in milliseconds and needs almost no extra disk space.`,
      },
      {
        id: "web-img-2",
        title: "Layers and the Dockerfile",
        page: 2,
        node: "co-images",
        text: `## Layers and the Dockerfile

Each layer holds only what changed compared to the layer below it. Instructions in a Dockerfile that change files create one layer each:

\`\`\`dockerfile
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
CMD ["node", "server.js"]
\`\`\`

Deleting a file in a later layer hides it, but the file stays in the layer below. The image does not get smaller, and a secret that was copied in can still be read.`,
      },
    ],
  },
  {
    id: "web-cache",
    title: "The build cache in practice",
    module: "containers",
    kind: "web",
    pages: 1,
    addedDaysAgo: 12,
    web: {
      url: "https://example.org/container-docs/build-cache",
      site: "container-docs.example.org",
      trust: "primary",
    },
    sections: [
      {
        id: "web-cache-1",
        title: "The build cache in practice",
        page: 1,
        node: "co-images",
        text: `## The build cache in practice

A build goes through the Dockerfile from top to bottom. If an instruction and the files it uses are the same as last time, its layer is reused.

Once one instruction misses the cache, every instruction after it runs again. The order of the instructions decides how often that happens.

**Rule of thumb:** put what rarely changes first. Copy the list of dependencies and install them before you copy your source code. Then a change in the code does not install everything again.`,
      },
    ],
  },
  {
    id: "web-data",
    title: "Volumes and networks",
    module: "containers",
    kind: "web",
    pages: 2,
    addedDaysAgo: 12,
    web: {
      url: "https://example.org/container-docs/volumes-and-networks",
      site: "container-docs.example.org",
      trust: "primary",
    },
    sections: [
      {
        id: "web-data-1",
        title: "Volumes",
        page: 1,
        node: "co-data",
        text: `## Volumes

Whatever a container writes goes into its writable layer, and that layer is deleted with the container. For a web server that is fine. For a database it is not.

A volume lives outside the container and outlives it. Mount one at the folder where the program keeps its data, and you can replace the container without losing anything.`,
      },
      {
        id: "web-data-2",
        title: "Networks",
        page: 2,
        node: "co-data",
        text: `## Networks

On a user-defined bridge network, containers find each other by name: the web server connects to \`db\`, not to an address that changes with every start.

From outside, nothing is reachable until a port is published. \`-p 8080:80\` forwards port 8080 of the host to port 80 of the container.`,
      },
    ],
  },
  {
    id: "web-compose",
    title: "Running several services with Compose",
    module: "containers",
    kind: "web",
    pages: 1,
    addedDaysAgo: 12,
    web: {
      url: "https://example.com/devops-field-guide/compose",
      site: "devops-field-guide.example.com",
      trust: "reference",
    },
    sections: [
      {
        id: "web-compose-1",
        title: "Running several services with Compose",
        page: 1,
        node: "co-compose",
        text: `## Running several services with Compose

A web app rarely comes alone. A Compose file describes all its containers, networks and volumes in one place, and one command starts them together.

\`\`\`yaml
services:
  web:
    build: .
    ports: ["8080:80"]
    depends_on:
      db:
        condition: service_healthy
  db:
    image: postgres:17
    volumes: ["data:/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD", "pg_isready"]
volumes:
  data:
\`\`\`

A running process is not the same as a working service. The health check asks the database whether it takes connections, and the web server waits for that answer.`,
      },
    ],
  },
  {
    id: "web-vm",
    title: "Containers are not virtual machines",
    module: "containers",
    kind: "web",
    pages: 1,
    addedDaysAgo: 12,
    web: {
      url: "https://example.net/blog/containers-are-not-vms",
      site: "blog.example.net",
      trust: "unrated",
    },
    sections: [
      {
        id: "web-vm-1",
        title: "Containers are not virtual machines",
        page: 1,
        node: "co-linux",
        text: `## Containers are not virtual machines

A virtual machine brings its own kernel. A container shares the kernel of the host and only gets its own view of it. That makes containers small and quick to start, and it also means that a hole in the kernel concerns all of them.`,
      },
    ],
  },
  {
    id: "web-forget",
    title: "The forgetting curve",
    module: "memory",
    kind: "web",
    pages: 1,
    addedDaysAgo: 0,
    web: {
      url: "https://example.org/memory-primer/forgetting",
      site: "memory-primer.example.org",
      trust: "primary",
    },
    sections: [
      {
        id: "web-forget-1",
        title: "The forgetting curve",
        page: 1,
        text: `## The forgetting curve

Most of what we forget, we forget soon after learning it. After that the curve flattens: what is still there after a week tends to stay longer.

Every successful recall makes the curve flatter. This is why the gap to the next review can grow each time.`,
      },
    ],
  },
  {
    id: "web-recall",
    title: "Retrieval practice",
    module: "memory",
    kind: "web",
    pages: 1,
    addedDaysAgo: 0,
    web: {
      url: "https://example.org/memory-primer/retrieval",
      site: "memory-primer.example.org",
      trust: "primary",
    },
    sections: [
      {
        id: "web-recall-1",
        title: "Retrieval practice",
        page: 1,
        text: `## Retrieval practice

Getting something out of memory strengthens it more than putting it in once more. Reading a chapter again feels easier, and that is the trap: the text looks familiar, but familiar is not the same as known.

A question you answer from memory also shows you at once what is missing.`,
      },
    ],
  },
  {
    id: "web-wm",
    title: "Working memory and chunks",
    module: "memory",
    kind: "web",
    pages: 1,
    addedDaysAgo: 0,
    web: {
      url: "https://example.com/mind-handbook/working-memory",
      site: "mind-handbook.example.com",
      trust: "reference",
    },
    sections: [
      {
        id: "web-wm-1",
        title: "Working memory and chunks",
        page: 1,
        text: `## Working memory and chunks

Working memory holds only a handful of items at a time. What counts as one item depends on what you know: a phone number is ten digits to a stranger and one item to its owner.

Joining small pieces into one meaningful unit is called chunking. It is how experts see a chess position or a proof at a glance.`,
      },
    ],
  },
];
