import type { RelationType } from "@sokra/shared";
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from "d3-force";
import { select } from "d3-selection";
import "d3-transition";
import { type ZoomBehavior, zoom, zoomIdentity, zoomTransform } from "d3-zoom";
import { useEffect, useMemo, useRef, useState } from "react";
import { motionMs, staggerIndex } from "@/lib/motion.ts";
import { cn } from "@/lib/utils.ts";

/** Module colors for the dots in a node, in the order modules were created. */
const MODULE_COLORS = [
  "var(--accent)",
  "var(--rate-hard)",
  "var(--chart-3)",
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--concept)",
];
export const moduleColor = (index: number) =>
  MODULE_COLORS[index % MODULE_COLORS.length] ?? "var(--ink-muted)";

/** Directed relations get an arrow ("requires", "is a"); "related" and "distinct from" read both ways. */
export const EDGE_STYLE: Record<
  RelationType,
  { stroke: string; dash?: string; arrow: boolean; width: number }
> = {
  prerequisite: { stroke: "var(--ink)", arrow: true, width: 1.4 },
  is_a: { stroke: "var(--ink-muted)", dash: "6 4", arrow: true, width: 1.4 },
  related: { stroke: "var(--line-strong)", arrow: false, width: 1.2 },
  distinct_from: { stroke: "var(--rate-again)", dash: "2 4", arrow: false, width: 1.5 },
};

const FONT = 12;
/** Radius of a concept's dot; the selected one is larger. */
const R = 8;
const R_SELECTED = 11;
/** Baseline of the label under the dot. */
const LABEL_Y = R + 14;

export interface GraphNodeData {
  id: string;
  name: string;
  /** Indexes into the module color list. */
  modules: number[];
}

export interface GraphEdgeData {
  id: string;
  from: string;
  to: string;
  type: RelationType;
}

type Point = { x: number; y: number };

/** Width of a node's label (estimated, IBM Plex Sans): what keeps neighbours apart in the layout. */
export function nodeWidth(node: GraphNodeData): number {
  return Math.max(2 * R_SELECTED + 8, node.name.length * FONT * 0.56 + 8);
}

/**
 * A concept as a dot with its name underneath. The dot's ring is split into one arc per module
 * the concept belongs to, in the module colors. Selected: a larger filled dot with a ring that
 * widens once; neighbours of the selection get a tinted dot.
 */
function NodeDot({
  node,
  at,
  state,
  order = 0,
  onClick,
  ...pointer
}: {
  node: GraphNodeData;
  at: Point;
  state: "selected" | "near" | "dim" | "normal";
  /** Place in the entrance: dots pop in one after another when the graph first appears. */
  order?: number;
  onClick?: () => void;
  onPointerDown?: (event: React.PointerEvent) => void;
  onPointerMove?: (event: React.PointerEvent) => void;
  onPointerUp?: (event: React.PointerEvent) => void;
}) {
  const selected = state === "selected";
  const r = selected ? R_SELECTED : R;
  const circumference = 2 * Math.PI * r;
  const arcs = node.modules.length ? node.modules : [-1];
  const arc = circumference / arcs.length;
  return (
    // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a button element
    <g
      role="button"
      tabIndex={onClick ? 0 : -1}
      aria-label={node.name}
      aria-pressed={selected}
      data-testid="graph-node"
      data-graph-node=""
      {...pointer}
      transform={`translate(${at.x},${at.y})`}
      opacity={state === "dim" ? 0.32 : 1}
      className={cn(
        "transition-opacity duration-(--duration-base) ease-(--ease-out)",
        onClick &&
          "cursor-pointer touch-none outline-none [&:focus-visible_.node-dot]:stroke-accent [&:focus-visible_.node-dot]:stroke-[3]",
      )}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick?.();
        }
      }}
    >
      <g
        className="origin-center animate-pop [transform-box:fill-box] [animation-delay:calc(min(var(--i),24)*18ms)]"
        style={staggerIndex(order)}
      >
        {/* A larger invisible target, so a dot is easy to hit with a finger. */}
        <circle r={20} fill="transparent" />
        {selected && (
          // A single ring that widens and fades: the eye finds the concept that was just picked.
          <circle
            key={node.id}
            r={r + 5}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            className="pointer-events-none origin-center animate-ping-once [transform-box:fill-box]"
          />
        )}
        {selected && <circle r={r + 5} fill="none" stroke="var(--accent)" strokeWidth={1.5} />}
        <circle
          className="node-dot transition-[fill,r] duration-(--duration-base) ease-(--ease-out)"
          r={r}
          fill={
            selected ? "var(--accent)" : state === "near" ? "var(--accent-soft)" : "var(--surface-raised)"
          }
          stroke="var(--line-strong)"
          strokeWidth={1}
        />
        {!selected &&
          arcs.map((m, i) => (
            <circle
              key={m}
              r={r}
              fill="none"
              stroke={m < 0 ? "var(--line-strong)" : moduleColor(m)}
              strokeWidth={2.2}
              strokeDasharray={`${arcs.length > 1 ? arc - 1.5 : arc} ${circumference}`}
              strokeDashoffset={-i * arc}
              transform="rotate(-90)"
              className="pointer-events-none"
            />
          ))}
        <text
          y={selected ? R_SELECTED + 19 : LABEL_Y}
          textAnchor="middle"
          fontSize={FONT}
          fontWeight={selected ? 600 : 500}
          fill="var(--ink)"
          stroke="var(--surface)"
          strokeWidth={3}
          strokeLinejoin="round"
          paintOrder="stroke"
          style={{ fontFamily: "var(--font-sans)" }}
        >
          {node.name}
        </text>
      </g>
    </g>
  );
}

/** A line between two dots, cut at their edge so arrowheads stay visible. */
function EdgeLine({
  edge,
  from,
  to,
  fromSelected,
  toSelected,
  highlight,
  dim,
  marker,
}: {
  edge: GraphEdgeData;
  from: Point;
  to: Point;
  fromSelected: boolean;
  toSelected: boolean;
  highlight: boolean;
  dim: boolean;
  marker: string;
}) {
  const style = EDGE_STYLE[edge.type];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const cut = (selected: boolean) => ((selected ? R_SELECTED + 5 : R) + 4) / length;
  const s = cut(fromSelected);
  const e = cut(toSelected);
  if (s + e >= 1) return null;
  return (
    <line
      x1={from.x + dx * s}
      y1={from.y + dy * s}
      x2={to.x - dx * e}
      y2={to.y - dy * e}
      stroke={highlight && edge.type !== "distinct_from" ? "var(--accent)" : style.stroke}
      strokeWidth={style.width + (highlight ? 0.6 : 0)}
      strokeDasharray={style.dash}
      markerEnd={style.arrow ? `url(#${marker})` : undefined}
      opacity={dim ? 0.22 : 1}
      className="transition-[stroke,stroke-width,opacity] duration-(--duration-base) ease-(--ease-out) [animation:fade-in_var(--duration-slow)_var(--ease-out)_200ms_backwards]"
    />
  );
}

function ArrowMarker({ id }: { id: string }) {
  return (
    <defs>
      <marker
        id={id}
        viewBox="0 0 10 10"
        refX="9"
        refY="5"
        markerWidth="7"
        markerHeight="7"
        orient="auto-start-reverse"
      >
        <path d="M0 0L10 5L0 10z" fill="context-stroke" />
      </marker>
    </defs>
  );
}

/** Positions for a whole graph, laid out once with a force simulation (same input, same layout). */
type SimNode = SimulationNodeDatum & { id: string; w: number };
type Simulation = ReturnType<typeof forceSimulation<SimNode>>;

/**
 * A live force simulation, like Obsidian's graph: concepts repel each other, relations pull like
 * springs. It settles before the first paint; dragging a concept pins it under the pointer and
 * reheats the simulation so its neighbours follow and the rest makes room. A new graph (a filter,
 * a new relation) keeps the positions of concepts that were already there.
 */
export function useForceSimulation(nodes: GraphNodeData[], edges: GraphEdgeData[], compact = false) {
  const [, setFrame] = useState(0);
  const previous = useRef(new Map<string, SimNode>());
  const simulation = useMemo<Simulation>(() => {
    const old = previous.current;
    // A deterministic start (a spiral) so the first layout is the same on every visit.
    const sim: SimNode[] = nodes.map((n, i) => ({
      id: n.id,
      w: nodeWidth(n),
      x: old.get(n.id)?.x ?? Math.cos(i * 2.4) * 30 * Math.sqrt(i + 1),
      y: old.get(n.id)?.y ?? Math.sin(i * 2.4) * 30 * Math.sqrt(i + 1),
    }));
    const links = edges.map((e) => ({ source: e.from, target: e.to }));
    const simulation = forceSimulation(sim)
      .force(
        "link",
        forceLink<SimNode, { source: string; target: string }>(links)
          .id((d) => d.id)
          .distance(compact ? 110 : 150)
          .strength(0.6),
      )
      .force("charge", forceManyBody().strength(compact ? -320 : -520))
      .force(
        "collide",
        forceCollide<SimNode>().radius((d) => d.w / 2 + 6),
      )
      .force("x", forceX(0).strength(0.04))
      .force("y", forceY(0).strength(0.06))
      .stop();
    simulation.tick(old.size ? 60 : 300);
    previous.current = new Map(sim.map((n) => [n.id, n]));
    return simulation;
  }, [nodes, edges, compact]);

  useEffect(() => {
    simulation.on("tick", () => setFrame((f) => f + 1));
    return () => {
      simulation.on("tick", null).stop();
    };
  }, [simulation]);

  const positions = new Map<string, Point>(
    simulation.nodes().map((n) => [n.id, { x: n.x ?? 0, y: n.y ?? 0 }]),
  );
  const find = (id: string) => simulation.nodes().find((n) => n.id === id);
  return {
    simulation,
    positions,
    drag: (id: string, at: Point) => {
      const n = find(id);
      if (!n) return;
      n.fx = at.x;
      n.fy = at.y;
      simulation.alphaTarget(0.3).restart();
    },
    release: (id: string) => {
      const n = find(id);
      if (n) {
        n.fx = null;
        n.fy = null;
      }
      simulation.alphaTarget(0);
    },
  };
}

/**
 * The whole knowledge base: drag to pan, scroll to zoom. A selected concept is highlighted with its
 * neighbours and moved into view, left of the side panel (`rightInset`).
 */
export function ConceptGraphCanvas({
  nodes,
  edges,
  selectedId,
  onSelect,
  rightInset,
  leftInset,
  topInset = 0,
  bottomInset = 0,
  minFitScale = 0,
  controls,
  title,
}: {
  title: string;
  /** "Fit" zooms out no further than this, so labels stay readable on small screens (the rest pans). */
  minFitScale?: number;
  /** Room taken by panels over the canvas (phones: the header on top, the sheet at the bottom). */
  topInset?: number;
  bottomInset?: number;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  rightInset: number;
  leftInset: number;
  controls: (zoomBy: (factor: number) => void, fit: () => void) => React.ReactNode;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const layer = useRef<SVGGElement>(null);
  const behavior = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  // Phones: a tighter layout, so more of it fits at a readable size.
  const { simulation, positions, drag, release } = useForceSimulation(nodes, edges, minFitScale >= 1);
  const latest = useRef(positions);
  latest.current = positions;
  // The concept being dragged, and whether the pointer moved far enough to not count as a click.
  const dragging = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const neighbours = useMemo(() => {
    const set = new Set<string>();
    for (const e of edges) {
      if (e.from === selectedId) set.add(e.to);
      if (e.to === selectedId) set.add(e.from);
    }
    return set;
  }, [edges, selectedId]);

  useEffect(() => {
    if (!svg.current) return;
    const z = zoom<SVGSVGElement, unknown>()
      // A press on a concept drags the concept, not the canvas; the wheel zooms everywhere.
      .filter(
        (event) =>
          event.type === "wheel" ||
          (!event.ctrlKey && !event.button && !(event.target as Element).closest?.("[data-graph-node]")),
      )
      .scaleExtent([0.2, 2.5])
      .on("zoom", (event) => layer.current?.setAttribute("transform", event.transform.toString()));
    behavior.current = z;
    select(svg.current).call(z).on("dblclick.zoom", null);
  }, []);

  const fit = () => {
    const el = svg.current;
    const all = latest.current;
    if (!el || !behavior.current || all.size === 0) return;
    const xs = [...all.values()].map((p) => p.x);
    const ys = [...all.values()].map((p) => p.y);
    const [minX, maxX, minY, maxY] = [
      Math.min(...xs) - 90,
      Math.max(...xs) + 90,
      Math.min(...ys) - 30,
      Math.max(...ys) + 40,
    ];
    const width = el.clientWidth - leftInset - rightInset;
    const height = el.clientHeight - topInset - bottomInset;
    const k = Math.max(minFitScale, Math.min(1.2, width / (maxX - minX), height / (maxY - minY)));
    const t = zoomIdentity
      .translate(leftInset + width / 2, topInset + height / 2)
      .scale(k)
      .translate(-(minX + maxX) / 2, -(minY + maxY) / 2);
    select(el).transition().duration(motionMs(300)).call(behavior.current.transform, t);
  };

  // Fit once a new graph is laid out; afterwards, bring a selected concept into the free area. Both
  // read the positions once: the camera does not follow concepts while they move.
  // biome-ignore lint/correctness/useExhaustiveDependencies: fit on a new graph only
  useEffect(() => {
    if (!selectedId) fit();
  }, [simulation]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-centre when the graph is rebuilt too
  useEffect(() => {
    const el = svg.current;
    const p = selectedId ? latest.current.get(selectedId) : undefined;
    if (!el || !behavior.current || !p) return;
    const width = el.clientWidth - leftInset - rightInset;
    const height = el.clientHeight - topInset - bottomInset;
    const t = zoomIdentity
      .translate(leftInset + width / 2, topInset + height / 2)
      .scale(1)
      .translate(-p.x, -p.y);
    select(el).transition().duration(motionMs(420)).call(behavior.current.transform, t);
  }, [selectedId, simulation, leftInset, rightInset, topInset, bottomInset]);

  const toGraph = (event: React.PointerEvent): Point => {
    const el = svg.current;
    if (!el) return { x: 0, y: 0 };
    const box = el.getBoundingClientRect();
    const [x, y] = zoomTransform(el).invert([event.clientX - box.left, event.clientY - box.top]);
    return { x, y };
  };
  const dragHandlers = (id: string) => ({
    onPointerDown: (event: React.PointerEvent) => {
      if (event.button !== 0) return;
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
      dragging.current = { id, x: event.clientX, y: event.clientY, moved: false };
    },
    onPointerMove: (event: React.PointerEvent) => {
      const d = dragging.current;
      if (!d || d.id !== id) return;
      if (!d.moved && Math.hypot(event.clientX - d.x, event.clientY - d.y) < 4) return;
      d.moved = true;
      drag(id, toGraph(event));
    },
    onPointerUp: () => {
      if (dragging.current?.moved) release(id);
      // The click that follows a drag is swallowed in onClick below.
      setTimeout(() => {
        dragging.current = null;
      });
    },
  });

  const zoomBy = (factor: number) => {
    if (svg.current && behavior.current)
      select(svg.current).transition().duration(motionMs(200)).call(behavior.current.scaleBy, factor);
  };

  return (
    <>
      <svg
        ref={svg}
        className="absolute inset-0 size-full cursor-grab select-none active:cursor-grabbing"
        onClick={() => onSelect(null)}
        onKeyDown={(e) => e.key === "Escape" && onSelect(null)}
      >
        <title>{title}</title>
        <ArrowMarker id="graph-arrow" />
        <g ref={layer}>
          {edges.map((edge) => {
            const from = positions.get(edge.from);
            const to = positions.get(edge.to);
            const fromNode = byId.get(edge.from);
            const toNode = byId.get(edge.to);
            if (!from || !to || !fromNode || !toNode) return null;
            const touches = edge.from === selectedId || edge.to === selectedId;
            return (
              <EdgeLine
                key={edge.id}
                edge={edge}
                from={from}
                to={to}
                fromSelected={edge.from === selectedId}
                toSelected={edge.to === selectedId}
                highlight={Boolean(selectedId) && touches}
                dim={Boolean(selectedId) && !touches}
                marker="graph-arrow"
              />
            );
          })}
          {nodes.map((node, order) => {
            const at = positions.get(node.id);
            if (!at) return null;
            const state = !selectedId
              ? "normal"
              : node.id === selectedId
                ? "selected"
                : neighbours.has(node.id)
                  ? "near"
                  : "dim";
            return (
              <NodeDot
                key={node.id}
                node={node}
                at={at}
                state={state}
                order={order}
                onClick={() => {
                  if (!dragging.current?.moved) onSelect(node.id);
                }}
                {...dragHandlers(node.id)}
              />
            );
          })}
        </g>
      </svg>
      {controls(zoomBy, fit)}
    </>
  );
}

/**
 * One concept and the concepts it is related to, the centre of a small static graph: neighbours sit
 * on an ellipse around it, directed relations ordered so arrows into the concept come from above.
 */
export function EgoGraph({
  center,
  neighbours,
  edges,
  onSelect,
  width = 900,
}: {
  /** Width of the drawing in its own units; narrower on phones so labels keep their size. */
  width?: number;
  center: GraphNodeData;
  neighbours: GraphNodeData[];
  edges: GraphEdgeData[];
  onSelect: (id: string) => void;
}) {
  const height = neighbours.length <= 2 ? 150 : neighbours.length > 6 ? 340 : 260;
  const positions = new Map<string, Point>([[center.id, { x: width / 2, y: height / 2 - 8 }]]);
  neighbours.forEach((n, i) => {
    const angle =
      -Math.PI / 2 +
      (i / neighbours.length) * Math.PI * 2 +
      (neighbours.length % 2 ? 0 : Math.PI / neighbours.length);
    positions.set(n.id, {
      x: width / 2 + Math.cos(angle) * (width / 2 - Math.min(110, width / 6)),
      y: height / 2 - 8 + Math.sin(angle) * (height / 2 - 36),
    });
  });
  const byId = new Map([center, ...neighbours].map((n) => [n.id, n]));
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: labelled by its nodes
    <svg viewBox={`0 0 ${width} ${height}`} className="block w-full" data-testid="ego-graph">
      <ArrowMarker id="ego-arrow" />
      {edges.map((edge) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        const fromNode = byId.get(edge.from);
        const toNode = byId.get(edge.to);
        if (!from || !to || !fromNode || !toNode) return null;
        return (
          <EdgeLine
            key={edge.id}
            edge={edge}
            from={from}
            to={to}
            fromSelected={edge.from === center.id}
            toSelected={edge.to === center.id}
            highlight={false}
            dim={false}
            marker="ego-arrow"
          />
        );
      })}
      {[center, ...neighbours].map((node) => (
        <NodeDot
          key={node.id}
          node={node}
          at={positions.get(node.id) ?? { x: 0, y: 0 }}
          state={node.id === center.id ? "selected" : "near"}
          onClick={node.id === center.id ? undefined : () => onSelect(node.id)}
        />
      ))}
    </svg>
  );
}
