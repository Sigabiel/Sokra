/**
 * Matching concept names the way models write them back: the outline step names candidates by id,
 * but models rename, translate, add a parenthetical or drop an umlaut, so a tolerant name match backs
 * the ids up. Candidates the outline leaves out are given to the chapter they fit best instead of
 * being dropped, unless the brief names them as a later module.
 */

const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** Lower case, umlauts spelled out, accents and punctuation gone, spacing collapsed. */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUTS[c] ?? c)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The forms a name can be matched by: the whole name, the name without parenthetical parts, and each
 * parenthetical part on its own ("Überlegungsgleichgewicht (reflective equilibrium)" → three keys).
 */
export function nameKeys(name: string): string[] {
  const keys = new Set<string>();
  const add = (s: string) => {
    const k = normalizeName(s);
    if (k.length >= 2) keys.add(k);
  };
  add(name);
  add(name.replace(/\([^)]*\)|\[[^\]]*\]/g, " "));
  for (const m of name.matchAll(/\(([^)]*)\)|\[([^\]]*)\]/g)) add(m[1] ?? m[2] ?? "");
  // "Standards vs. guides" and "Standards / guides" keep their main part before a colon or dash.
  const head = name.split(/\s[:–—-]\s|:\s/)[0];
  if (head && head !== name) add(head);
  return [...keys];
}

/** Whether two names mean the same concept by any of their forms. */
export function sameName(a: string, b: string): boolean {
  const kb = new Set(nameKeys(b));
  return nameKeys(a).some((k) => kb.has(k));
}

const STOP = new Set(
  "the and for with from into that this what how why when der die das und oder mit von fur fuer ein eine einer eines den dem des ist sind als auf aus bei zum zur nach uber ueber vs".split(
    " ",
  ),
);

/** Words that carry meaning, for a rough topic overlap. */
export function tokens(s: string): Set<string> {
  return new Set(
    normalizeName(s)
      .split(" ")
      .filter((w) => w.length > 2 && !STOP.has(w))
      // A crude stem, so "chapters" meets "chapter" and "Prinzipien" meets "Prinzip".
      .map((w) => (w.length > 5 ? w.slice(0, Math.max(5, w.length - 2)) : w)),
  );
}

function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

export interface Candidate {
  id: string;
  name: string;
  definition: string;
  /** The researcher's topic it came from. */
  topic: string;
}

export interface OutlineDraft {
  chapters: { title: string; summary: string; concepts: string[] }[];
  dropped: { id?: string | null; name?: string | null; reason: string }[];
}

export interface Assignment {
  /** Candidate ids per chapter, in the outline's order. */
  chapters: string[][];
  /** Candidates left out, with the code and the model's words. */
  dropped: { id: string; code: "out_of_scope"; reason: string | null }[];
  /** How each candidate found its chapter (tests and logs). */
  how: Map<string, "id" | "name" | "fitted">;
}

/**
 * Turns the outline the model wrote into candidate ids per chapter: by id first, then by a tolerant
 * name match. The model's own drops are honoured (out of scope). Every other candidate the outline
 * left out goes to the chapter it overlaps most with (its definition and topic against the chapter's
 * title, summary and concepts), unless the brief lists it as a later module: then it is dropped.
 */
export function assignCandidates(
  candidates: Candidate[],
  outline: OutlineDraft,
  later: string[],
): Assignment {
  const byId = new Map(candidates.map((c) => [c.id.toLowerCase(), c]));
  const find = (ref: string): { c: Candidate; how: "id" | "name" } | null => {
    const trimmed = ref.trim();
    const id = /^\[?([a-z]?\d+)\]?$/i.exec(trimmed)?.[1]?.toLowerCase();
    const direct = byId.get(trimmed.toLowerCase()) ?? (id ? byId.get(id) : undefined);
    if (direct) return { c: direct, how: "id" };
    // "c4: Name" or "Name (c4)"
    const embedded = /\b(c\d+)\b/i.exec(trimmed)?.[1]?.toLowerCase();
    const viaEmbedded = embedded ? byId.get(embedded) : undefined;
    if (viaEmbedded) return { c: viaEmbedded, how: "id" };
    const named = candidates.find((c) => sameName(c.name, trimmed));
    return named ? { c: named, how: "name" } : null;
  };

  const taken = new Set<string>();
  const how = new Map<string, "id" | "name" | "fitted">();
  const chapters = outline.chapters.map((ch) => {
    const ids: string[] = [];
    for (const ref of ch.concepts) {
      const hit = find(ref);
      if (!hit || taken.has(hit.c.id)) continue;
      taken.add(hit.c.id);
      how.set(hit.c.id, hit.how);
      ids.push(hit.c.id);
    }
    return ids;
  });

  const dropped: Assignment["dropped"] = [];
  for (const d of outline.dropped) {
    const hit = (d.id ? find(d.id) : null) ?? (d.name ? find(d.name) : null);
    if (!hit || taken.has(hit.c.id)) continue;
    taken.add(hit.c.id);
    dropped.push({ id: hit.c.id, code: "out_of_scope", reason: d.reason || null });
  }

  const laterKeys = later.map((l) => ({ text: l, key: normalizeName(l) }));
  const chapterWords = outline.chapters.map((ch, i) => {
    const words = tokens(`${ch.title} ${ch.summary}`);
    for (const id of chapters[i] ?? []) {
      const c = byId.get(id.toLowerCase());
      if (c) for (const w of tokens(c.name)) words.add(w);
    }
    return { title: tokens(ch.title), words };
  });

  for (const c of candidates) {
    if (taken.has(c.id)) continue;
    const key = normalizeName(c.name);
    // Only clear cases: the candidate is named like a later module, or carries its whole name.
    const isLater = laterKeys.find((l) => l.key.length > 2 && ` ${key} `.includes(` ${l.key} `));
    if (isLater) {
      dropped.push({ id: c.id, code: "out_of_scope", reason: isLater.text });
      continue;
    }
    if (chapters.length === 0) continue;
    const own = tokens(`${c.name} ${c.definition}`);
    const topic = tokens(c.topic);
    let best = 0;
    let bestScore = -1;
    for (const [i, ch] of chapterWords.entries()) {
      const score = 2 * overlap(own, ch.words) + overlap(topic, ch.title) * 3 + overlap(topic, ch.words);
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    }
    chapters[best]?.push(c.id);
    how.set(c.id, "fitted");
  }
  return { chapters, dropped, how };
}
