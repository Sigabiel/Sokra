import { join } from "node:path";

/** Turns text into unit-length vectors. Documents and queries are embedded differently (prompts). */
export interface Embedder {
  /** Stored with every vector, so a model switch is detected and everything is re-embedded. */
  readonly model: string;
  readonly dims: number;
  /** Loads the model (downloading it on first use); `onProgress` gets 0…1. */
  load(onProgress?: (fraction: number) => void): Promise<void>;
  embed(texts: string[], kind: "query" | "document"): Promise<Float32Array[]>;
}

/**
 * EmbeddingGemma 300M, multilingual (100+ languages), run locally through ONNX Runtime. About
 * 310 MB (8-bit weights), downloaded once from Hugging Face into `<data>/models`. Local on purpose:
 * a switch of chat provider never forces re-indexing, and material never leaves the device for it.
 */
export class LocalEmbedder implements Embedder {
  readonly model = "onnx-community/embeddinggemma-300m-ONNX:q8";
  readonly dims = 768;
  private extractor: ((texts: string[], options: object) => Promise<{ tolist(): number[][] }>) | null = null;
  private loading: Promise<void> | null = null;

  constructor(private readonly dataDir: string) {}

  load(onProgress?: (fraction: number) => void): Promise<void> {
    this.loading ??= this.doLoad(onProgress).catch((error) => {
      this.loading = null;
      throw error;
    });
    return this.loading;
  }

  private async doLoad(onProgress?: (fraction: number) => void) {
    const { pipeline, env } = await import("@huggingface/transformers");
    env.cacheDir = join(this.dataDir, "models");
    // Bytes per file, summed: the model is several files whose sizes arrive as they start.
    const files = new Map<string, { loaded: number; total: number }>();
    const extractor = await pipeline("feature-extraction", "onnx-community/embeddinggemma-300m-ONNX", {
      dtype: "q8",
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status !== "progress" || !p.file || !p.total) return;
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
        let loaded = 0;
        let total = 0;
        for (const f of files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        onProgress?.(total ? loaded / total : 0);
      },
    });
    this.extractor = extractor as unknown as typeof this.extractor;
  }

  async embed(texts: string[], kind: "query" | "document"): Promise<Float32Array[]> {
    await this.load();
    if (!this.extractor) throw new Error("Embedding model not loaded");
    // EmbeddingGemma's prompts for retrieval: queries and documents are embedded differently.
    const prompted = texts.map((t) =>
      kind === "query" ? `task: search result | query: ${t}` : `title: none | text: ${t}`,
    );
    const output = await this.extractor(prompted, { pooling: "mean", normalize: true });
    return output.tolist().map((v) => Float32Array.from(v));
  }
}
