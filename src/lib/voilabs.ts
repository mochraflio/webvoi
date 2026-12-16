import fs from "fs";
import path from "path";

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface VoiModelInfo {
  id: string;
  ownedBy?: string;
  supportsReasoning?: boolean;
  supportsVision?: boolean;
  contextLength?: number;
}

export interface VoiLabsStatus {
  isConfigured: boolean;
  connected: boolean;
  baseUrl: string;
  models: VoiModelInfo[];
  configuredModel: string;
  error?: string;
}

export interface ContextBuildOptions {
  question: string;
  history?: ChatHistoryMessage[];
  systemPrompt?: string;
  pinnedMemory?: string;
  conversationSummary?: string;
  maxHistoryMessages?: number | null;
  modelContextLength?: number;
  maxOutputTokens?: number | null;
}

export interface BuiltChatPayload {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  includedMessages: number;
  totalMessages: number;
  estimatedInputTokens: number;
  modelContextLength: number;
}

export const DEFAULT_VOI_BASE_URL = "https://ai.voi.co.id/v1";
export const DEFAULT_VOI_MODEL_ID = "deepseek-v4.1-flash-1017";
export const DEFAULT_CONTEXT_LENGTH = 128000;
export const DEFAULT_MAX_HISTORY_MESSAGES = 60;
export const DEFAULT_SYSTEM_PROMPT =
  "Kamu adalah asisten AI yang cerdas, ramah, akurat, dan membantu. Berikan jawaban yang jelas, ringkas atau mendalam sesuai kebutuhan, gunakan format Markdown untuk struktur dan blok kode, serta ikuti bahasa pengguna.";

function isPlaceholderValue(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    !lower ||
    lower.includes("isi_api_key") ||
    lower.includes("your_") ||
    lower.includes("changeme")
  );
}

/** Estimasi konservatif jumlah token dari string (~3.5 karakter per token + overhead). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5) + 4;
}

/** Membaca file .env.local secara langsung sebagai fallback sinkronisasi runtime. */
function readEnvLocalMap(): Record<string, string> {
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) return {};
    const raw = fs.readFileSync(envPath, "utf8");
    const map: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
      map[key] = val;
    }
    return map;
  } catch {
    return {};
  }
}

/** Membaca konfigurasi VoiLabs Cloud API dari environment (.env.local / process.env). */
export function getVoiLabsConfig() {
  const fileEnv = readEnvLocalMap();
  const rawBaseUrl = (
    process.env.VOI_BASE_URL ||
    fileEnv.VOI_BASE_URL ||
    DEFAULT_VOI_BASE_URL
  ).trim();
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");

  const envApiKey = (process.env.VOI_API_KEY || "").trim();
  const fileApiKey = (fileEnv.VOI_API_KEY || "").trim();
  const apiKey = !isPlaceholderValue(envApiKey) ? envApiKey : fileApiKey;

  const rawModelIds = (
    process.env.VOI_MODEL_ID ||
    fileEnv.VOI_MODEL_ID ||
    DEFAULT_VOI_MODEL_ID
  ).trim();

  const configuredModels = rawModelIds
    .split(",")
    .map((m) => m.trim())
    .filter((m) => m && !isPlaceholderValue(m));

  const isConfigured = !isPlaceholderValue(apiKey);

  return {
    baseUrl,
    apiKey,
    configuredModels,
    defaultModel: configuredModels[0] || DEFAULT_VOI_MODEL_ID,
    isConfigured,
  };
}

/** Menyimpan konfigurasi VoiLabs ke .env.local dan memperbarui process.env secara langsung. */
export function saveVoiLabsConfig(params: {
  baseUrl?: string;
  apiKey?: string;
  modelId?: string;
}) {
  const envPath = path.join(process.cwd(), ".env.local");
  const existingLines = fs.existsSync(envPath)
    ? fs.readFileSync(envPath, "utf8").split(/\r?\n/)
    : [];

  const updates: Record<string, string> = {};
  if (params.baseUrl?.trim()) {
    const cleanUrl = params.baseUrl.trim().replace(/\/+$/, "");
    updates.VOI_BASE_URL = cleanUrl;
    process.env.VOI_BASE_URL = cleanUrl;
  }
  if (params.apiKey !== undefined && params.apiKey.trim()) {
    const cleanKey = params.apiKey.trim();
    updates.VOI_API_KEY = cleanKey;
    process.env.VOI_API_KEY = cleanKey;
  }
  if (params.modelId?.trim()) {
    const cleanModel = params.modelId.trim();
    updates.VOI_MODEL_ID = cleanModel;
    process.env.VOI_MODEL_ID = cleanModel;
  }

  const seenKeys = new Set<string>();
  const nextLines = existingLines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return line;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) return line;
    const key = trimmed.slice(0, eqIdx).trim();
    if (key in updates) {
      seenKeys.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });

  for (const [key, val] of Object.entries(updates)) {
    if (!seenKeys.has(key)) {
      nextLines.push(`${key}=${val}`);
    }
  }

  fs.writeFileSync(envPath, nextLines.join("\n").replace(/\n+$/, "\n"), "utf8");
}

/** Mengecek status koneksi & daftar model yang tersedia pada API VoiLabs. */
export async function checkVoiLabsStatus(): Promise<VoiLabsStatus> {
  const { baseUrl, apiKey, configuredModels, defaultModel, isConfigured } =
    getVoiLabsConfig();

  const fallbackModels: VoiModelInfo[] = configuredModels.map((id) => ({ id }));

  try {
    const headers: Record<string, string> = {};
    if (isConfigured) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(`${baseUrl}/models`, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    const remoteModels: VoiModelInfo[] = Array.isArray(data?.data)
      ? data.data
          .filter(
            (m: { id?: unknown; mode?: unknown }) =>
              typeof m?.id === "string" &&
              m.id.length > 0 &&
              m.mode !== "decision"
          )
          .map(
            (m: {
              id: string;
              owned_by?: string;
              supports_reasoning?: boolean;
              supports_vision?: boolean;
              context_length?: number;
            }) => ({
              id: m.id,
              ownedBy: m.owned_by,
              supportsReasoning: Boolean(m.supports_reasoning),
              supportsVision: Boolean(m.supports_vision),
              contextLength:
                typeof m.context_length === "number"
                  ? m.context_length
                  : undefined,
            })
          )
      : [];

    const remoteMap = new Map<string, VoiModelInfo>(
      remoteModels.map((m) => [m.id, m])
    );

    const mergedModels: VoiModelInfo[] = [];
    const seen = new Set<string>();

    for (const id of configuredModels) {
      if (!seen.has(id)) {
        seen.add(id);
        mergedModels.push(remoteMap.get(id) || { id });
      }
    }
    for (const m of remoteModels) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        mergedModels.push(m);
      }
    }

    return {
      isConfigured,
      connected: isConfigured,
      baseUrl,
      models: mergedModels.length > 0 ? mergedModels : fallbackModels,
      configuredModel:
        defaultModel || mergedModels[0]?.id || DEFAULT_VOI_MODEL_ID,
    };
  } catch (err: unknown) {
    return {
      isConfigured,
      connected: false,
      baseUrl,
      models: fallbackModels,
      configuredModel: defaultModel,
      error:
        err instanceof Error ? err.message : "Gagal terhubung ke VoiLabs API",
    };
  }
}

/**
 * Menyusun payload messages dengan memori tersemat, ringkasan konteks,
 * batas histori yang dapat diperbesar/diatur, dan pemangkasan otomatis sesuai token budget model.
 */
export function buildChatMessages(
  params: ContextBuildOptions
): BuiltChatPayload {
  const baseSystem =
    (params.systemPrompt || "").trim() || DEFAULT_SYSTEM_PROMPT;
  const pinnedMemory = (params.pinnedMemory || "").trim();
  const conversationSummary = (params.conversationSummary || "").trim();

  const systemParts = [baseSystem];
  if (pinnedMemory) {
    systemParts.push(
      `\n[MEMORI TETAP / KARAKTER, LATAR & ATURAN KONSISTEN]\n${pinnedMemory}`
    );
  }
  if (conversationSummary) {
    systemParts.push(
      `\n[RINGKASAN KONTEKS & ALUR SEBELUMNYA]\n${conversationSummary}`
    );
  }
  const systemContent = systemParts.join("\n");

  const validHistory = (params.history || [])
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
    )
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));

  const totalMessages = validHistory.length;

  // maxHistoryMessages === 0 atau null berarti mode penuh (hanya dibatasi oleh context_length model)
  const cappedHistory =
    typeof params.maxHistoryMessages === "number" &&
    params.maxHistoryMessages > 0
      ? validHistory.slice(-params.maxHistoryMessages)
      : validHistory;

  const modelContextLength =
    typeof params.modelContextLength === "number" &&
    params.modelContextLength >= 4096
      ? params.modelContextLength
      : DEFAULT_CONTEXT_LENGTH;

  const reservedOutput =
    typeof params.maxOutputTokens === "number" && params.maxOutputTokens > 0
      ? Math.min(params.maxOutputTokens, Math.floor(modelContextLength * 0.4))
      : Math.min(8192, Math.floor(modelContextLength * 0.15));

  const maxInputBudget = Math.max(2048, modelContextLength - reservedOutput);

  const systemTokens = estimateTokens(systemContent);
  const questionTokens = estimateTokens(params.question);
  let usedTokens = systemTokens + questionTokens;

  // Ambil dari pesan terbaru ke terlama selama masih masuk token budget
  const selectedHistory: Array<{
    role: "user" | "assistant";
    content: string;
  }> = [];
  for (let i = cappedHistory.length - 1; i >= 0; i--) {
    const msg = cappedHistory[i];
    const msgTokens = estimateTokens(msg.content);
    if (usedTokens + msgTokens > maxInputBudget) {
      break;
    }
    usedTokens += msgTokens;
    selectedHistory.unshift(msg);
  }

  return {
    messages: [
      { role: "system", content: systemContent },
      ...selectedHistory,
      { role: "user", content: params.question },
    ],
    includedMessages: selectedHistory.length,
    totalMessages,
    estimatedInputTokens: usedTokens,
    modelContextLength,
  };
}

export interface ChatRequestParams extends ContextBuildOptions {
  model?: string;
  temperature?: number;
  topP?: number;
  frequencyPenalty?: number;
  signal?: AbortSignal;
}

function buildCompletionBody(params: ChatRequestParams, stream: boolean) {
  const { defaultModel } = getVoiLabsConfig();
  const selectedModel = params.model || defaultModel || DEFAULT_VOI_MODEL_ID;
  const built = buildChatMessages(params);

  const temperature =
    typeof params.temperature === "number" &&
    params.temperature >= 0 &&
    params.temperature <= 2
      ? params.temperature
      : 0.7;

  const topP =
    typeof params.topP === "number" && params.topP > 0 && params.topP <= 1
      ? params.topP
      : 0.9;

  const payload: Record<string, unknown> = {
    model: selectedModel,
    messages: built.messages,
    stream,
    temperature,
    top_p: topP,
  };

  if (
    typeof params.maxOutputTokens === "number" &&
    params.maxOutputTokens >= 128
  ) {
    payload.max_tokens = Math.floor(params.maxOutputTokens);
  }

  if (
    typeof params.frequencyPenalty === "number" &&
    params.frequencyPenalty > 0 &&
    params.frequencyPenalty <= 2
  ) {
    payload.frequency_penalty = params.frequencyPenalty;
  }

  return { selectedModel, built, payload };
}

/** Memanggil endpoint /chat/completions VoiLabs dalam mode SSE streaming. */
export async function getVoiLabsChatStream(
  params: ChatRequestParams
): Promise<{ response: Response; meta: BuiltChatPayload; model: string }> {
  const { baseUrl, apiKey, isConfigured } = getVoiLabsConfig();
  if (!isConfigured) {
    throw new Error(
      "VOI_API_KEY belum dikonfigurasi. Silakan isi API key di Pengaturan atau .env.local"
    );
  }

  const { selectedModel, built, payload } = buildCompletionBody(params, true);

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: params.signal,
  });

  return { response, meta: built, model: selectedModel };
}

/** Memanggil endpoint /chat/completions VoiLabs dalam mode non-streaming. */
export async function generateVoiLabsAnswer(params: ChatRequestParams): Promise<{
  answer: string;
  thinking?: string;
  model: string;
  meta: BuiltChatPayload;
}> {
  const { baseUrl, apiKey, isConfigured } = getVoiLabsConfig();
  if (!isConfigured) {
    throw new Error(
      "VOI_API_KEY belum dikonfigurasi. Silakan isi API key di Pengaturan atau .env.local"
    );
  }

  const { selectedModel, built, payload } = buildCompletionBody(params, false);

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: params.signal,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`VoiLabs API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const messageObj = data?.choices?.[0]?.message || {};
  const rawContent: string = messageObj.content || "";
  const reasoningContent: string =
    messageObj.reasoning_content || messageObj.reasoning || "";

  let thinking = reasoningContent.trim();
  let cleanAnswer = rawContent;
  const thinkMatch = rawContent.match(/<think>([\s\S]*?)<\/think>/i);
  if (thinkMatch) {
    thinking = thinking
      ? `${thinking}\n\n${thinkMatch[1].trim()}`
      : thinkMatch[1].trim();
    cleanAnswer = rawContent.replace(/<think>[\s\S]*?<\/think>/i, "").trim();
  }

  return {
    answer: cleanAnswer || "Maaf, tidak ada respons yang dihasilkan.",
    thinking: thinking || undefined,
    model: selectedModel,
    meta: built,
  };
}
