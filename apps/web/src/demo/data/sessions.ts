import type { SourceView, ToolActivity } from "@sokra/shared";
import type { DemoSession } from "./types.ts";
import { VISUALS } from "./visuals.ts";

const page = (
  documentId: string,
  documentTitle: string,
  pageCount: number,
  at: number,
  quote: string | null = null,
  url?: string,
): SourceView => ({ documentId, documentTitle, page: at, pageCount, quote, ...(url ? { url } : {}) });

const notes = (at: number, quote?: string) => page("an-notes", "Analysis II – Lecture notes", 7, at, quote);
const lecture4 = (at: number, quote?: string) =>
  page("ml-lecture-4", "ML Lecture 4 – Optimization", 7, at, quote);
const lecture5 = (at: number, quote?: string) =>
  page("ml-lecture-5", "ML Lecture 5 – Backpropagation", 5, at, quote);

const search = (query: string, hits: number): ToolActivity => ({ tool: "search_material", query, hits });
const show = (source: SourceView): ToolActivity => ({ tool: "show_source", source });
const mark = (source: SourceView): ToolActivity => ({ tool: "highlight", source });
const visualize = (topic: string, visual: (typeof VISUALS)[keyof typeof VISUALS]): ToolActivity => ({
  tool: "visualize",
  topic,
  visual,
});

/** Newest first. */
export const SESSIONS: DemoSession[] = [
  {
    id: "s-descent",
    kind: "study",
    module: "machine-learning",
    node: "ml-optimization",
    daysAgo: 0.12,
    messages: [
      {
        role: "user",
        text: "I get that gradient descent goes downhill. But how do I pick the step size? Trial and error?",
        activity: [],
      },
      {
        role: "assistant",
        text: "Partly, yes. But you can understand what goes wrong at each end, and then the trying gets short.\n\nYour slide names both ends: too small takes forever, too large overshoots. Before I explain why: say $L(\\theta) = \\theta^2$ and you stand at $\\theta = 3$. Where does one step with $\\eta = 0.1$ take you?",
        activity: [
          search("step size learning rate", 3),
          show(lecture4(5)),
          mark(lecture4(5, "the steps overshoot the minimum")),
        ],
      },
      {
        role: "user",
        text: "The derivative is $2\\theta = 6$, so $3 - 0.1 \\cdot 6 = 2.4$.",
        activity: [],
      },
      {
        role: "assistant",
        text: "Right. And notice the pattern: $2.4 = 0.8 \\cdot 3$. Every step multiplies $\\theta$ by the same number,\n\n$$\\theta_{t+1} = \\theta_t - \\eta \\cdot 2\\theta_t = (1 - 2\\eta)\\,\\theta_t.$$\n\nI drew it for you. Move the slider slowly from left to right and watch two places: $\\eta = 0.5$ and $\\eta = 1$. What happens there?",
        activity: [visualize("Step size on a parabola", VISUALS.stepSize)],
      },
      {
        role: "user",
        text: "At 0.5 it's there in one step. At 1 it just jumps back and forth. And above that it flies away.",
        activity: [],
      },
      {
        role: "assistant",
        text: "Exactly, and now you can say why:\n\n| $\\eta$ | factor $1 - 2\\eta$ | what you see |\n| --- | --- | --- |\n| $0.1$ | $0.8$ | slow and steady |\n| $0.5$ | $0$ | one step |\n| $0.9$ | $-0.8$ | overshoots, still converges |\n| $1$ | $-1$ | jumps forever |\n| $1.1$ | $-1.2$ | diverges |\n\nIt converges as long as the factor stays between $-1$ and $1$. A steeper parabola needs smaller steps: for $\\frac{a}{2}\\theta^2$ the limit is $\\eta < 2/a$.\n\nOne question to check: a real loss is steep in one direction and flat in another. Which of the two decides how large $\\eta$ may be?",
        activity: [],
      },
      {
        role: "user",
        text: "The steep one, otherwise it diverges there. But then the flat direction is slow?",
        activity: [],
      },
      {
        role: "assistant",
        text: "Yes, and that is the whole problem with plain gradient descent in a narrow valley. **Momentum**, two slides further on, is the answer to it: it averages past steps, so the zigzag across the valley cancels out and the movement along the valley adds up.\n\nShall we go there next?",
        activity: [show(lecture4(7))],
      },
    ],
  },
  {
    id: "s-lecture-images",
    kind: "lecture",
    module: "containers",
    node: "co-images",
    daysAgo: 0.9,
    messages: [
      { role: "user", text: "Let's start.", activity: [] },
      {
        role: "assistant",
        text: "This lecture is about images: what a container is started from.\n\nYou already know that a container is an ordinary process with a smaller view of the system. But that process needs files: the program itself, its libraries, a shell. Where could they come from, if every container should start with exactly the same ones?",
        activity: [
          show(
            page(
              "web-img",
              "How images and layers work",
              2,
              1,
              "An image is a read-only template: a stack of layers and a small configuration.",
              "https://example.org/container-docs/images",
            ),
          ),
        ],
      },
      {
        role: "user",
        text: "From some kind of template that gets copied for each container?",
        activity: [],
      },
      {
        role: "assistant",
        text: "A template, yes. That is the **image**. But it is not copied, and that is the clever part. Look at the second paragraph on the left.\n\nSay the image is 800 MB and you start ten containers. How much disk space do you need, roughly?",
        activity: [],
      },
      {
        role: "user",
        text: "Still about 800 MB, because they all read the same image and only write into their own thin layer on top.",
        activity: [],
      },
      {
        role: "assistant",
        text: "Exactly. You explained it in your own words, so I would put it into your rotation.",
        activity: [
          {
            tool: "propose_unlock",
            termId: "containers:container-image",
            concept: "Container image",
            evidence:
              "Worked out that ten containers share one read-only image and each adds only a thin writable layer.",
            definition: null,
            status: "accepted",
          },
          {
            tool: "propose_card",
            cardId: "card-proposal",
            concept: "Container image",
            front: "You start ten containers from one image. How often is the image stored?",
            back: "Once. Each container only adds a thin writable layer of its own.",
          },
        ],
      },
      {
        role: "assistant",
        text: "Now to the **layers**. Each file-changing line of a Dockerfile makes one, and a build reuses layers until something changed.\n\nIn the visual, press “I changed my code”. Why does `npm ci` run again, although no dependency changed? Then swap the order.",
        activity: [visualize("What runs again after a change?", VISUALS.layers)],
      },
      {
        role: "user",
        text: "Because COPY . . comes before it and the copied files changed. A layer only stores what's different from the one below, so if the one below is new, everything after it has to be built again.",
        activity: [],
      },
      {
        role: "assistant",
        text: "That is the idea of layers and of the build cache in one sentence. Shall I add image layers to your rotation?",
        activity: [
          {
            tool: "propose_unlock",
            termId: "containers:image-layer",
            concept: "Image layer",
            evidence:
              "Explained that a layer stores only the difference to the one below, and what follows from it.",
            definition: null,
            status: "open",
          },
        ],
      },
    ],
  },
  {
    id: "s-gradient",
    kind: "study",
    module: "analysis-2",
    node: "an-gradient",
    daysAgo: 2.2,
    messages: [
      {
        role: "user",
        text: "Why does the gradient point in the direction of steepest ascent? In the lecture this was just stated.",
        activity: [],
      },
      {
        role: "assistant",
        text: "Your notes have everything you need on page 4, just not in one line. The key is the directional derivative:\n\n$$D_v f(x) = \\langle \\nabla f(x), v \\rangle, \\qquad \\lVert v \\rVert = 1.$$\n\nIt gives the slope when you walk in direction $v$. Do you remember how to write a scalar product with the angle between the two vectors?",
        activity: [
          search("gradient steepest ascent", 4),
          show(notes(4)),
          mark(notes(4, "The gradient points in the direction of steepest ascent")),
        ],
      },
      {
        role: "user",
        text: "$\\lVert \\nabla f \\rVert \\cdot \\lVert v \\rVert \\cdot \\cos \\varphi$. Ah, so it's largest when $\\cos \\varphi = 1$?",
        activity: [],
      },
      {
        role: "assistant",
        text: "That is the whole proof. $\\cos\\varphi = 1$ means $\\varphi = 0$: $v$ points the same way as $\\nabla f$, and the slope there is $\\lVert \\nabla f(x) \\rVert$.\n\nTry it in the visual. Turn $v$ until the slope is zero. What do you notice about the blue curve?",
        activity: [visualize("Gradient and level sets", VISUALS.levelSets)],
      },
      {
        role: "user",
        text: "Then v runs along the curve. So the gradient is perpendicular to it?",
        activity: [],
      },
      {
        role: "assistant",
        text: "Yes. On a level set $f$ does not change, so the slope along it is $0$, and $\\langle \\nabla f, v \\rangle = 0$ means perpendicular.\n\nYou now have both facts from page 4, and you derived them from one formula. That is worth a card or two.",
        activity: [],
      },
    ],
  },
  {
    id: "s-backprop",
    kind: "study",
    module: "machine-learning",
    node: "ml-backprop",
    daysAgo: 4.3,
    voice: true,
    messages: [
      {
        role: "user",
        text: "Okay, so can you walk me through backpropagation once with real numbers?",
        activity: [],
      },
      {
        role: "assistant",
        text: "Sure. I put a tiny example on the left: one weight, one input, a bias, and a squared error. Click through the forward pass first, that's just calculating. Then tell me what you think the first step backward is.",
        activity: [show(lecture5(5)), visualize("Backpropagation, step by step", VISUALS.backprop)],
      },
      { role: "user", text: "The derivative of the square? That's two times one, so two.", activity: [] },
      {
        role: "assistant",
        text: "Right, two. Now the sum. If b gets a little bigger, how much bigger does the sum get?",
        activity: [],
      },
      {
        role: "user",
        text: "By the same amount. So the derivative is one, and the two just gets passed on.",
        activity: [],
      },
      {
        role: "assistant",
        text: "Exactly. And at the multiplication you multiply by the other input: for w that's x, which is three. Two times three is six. That number says: if you raise w a little, the loss goes up six times as much. So gradient descent will lower w.",
        activity: [mark(lecture5(5, "multiplies what comes in by its local derivative"))],
      },
    ],
  },
  {
    id: "s-metric",
    kind: "study",
    module: "analysis-2",
    node: "an-metric",
    daysAgo: 9.4,
    messages: [
      {
        role: "user",
        text: "What is the difference between a Cauchy sequence and a convergent one? They look the same to me.",
        activity: [],
      },
      {
        role: "assistant",
        text: "In $\\mathbb{R}$ they are the same, that is why it is confusing. The difference is what the definition mentions:\n\n- **Convergent:** the terms get close to a *limit* $x$, and $x$ is in the space.\n- **Cauchy:** the terms get close to *each other*. No limit is mentioned.\n\nCan you think of a space with a hole in it, where a sequence could run into the hole?",
        activity: [search("Cauchy sequence", 2), show(notes(2, "without a limit in the space"))],
      },
      {
        role: "user",
        text: "The rational numbers? 1, 1.4, 1.41, 1.414 gets closer to √2, but √2 isn't rational.",
        activity: [],
      },
      {
        role: "assistant",
        text: "Perfect example. The sequence is Cauchy in $\\mathbb{Q}$ but has no limit in $\\mathbb{Q}$. A space without such holes is called **complete**.\n\nThis is also why the Banach fixed-point theorem asks for completeness: its proof builds a Cauchy sequence, and only completeness turns it into a point.",
        activity: [],
      },
    ],
  },
  {
    id: "s-lecture-linux",
    kind: "lecture",
    module: "containers",
    node: "co-linux",
    daysAgo: 10.1,
    messages: [
      { role: "user", text: "Let's start.", activity: [] },
      {
        role: "assistant",
        text: "You said you know what a process is, so we start right after that. On the host you run `ps` and see 300 processes. Inside a container you run `ps` and see two. It is the same kernel. What must the kernel be doing?",
        activity: [
          show(
            page(
              "web-ns",
              "Namespaces: what a process can see",
              1,
              1,
              "A namespace limits what a process can see.",
              "https://example.org/linux-handbook/namespaces",
            ),
          ),
        ],
      },
      { role: "user", text: "It only shows the container its own processes.", activity: [] },
      {
        role: "assistant",
        text: "Yes. That is a **namespace**: a filtered view, one kind for processes, one for the network, one for mounts. But does hiding the other processes stop yours from using all the memory?",
        activity: [
          {
            tool: "propose_unlock",
            termId: "containers:namespace",
            concept: "Namespace",
            evidence:
              "Concluded from the shorter process list that the kernel shows a container its own view.",
            definition: null,
            status: "accepted",
          },
        ],
      },
      {
        role: "user",
        text: "No, seeing and using are different things. So there has to be a separate limit.",
        activity: [],
      },
      {
        role: "assistant",
        text: "That is the **control group**. Remember the pair: namespaces limit what a process can *see*, control groups what it can *use*. With that, this chapter is covered.",
        activity: [
          {
            tool: "propose_unlock",
            termId: "containers:cgroup",
            concept: "Control group",
            evidence: "Told seeing and using apart, and asked for a separate limit.",
            definition: null,
            status: "accepted",
          },
        ],
      },
    ],
  },
];
