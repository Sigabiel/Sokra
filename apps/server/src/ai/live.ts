import { GoogleGenAI } from "@google/genai";
import type { ModelSpec } from "@sokra/shared";
import type { SettingsStore } from "../settings/store.ts";
import { ProviderError, parseSpec, requireReady } from "./providers.ts";

/**
 * Realtime voice runs in the browser, straight to Gemini Live. The browser never gets the API key:
 * the server hands out a short-lived token for one session. @google/genai creates these tokens on
 * v1alpha only.
 */
export const LIVE_API_VERSION = "v1alpha";

export interface LiveToken {
  token: string;
  apiVersion: string;
  model: string;
}

export type LiveTokenFactory = (store: SettingsStore, spec: ModelSpec) => Promise<LiveToken>;

export const createLiveToken: LiveTokenFactory = async (store, spec) => {
  const { provider, model } = parseSpec(spec);
  if (provider !== "google") {
    throw new ProviderError("bad_spec", `Voice needs a Gemini Live model, got ${spec}`);
  }
  const { key } = requireReady(store, "google");
  const ai = new GoogleGenAI({ apiKey: key ?? "", httpOptions: { apiVersion: LIVE_API_VERSION } });
  const token = await ai.authTokens.create({
    config: {
      uses: 1,
      expireTime: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      newSessionExpireTime: new Date(Date.now() + 60 * 1000).toISOString(),
    },
  });
  if (!token.name) throw new Error("Gemini returned no token");
  return { token: token.name, apiVersion: LIVE_API_VERSION, model };
};
