"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ArrowUp,
  Square,
  Sparkles,
  Bot,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  ExternalLink,
  Trash2,
  X,
  Search,
  Settings,
  KeyRound,
  Eye,
  EyeOff,
  RotateCcw,
  Brain,
  Wand2,
} from "lucide-react";
import MarkdownRenderer from "./markdown-renderer";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  thinking?: string;
  model?: string;
  timestamp: string;
}

interface SessionMemory {
  pinnedMemory: string;
  summary: string;
}

interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  memory?: SessionMemory;
  createdAt: string;
}

interface VoiModelInfo {
  id: string;
  ownedBy?: string;
  supportsReasoning?: boolean;
  supportsVision?: boolean;
  contextLength?: number;
}

interface VoiLabsStatus {
  isConfigured: boolean;
  connected: boolean;
  baseUrl: string;
  models: VoiModelInfo[];
  configuredModel: string;
  error?: string;
}

const LOCKED_MODEL_ID = "lora-deepseek-v4.1-flash-uncensored";
const DEFAULT_CONTEXT_LENGTH = 1048576;
const DEFAULT_SYSTEM_PROMPT =
  "Kamu adalah asisten AI yang cerdas, ramah, akurat, dan membantu. Berikan jawaban yang jelas, ringkas atau mendalam sesuai kebutuhan, gunakan format Markdown untuk struktur dan blok kode, serta ikuti bahasa pengguna.";

const SUGGESTED_PROMPTS = [
  "Jelaskan perbedaan REST API dan GraphQL secara ringkas",
  "Buatkan script Python untuk membaca file CSV",
  "Bantu rapikan email profesional untuk klien",
  "Berikan 5 ide project web portfolio yang menarik",
];

const DEFAULT_INITIAL_SESSION: ChatSession = {
  id: "session_default",
  title: "Chat Baru",
  messages: [],
  memory: { pinnedMemory: "", summary: "" },
  createdAt: "Hari ini",
};

const STORAGE_SESSIONS_KEY = "voilabs_chat_sessions_v1";
const STORAGE_PREFS_KEY = "voilabs_chat_prefs_v1";

function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 3.5) + 4;
}

function formatTokenCount(n: number): string {
  if (n >= 1000000) {
    return `${(n / 1048576).toFixed(2).replace(/\.00$/, "")}M`;
  }
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return String(n);
}

export default function ChatBox() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 768) {
      setSidebarOpen(true);
    }
  }, []);

  const [sessions, setSessions] = useState<ChatSession[]>([
    DEFAULT_INITIAL_SESSION,
  ]);
  const [currentSessionId, setCurrentSessionId] =
    useState<string>("session_default");

  const [inputMessage, setInputMessage] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState(LOCKED_MODEL_ID);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [modelSearch, setModelSearch] = useState("");

  const [status, setStatus] = useState<VoiLabsStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showMemoryModal, setShowMemoryModal] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryNotice, setSummaryNotice] = useState<string | null>(null);

  const [expandedThoughts, setExpandedThoughts] = useState<
    Record<string, boolean>
  >({});
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);

  // Assistant & Context Memory preferences (stored in localStorage)
  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_SYSTEM_PROMPT);
  const [temperature, setTemperature] = useState(0.7);
  const [frequencyPenalty, setFrequencyPenalty] = useState(0.0);
  const [maxHistoryMessages, setMaxHistoryMessages] = useState<number>(60); // 0 = Penuh (maks context_length)
  const [maxOutputTokens, setMaxOutputTokens] = useState<number>(0); // 0 = Auto (default provider)

  // VoiLabs API config form (saved to .env.local via /api/status)
  const [voiBaseUrl, setVoiBaseUrl] = useState("https://ai.voi.co.id/v1");
  const [voiApiKey, setVoiApiKey] = useState("");
  const [voiDefaultModel, setVoiDefaultModel] = useState(LOCKED_MODEL_ID);
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const modelMenuRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isStorageLoadedRef = useRef(false);

  // Load saved sessions & preferences from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SESSIONS_KEY);
      if (saved) {
        const parsed: ChatSession[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSessions(parsed);
          setCurrentSessionId(parsed[0].id);
        }
      }

      const savedPrefs = localStorage.getItem(STORAGE_PREFS_KEY);
      if (savedPrefs) {
        const prefs = JSON.parse(savedPrefs);
        // Model dikunci ke lora-deepseek-v4.1-flash-uncensored
        setSelectedModel(LOCKED_MODEL_ID);
        if (typeof prefs.systemPrompt === "string") {
          setSystemPrompt(prefs.systemPrompt);
        }
        if (typeof prefs.temperature === "number") {
          setTemperature(prefs.temperature);
        }
        if (typeof prefs.frequencyPenalty === "number") {
          setFrequencyPenalty(prefs.frequencyPenalty);
        }
        if (typeof prefs.maxHistoryMessages === "number") {
          setMaxHistoryMessages(prefs.maxHistoryMessages);
        }
        if (typeof prefs.maxOutputTokens === "number") {
          setMaxOutputTokens(prefs.maxOutputTokens);
        }
      }
    } catch {
      // Ignore storage errors
    } finally {
      isStorageLoadedRef.current = true;
    }
  }, []);

  // Persist sessions to localStorage (skip during active token streaming)
  useEffect(() => {
    if (!isStorageLoadedRef.current || streamingId) return;
    if (sessions.length > 0) {
      try {
        localStorage.setItem(STORAGE_SESSIONS_KEY, JSON.stringify(sessions));
      } catch {
        // Ignore
      }
    }
  }, [sessions, streamingId]);

  // Persist preferences to localStorage
  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    try {
      localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({
          selectedModel,
          systemPrompt,
          temperature,
          frequencyPenalty,
          maxHistoryMessages,
          maxOutputTokens,
        })
      );
    } catch {
      // Ignore
    }
  }, [
    selectedModel,
    systemPrompt,
    temperature,
    frequencyPenalty,
    maxHistoryMessages,
    maxOutputTokens,
  ]);

  // Fetch VoiLabs status on mount & close model menu on outside click
  useEffect(() => {
    fetchSystemStatus();

    const handleClickOutside = (e: MouseEvent) => {
      if (
        modelMenuRef.current &&
        !modelMenuRef.current.contains(e.target as Node)
      ) {
        setShowModelMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Smart auto-scroll: smooth when switching/starting, instant & only near bottom while streaming
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (!streamingId || distanceFromBottom < 180) {
      messagesEndRef.current?.scrollIntoView({
        behavior: streamingId ? "auto" : "smooth",
      });
    }
  }, [sessions, currentSessionId, isSending, streamingId]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(
        textareaRef.current.scrollHeight,
        200
      )}px`;
    }
  }, [inputMessage]);

  const fetchSystemStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch("/api/status");
      const data: { voilabs: VoiLabsStatus } = await res.json();
      if (data.voilabs) {
        setStatus(data.voilabs);
        setVoiBaseUrl(data.voilabs.baseUrl || "https://ai.voi.co.id/v1");
        setVoiDefaultModel(LOCKED_MODEL_ID);
        setSelectedModel(LOCKED_MODEL_ID);
      }
    } catch {
      // Ignore
    } finally {
      setLoadingStatus(false);
    }
  };

  const handleSessionSelect = (id: string) => {
    setCurrentSessionId(id);
    setSummaryNotice(null);
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const createNewChat = () => {
    const newId = `session_${Date.now()}`;
    const newSession: ChatSession = {
      id: newId,
      title: "Chat Baru",
      messages: [],
      memory: { pinnedMemory: "", summary: "" },
      createdAt: new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "short",
      }),
    };
    setSessions((prev) => [newSession, ...prev]);
    setCurrentSessionId(newId);
    setInputMessage("");
    setSummaryNotice(null);
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const deleteSession = (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = sessions.filter((s) => s.id !== sessionId);
    if (remaining.length > 0) {
      setSessions(remaining);
      if (currentSessionId === sessionId) {
        setCurrentSessionId(remaining[0].id);
      }
    } else {
      const freshId = `session_${Date.now()}`;
      setSessions([
        {
          id: freshId,
          title: "Chat Baru",
          messages: [],
          memory: { pinnedMemory: "", summary: "" },
          createdAt: "Hari ini",
        },
      ]);
      setCurrentSessionId(freshId);
    }
  };

  const currentSession =
    sessions.find((s) => s.id === currentSessionId) ||
    sessions[0] ||
    DEFAULT_INITIAL_SESSION;
  const currentMessages = currentSession?.messages || [];
  const currentMemory: SessionMemory = currentSession?.memory || {
    pinnedMemory: "",
    summary: "",
  };

  const activeModelInfo = useMemo(() => {
    return (status?.models || []).find((m) => m.id === selectedModel);
  }, [status?.models, selectedModel]);

  const activeModelContextLength =
    activeModelInfo?.contextLength || DEFAULT_CONTEXT_LENGTH;

  // Hitung estimasi token konteks yang aktif dipakai sesi saat ini
  const contextUsageStats = useMemo(() => {
    const validMsgs = currentMessages.filter((m) => m.content.trim().length > 0);
    const totalMessages = validMsgs.length;
    const capped =
      maxHistoryMessages > 0
        ? validMsgs.slice(-maxHistoryMessages)
        : validMsgs;

    const reservedOutput =
      maxOutputTokens > 0
        ? Math.min(maxOutputTokens, Math.floor(activeModelContextLength * 0.4))
        : Math.min(8192, Math.floor(activeModelContextLength * 0.15));
    const maxBudget = Math.max(2048, activeModelContextLength - reservedOutput);

    let usedTokens =
      estimateTextTokens(systemPrompt) +
      estimateTextTokens(currentMemory.pinnedMemory) +
      estimateTextTokens(currentMemory.summary);

    let includedMessages = 0;
    for (let i = capped.length - 1; i >= 0; i--) {
      const t = estimateTextTokens(capped[i].content);
      if (usedTokens + t > maxBudget) break;
      usedTokens += t;
      includedMessages++;
    }

    const percent = Math.min(
      100,
      Math.round((usedTokens / activeModelContextLength) * 1000) / 10
    );

    return {
      usedTokens,
      includedMessages,
      totalMessages,
      percent,
      hasCustomMemory: Boolean(
        currentMemory.pinnedMemory.trim() || currentMemory.summary.trim()
      ),
    };
  }, [
    currentMessages,
    maxHistoryMessages,
    maxOutputTokens,
    activeModelContextLength,
    systemPrompt,
    currentMemory.pinnedMemory,
    currentMemory.summary,
  ]);

  const updateCurrentSessionMemory = (patch: Partial<SessionMemory>) => {
    const targetId = currentSession.id;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetId
          ? {
              ...s,
              memory: {
                pinnedMemory: s.memory?.pinnedMemory || "",
                summary: s.memory?.summary || "",
                ...patch,
              },
            }
          : s
      )
    );
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const handleSendMessage = async (
    textToSend?: string,
    baseMessagesOverride?: Message[]
  ) => {
    const q = (textToSend ?? inputMessage).trim();
    if (!q || isSending) return;

    const targetSessionId = currentSession.id;
    const baseMessages = baseMessagesOverride ?? currentMessages;

    const userMessage: Message = {
      id: `usr_${Date.now()}`,
      role: "user",
      content: q,
      timestamp: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    const updatedMessages = [...baseMessages, userMessage];
    const newTitle =
      baseMessages.length === 0
        ? q.slice(0, 32) + (q.length > 32 ? "..." : "")
        : currentSession.title || "Chat Baru";

    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetSessionId
          ? { ...s, title: newTitle, messages: updatedMessages }
          : s
      )
    );

    if (!textToSend) setInputMessage("");
    setIsSending(true);

    const assistantId = `asst_${Date.now()}`;
    setStreamingId(assistantId);
    const assistantPlaceholder: Message = {
      id: assistantId,
      role: "assistant",
      content: "",
      thinking: "",
      model: selectedModel,
      timestamp: new Date().toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetSessionId
          ? { ...s, messages: [...updatedMessages, assistantPlaceholder] }
          : s
      )
    );

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const historyPayload = baseMessages
        .filter((m) => !m.id.startsWith("err_") && m.content.trim().length > 0)
        .map((m) => ({
          role: m.role,
          content: m.content,
        }));

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          question: q,
          model: selectedModel,
          history: historyPayload,
          systemPrompt,
          pinnedMemory: currentMemory.pinnedMemory,
          conversationSummary: currentMemory.summary,
          maxHistoryMessages,
          modelContextLength: activeModelContextLength,
          maxOutputTokens: maxOutputTokens > 0 ? maxOutputTokens : undefined,
          temperature,
          frequencyPenalty:
            frequencyPenalty > 0 ? frequencyPenalty : undefined,
          stream: true,
        }),
      });

      if (!res.ok) {
        let serverError = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson?.error) serverError = errJson.error;
        } catch {
          // Ignore
        }
        throw new Error(serverError);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error("Gagal membaca stream respons");
      }

      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedContent = "";
      let accumulatedThinking = "";

      const processClientChunk = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        try {
          const chunk = JSON.parse(trimmed);
          if (chunk.type === "thinking" && typeof chunk.text === "string") {
            accumulatedThinking += chunk.text;
            setSessions((prev) =>
              prev.map((s) =>
                s.id === targetSessionId
                  ? {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === assistantId
                          ? { ...m, thinking: accumulatedThinking }
                          : m
                      ),
                    }
                  : s
              )
            );
          } else if (
            chunk.type === "token" &&
            typeof chunk.text === "string"
          ) {
            accumulatedContent += chunk.text;
            setSessions((prev) =>
              prev.map((s) =>
                s.id === targetSessionId
                  ? {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === assistantId
                          ? { ...m, content: accumulatedContent }
                          : m
                      ),
                    }
                  : s
              )
            );
          } else if (chunk.type === "done") {
            const finalContent =
              typeof chunk.answer === "string" && chunk.answer.length > 0
                ? chunk.answer
                : accumulatedContent;
            const finalThinking =
              typeof chunk.thinking === "string" && chunk.thinking.length > 0
                ? chunk.thinking
                : accumulatedThinking;
            accumulatedContent = finalContent;
            accumulatedThinking = finalThinking;
            setSessions((prev) =>
              prev.map((s) =>
                s.id === targetSessionId
                  ? {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === assistantId
                          ? {
                              ...m,
                              content: finalContent,
                              thinking: finalThinking || undefined,
                            }
                          : m
                      ),
                    }
                  : s
              )
            );
          }
        } catch {
          // Ignore incomplete chunks
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          processClientChunk(line);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        processClientChunk(buffer);
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "AbortError") {
        return;
      }

      const errMessage: Message = {
        id: `err_${Date.now()}`,
        role: "assistant",
        content: `⚠️ Terjadi kendala: ${
          err instanceof Error ? err.message : "Gagal memproses permintaan"
        }`,
        model: selectedModel,
        timestamp: new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };

      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? { ...s, messages: [...updatedMessages, errMessage] }
            : s
        )
      );
    } finally {
      abortControllerRef.current = null;
      setStreamingId(null);
      setIsSending(false);
    }
  };

  const handleCopyMessage = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedMessageId(id);
    setTimeout(() => setCopiedMessageId(null), 2000);
  };

  const handleRegenerateLast = () => {
    if (isSending || currentMessages.length === 0) return;
    const lastUserIdx = [...currentMessages]
      .map((m) => m.role)
      .lastIndexOf("user");
    if (lastUserIdx === -1) return;

    const lastUserMsg = currentMessages[lastUserIdx];
    const baseMessages = currentMessages.slice(0, lastUserIdx);
    handleSendMessage(lastUserMsg.content, baseMessages);
  };

  const handleSummarizeConversation = async () => {
    const validMsgs = currentMessages.filter(
      (m) => !m.id.startsWith("err_") && m.content.trim().length > 0
    );
    if (validMsgs.length === 0 || isSummarizing) return;

    setIsSummarizing(true);
    setSummaryNotice(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "summarize",
          model: selectedModel,
          modelContextLength: activeModelContextLength,
          conversationSummary: currentMemory.summary,
          history: validMsgs.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal meringkas percakapan");
      }
      if (data.summary) {
        updateCurrentSessionMemory({ summary: data.summary });
        setSummaryNotice("Ringkasan konteks berhasil diperbarui oleh AI.");
      }
    } catch (err: unknown) {
      setSummaryNotice(
        `Error: ${err instanceof Error ? err.message : "Gagal meringkas"}`
      );
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleSaveVoiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    setConfigNotice(null);

    try {
      const res = await fetch("/api/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: voiBaseUrl,
          apiKey: voiApiKey || undefined,
          modelId: LOCKED_MODEL_ID,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan konfigurasi");

      if (data.voilabs) {
        setStatus(data.voilabs);
        setVoiDefaultModel(LOCKED_MODEL_ID);
        setSelectedModel(LOCKED_MODEL_ID);
      }

      setVoiApiKey("");
      setConfigNotice({
        type: "success",
        text: data.voilabs?.isConfigured
          ? "Konfigurasi VoiLabs berhasil disimpan ke .env.local dan siap digunakan."
          : "Pengaturan tersimpan, namun VOI_API_KEY masih belum diisi.",
      });
    } catch (err: unknown) {
      setConfigNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal menyimpan konfigurasi",
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const filteredModels = (status?.models || []).filter((m) => {
    if (!modelSearch.trim()) return true;
    const q = modelSearch.toLowerCase();
    return (
      m.id.toLowerCase().includes(q) ||
      (m.ownedBy || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex h-screen h-[100dvh] w-full bg-[#09090b] text-zinc-100 overflow-hidden font-sans selection:bg-zinc-800 selection:text-zinc-100 relative">
      {/* Mobile Drawer Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 md:hidden transition-opacity"
          aria-label="Tutup Menu"
        />
      )}

      {/* 1. COLLAPSIBLE SIDEBAR */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 md:static md:z-20 transition-all duration-300 ease-in-out flex flex-col h-full bg-[#0c0c0e] border-r border-zinc-800/80 shrink-0 select-none overflow-hidden ${
          sidebarOpen
            ? "w-[280px] sm:w-[260px] translate-x-0 shadow-2xl md:shadow-none"
            : "-translate-x-full w-[280px] sm:w-[260px] md:w-0 md:-translate-x-full pointer-events-none md:pointer-events-auto"
        }`}
      >
        <div className="p-3 flex items-center justify-between border-b border-zinc-800/80">
          <div className="flex items-center gap-2.5 px-1">
            <div className="w-8 h-8 rounded-xl bg-zinc-800/90 border border-zinc-700/80 flex items-center justify-center text-zinc-200 shadow-sm">
              <Bot className="w-4 h-4 text-zinc-200" />
            </div>
            <div className="flex flex-col">
              <span className="font-semibold text-xs tracking-tight text-zinc-100">
                VoiLabs AI Chat
              </span>
              <span className="text-[10px] font-mono text-zinc-400 tracking-wider uppercase">
                Cloud Chat Box
              </span>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition cursor-pointer"
            title="Tutup Sidebar"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        {/* New Chat Button */}
        <div className="p-3">
          <button
            onClick={createNewChat}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800/90 border border-zinc-800 text-xs font-medium text-zinc-200 transition shadow-sm group cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Plus className="w-4 h-4 text-zinc-400 group-hover:text-zinc-100" />
              <span>Chat Baru</span>
            </div>
            <kbd className="text-[10px] text-zinc-500 font-mono bg-zinc-800/50 px-1.5 py-0.5 rounded border border-zinc-700/50">
              New
            </kbd>
          </button>
        </div>

        {/* Chat History List */}
        <div className="flex-1 overflow-y-auto px-3 space-y-1">
          <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Riwayat Chat
          </div>
          {sessions.map((sess) => {
            const isActive = sess.id === currentSessionId;
            return (
              <div
                key={sess.id}
                onClick={() => handleSessionSelect(sess.id)}
                className={`group flex items-center justify-between px-2.5 py-2 rounded-xl text-xs cursor-pointer transition ${
                  isActive
                    ? "bg-zinc-800/80 text-zinc-100 font-medium border border-zinc-700/60"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate">{sess.title}</span>
                </div>
                {sessions.length > 1 && (
                  <button
                    onClick={(e) => deleteSession(sess.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:text-red-400 rounded transition"
                    title="Hapus Chat"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-zinc-800/80 space-y-2 bg-[#09090b]/40">
          <button
            onClick={() => setShowMemoryModal(true)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800/90 border border-zinc-800 text-xs text-zinc-200 hover:text-white transition shadow-sm group cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-zinc-400 group-hover:text-zinc-100" />
              <span>Memori Konteks</span>
            </div>
            <span className="text-[10px] font-mono text-zinc-400 bg-zinc-800/80 px-1.5 py-0.5 rounded border border-zinc-700/60">
              {maxHistoryMessages === 0
                ? formatTokenCount(activeModelContextLength)
                : `${maxHistoryMessages} msg`}
            </span>
          </button>

          <button
            onClick={() => setShowSettingsModal(true)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800/90 border border-zinc-800 text-xs text-zinc-200 hover:text-white transition shadow-sm group cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-zinc-400 group-hover:text-zinc-100" />
              <span>Pengaturan API</span>
            </div>
            <span className="text-[10px] font-mono text-zinc-400 bg-zinc-800/80 px-1.5 py-0.5 rounded border border-zinc-700/60">
              VoiLabs
            </span>
          </button>

          {/* Status Pill */}
          <div className="pt-1.5 px-1 flex items-center justify-between text-[10px] text-zinc-500">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  status?.connected
                    ? "bg-emerald-400"
                    : status?.isConfigured
                    ? "bg-amber-400"
                    : "bg-red-400"
                }`}
              />
              <span>
                VoiLabs:{" "}
                {loadingStatus
                  ? "Memeriksa..."
                  : status?.connected
                  ? "Terhubung"
                  : status?.isConfigured
                  ? "Siap"
                  : "Belum Diatur"}
              </span>
            </div>
            <button
              onClick={fetchSystemStatus}
              disabled={loadingStatus}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
              title="Refresh Status VoiLabs"
            >
              <RefreshCw
                className={`w-3 h-3 ${loadingStatus ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>
      </aside>

      {/* 2. MAIN CHAT AREA */}
      <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#09090b]">
        {/* Top Header Navigation */}
        <header className="h-14 border-b border-zinc-800/80 flex items-center justify-between px-3 sm:px-6 bg-[#09090b]/85 backdrop-blur-md z-10 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {!sidebarOpen && (
              <button
                onClick={() => setSidebarOpen(true)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition cursor-pointer"
                title="Buka Sidebar"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="text-xs font-medium text-zinc-400 shrink-0 hidden sm:inline">
                VoiLabs Chat
              </span>
              <span className="text-zinc-600 shrink-0 hidden sm:inline">/</span>
              <span className="text-xs font-semibold text-zinc-200 truncate max-w-[140px] sm:max-w-[320px]">
                {currentSession?.title || "Chat Baru"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowMemoryModal(true)}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
              title="Kelola Memori Konteks & Kapasitas Token"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  contextUsageStats.hasCustomMemory || maxHistoryMessages === 0
                    ? "bg-emerald-400"
                    : "bg-zinc-500"
                }`}
              />
              <Brain className="w-3.5 h-3.5 text-zinc-400" />
              <span className="font-mono text-[11px]">
                {formatTokenCount(contextUsageStats.usedTokens)}/
                {formatTokenCount(activeModelContextLength)}
              </span>
            </button>

            <button
              onClick={() => setShowSettingsModal(true)}
              className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
              title="Pengaturan VoiLabs & Prompt"
            >
              <Settings className="w-3.5 h-3.5 text-zinc-400" />
              <span className="hidden sm:inline">Pengaturan</span>
            </button>
          </div>
        </header>

        {/* Message Feed Container */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-3 sm:px-6">
          <div className="max-w-3xl mx-auto py-4 sm:py-8">
            {/* EMPTY STATE */}
            {currentMessages.length === 0 ? (
              <div className="flex flex-col items-center justify-center min-h-[52vh] text-center px-3 py-6 sm:py-8 max-w-xl mx-auto">
                <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-200 mb-4 sm:mb-5 shadow-sm">
                  <Sparkles className="w-6 h-6 text-zinc-200" />
                </div>

                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-100 mb-2">
                  VoiLabs AI Chat
                </h1>

                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed mb-6 sm:mb-8">
                  Asisten AI cloud cepat dan responsif dari{" "}
                  <span className="text-zinc-200 font-medium">ai.voi.co.id</span>
                  . Mendukung konteks hingga{" "}
                  <span className="font-mono text-zinc-200">
                    {formatTokenCount(activeModelContextLength)}
                  </span>{" "}
                  token dengan memori tersemat &amp; ringkasan otomatis.
                </p>

                {!loadingStatus && status && !status.isConfigured && (
                  <button
                    type="button"
                    onClick={() => setShowSettingsModal(true)}
                    className="mb-6 px-4 py-2 rounded-full bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2 transition cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>API Key VoiLabs belum diatur — Klik untuk mengatur</span>
                  </button>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2 w-full max-w-lg">
                  {SUGGESTED_PROMPTS.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      onClick={() => handleSendMessage(promptText)}
                      className="text-[11px] sm:text-xs text-zinc-300 hover:text-white bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800/80 hover:border-zinc-700 rounded-full px-3.5 py-1.5 sm:px-4 sm:py-2 transition-colors cursor-pointer text-center"
                    >
                      {promptText}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* ACTIVE CHAT MESSAGES */
              <div className="space-y-6">
                {currentMessages.map((msg, idx) => {
                  const isLastAssistant =
                    msg.role === "assistant" &&
                    idx === currentMessages.length - 1;
                  return (
                    <div key={msg.id} className="space-y-2">
                      {msg.role === "user" ? (
                        /* USER MESSAGE BUBBLE */
                        <div className="flex justify-end">
                          <div className="max-w-[88%] sm:max-w-xl rounded-2xl sm:rounded-3xl bg-zinc-800/90 border border-zinc-700/60 text-zinc-100 px-4 py-2.5 sm:px-5 sm:py-3 text-xs sm:text-sm leading-relaxed shadow-sm break-words whitespace-pre-wrap">
                            {msg.content}
                          </div>
                        </div>
                      ) : (
                        /* ASSISTANT MESSAGE */
                        <div className="flex items-start gap-2.5 sm:gap-3.5 group">
                          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-zinc-800 border border-zinc-700/80 flex items-center justify-center text-zinc-200 shrink-0 mt-0.5 shadow-sm">
                            <Bot className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-zinc-200" />
                          </div>

                          <div className="flex-1 space-y-3 min-w-0">
                            {/* Message Header */}
                            <div className="flex items-center gap-2 text-xs text-zinc-400">
                              <span className="font-semibold text-zinc-200">
                                Assistant
                              </span>
                              {msg.model && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-zinc-400 truncate max-w-[170px] sm:max-w-none">
                                  {msg.model}
                                </span>
                              )}
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700/60 text-zinc-300 font-medium hidden sm:inline">
                                Cloud
                              </span>
                              <span className="text-[10px] text-zinc-500 ml-auto shrink-0">
                                {msg.timestamp}
                              </span>
                            </div>

                            {/* REASONING / THINKING ACCORDION */}
                            {msg.thinking && msg.thinking.trim().length > 0 && (
                              <div className="border border-zinc-800/90 rounded-xl bg-zinc-900/40 overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedThoughts((p) => ({
                                      ...p,
                                      [msg.id]: !p[msg.id],
                                    }))
                                  }
                                  className="w-full px-3 py-2 flex items-center justify-between text-xs text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5 text-zinc-400" />
                                    <span>Proses Penalaran AI</span>
                                  </div>
                                  {expandedThoughts[msg.id] ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                {expandedThoughts[msg.id] && (
                                  <div className="p-3 border-t border-zinc-800/80 bg-zinc-950/70 text-xs font-mono text-zinc-400 leading-relaxed whitespace-pre-wrap">
                                    {msg.thinking}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* ASSISTANT CONTENT BODY */}
                            {msg.content === "" && streamingId === msg.id ? (
                              <div className="flex items-center gap-2 text-xs text-zinc-400 py-1">
                                <RefreshCw className="w-3.5 h-3.5 animate-spin text-zinc-400" />
                                <span>Menghubungi VoiLabs Cloud...</span>
                              </div>
                            ) : (
                              <div className="relative">
                                <MarkdownRenderer content={msg.content} />
                                {streamingId === msg.id && (
                                  <span className="inline-block w-1.5 h-4 ml-1 bg-white animate-pulse align-middle" />
                                )}
                              </div>
                            )}

                            {/* MESSAGE ACTIONS TOOLBAR */}
                            {streamingId !== msg.id && msg.content && (
                              <div className="flex items-center gap-1 pt-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyMessage(msg.id, msg.content)
                                  }
                                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800/80 text-xs flex items-center gap-1 transition cursor-pointer"
                                  title="Salin Respons"
                                >
                                  {copiedMessageId === msg.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-[10px] text-emerald-400">
                                        Tersalin
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span className="text-[10px]">Salin</span>
                                    </>
                                  )}
                                </button>

                                {isLastAssistant && !isSending && (
                                  <button
                                    type="button"
                                    onClick={handleRegenerateLast}
                                    className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800/80 text-xs flex items-center gap-1 transition cursor-pointer"
                                    title="Buat Ulang Jawaban"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span className="text-[10px]">Ulangi</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        {/* 3. FLOATING PROMPT INPUT CAPSULE */}
        <div className="p-3 sm:p-6 bg-gradient-to-t from-[#09090b] via-[#09090b]/90 to-transparent shrink-0">
          <div className="max-w-3xl mx-auto">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="relative rounded-2xl sm:rounded-3xl border border-zinc-800/90 bg-zinc-900/95 shadow-2xl backdrop-blur-xl focus-within:border-zinc-700 focus-within:ring-1 focus-within:ring-zinc-700/40 transition-all"
            >
              <textarea
                ref={textareaRef}
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                rows={1}
                placeholder="Ketik pesan Anda di sini... (Enter untuk kirim, Shift+Enter baris baru)"
                disabled={isSending}
                className="w-full bg-transparent px-4 sm:px-5 pt-3 sm:pt-4 pb-11 sm:pb-12 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none resize-none max-h-36 sm:max-h-48"
              />

              {/* Bottom Inside Action Toolbar */}
              <div className="absolute left-3 right-3 bottom-2 sm:bottom-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="relative" ref={modelMenuRef}>
                    <button
                      type="button"
                      onClick={() => setShowModelMenu((prev) => !prev)}
                      disabled={isSending}
                      className="text-[10px] sm:text-[11px] font-mono text-zinc-300 hover:text-white bg-zinc-800/80 hover:bg-zinc-800 px-2.5 py-1 rounded-full border border-zinc-700/60 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                      title="Pilih Model VoiLabs Cloud"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          status?.connected
                            ? "bg-emerald-400"
                            : status?.isConfigured
                            ? "bg-amber-400"
                            : "bg-red-400"
                        }`}
                      />
                      <span className="truncate max-w-[120px] sm:max-w-[220px]">
                        {selectedModel}
                      </span>
                      <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-900/90 text-zinc-400 border border-zinc-700/50 hidden sm:inline">
                        {formatTokenCount(activeModelContextLength)}
                      </span>
                      <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
                    </button>

                    {/* Model Switcher Popover (Opens Upwards) */}
                    {showModelMenu && (
                      <div className="absolute bottom-full left-0 mb-2 w-72 sm:w-80 rounded-2xl bg-[#121215] border border-zinc-800 shadow-2xl p-2 z-50 flex flex-col max-h-80">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center justify-between">
                          <span>VoiLabs Cloud Models</span>
                          <span
                            className={`text-[9px] font-mono ${
                              status?.isConfigured
                                ? "text-emerald-400"
                                : "text-amber-400"
                            }`}
                          >
                            {status?.isConfigured ? "Siap" : "Key Belum Diatur"}
                          </span>
                        </div>

                        {/* Search model */}
                        <div className="px-1 py-1.5">
                          <div className="relative">
                            <Search className="w-3 h-3 absolute left-2.5 top-2 text-zinc-500" />
                            <input
                              type="text"
                              value={modelSearch}
                              onChange={(e) => setModelSearch(e.target.value)}
                              placeholder="Cari model..."
                              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-7 pr-2.5 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
                            />
                          </div>
                        </div>

                        <div className="overflow-y-auto space-y-0.5 flex-1 pr-0.5">
                          {filteredModels.length > 0 ? (
                            filteredModels.map((m) => {
                              const active = selectedModel === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedModel(m.id);
                                    setShowModelMenu(false);
                                  }}
                                  className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-mono flex items-center justify-between gap-2 transition cursor-pointer ${
                                    active
                                      ? "bg-zinc-800 text-white border border-zinc-700/70"
                                      : "text-zinc-300 hover:bg-zinc-800/60 hover:text-white"
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate">{m.id}</div>
                                    <div className="flex items-center gap-2 text-[9px] text-zinc-500 uppercase tracking-wider">
                                      {m.ownedBy && <span>{m.ownedBy}</span>}
                                      {m.contextLength && (
                                        <span className="text-zinc-400">
                                          · {formatTokenCount(m.contextLength)}{" "}
                                          ctx
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {active && (
                                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                  )}
                                </button>
                              );
                            })
                          ) : (
                            <div className="px-2.5 py-3 text-center text-[11px] text-zinc-500">
                              Model tidak ditemukan.
                            </div>
                          )}
                        </div>

                        {!status?.isConfigured && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowModelMenu(false);
                              setShowSettingsModal(true);
                            }}
                            className="mt-1.5 w-full px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-amber-300 text-left transition cursor-pointer"
                          >
                            Atur VOI_API_KEY di Pengaturan →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {isSending ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-zinc-200 text-black hover:bg-white flex items-center justify-center transition shadow-md cursor-pointer shrink-0"
                    title="Hentikan Respons"
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputMessage.trim()}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-20 disabled:hover:bg-white flex items-center justify-center transition shadow-md cursor-pointer font-bold shrink-0"
                    title="Kirim (Enter)"
                  >
                    <ArrowUp className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>
            </form>

            <div className="mt-2 text-center text-[10px] sm:text-[11px] text-zinc-500">
              Memori aktif:{" "}
              <span className="text-zinc-400 font-mono">
                {contextUsageStats.includedMessages}/
                {contextUsageStats.totalMessages} pesan
              </span>{" "}
              (
              {maxHistoryMessages === 0
                ? "Mode Penuh"
                : `Batas ${maxHistoryMessages} pesan`}
              ) · Ditenagai VoiLabs AI Cloud
            </div>
          </div>
        </div>
      </div>

      {/* 4. MODAL: KELOLA MEMORI KONTEKS */}
      {showMemoryModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
            <div className="p-5 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-zinc-800 border border-zinc-700/70 text-zinc-200 flex items-center justify-center">
                  <Brain className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-zinc-100">
                    Kelola &amp; Perbesar Memori Konteks
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Model aktif:{" "}
                    <span className="font-mono text-zinc-200">
                      {selectedModel}
                    </span>{" "}
                    ({activeModelContextLength.toLocaleString("id-ID")} token)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowMemoryModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Context Meter Card */}
              <div className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">
                    Estimasi Konteks Terpakai (Sesi Ini)
                  </span>
                  <span className="font-mono text-zinc-200">
                    ~{contextUsageStats.usedTokens.toLocaleString("id-ID")} /{" "}
                    {activeModelContextLength.toLocaleString("id-ID")} tok (
                    {contextUsageStats.percent}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(
                        contextUsageStats.usedTokens > 0 ? 2 : 0,
                        Math.min(100, contextUsageStats.percent)
                      )}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>
                    Pesan ikut dikirim:{" "}
                    <strong className="text-zinc-200">
                      {contextUsageStats.includedMessages}
                    </strong>{" "}
                    dari {contextUsageStats.totalMessages} pesan
                  </span>
                  <span>
                    Mode:{" "}
                    <strong className="text-zinc-200">
                      {maxHistoryMessages === 0
                        ? "Penuh (Maks 1M)"
                        : `${maxHistoryMessages} Pesan Terakhir`}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Preset Kapasitas Riwayat */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-200">
                  Kapasitas Riwayat Percakapan
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      label: "Seimbang",
                      value: 60,
                      desc: "60 pesan terakhir",
                    },
                    {
                      label: "Ekstra Panjang",
                      value: 200,
                      desc: "200 pesan terakhir",
                    },
                    {
                      label: "Penuh (Maks Konteks)",
                      value: 0,
                      desc: `Hingga ${formatTokenCount(
                        activeModelContextLength
                      )} token`,
                    },
                  ].map((opt) => {
                    const active = maxHistoryMessages === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setMaxHistoryMessages(opt.value)}
                        className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                          active
                            ? "bg-zinc-800 border-zinc-600 text-white"
                            : "bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                        }`}
                      >
                        <div className="text-xs font-semibold">{opt.label}</div>
                        <div className="text-[11px] text-zinc-400 mt-0.5 font-mono">
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Output & Repetition Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-200 mb-1.5">
                    Batas Panjang Output (max_tokens)
                  </label>
                  <select
                    value={maxOutputTokens}
                    onChange={(e) =>
                      setMaxOutputTokens(parseInt(e.target.value, 10))
                    }
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-zinc-700 cursor-pointer"
                  >
                    <option value={0}>Auto (Default Provider)</option>
                    <option value={2048}>2.048 token (~1.500 kata)</option>
                    <option value={4096}>4.096 token (~3.000 kata)</option>
                    <option value={8192}>8.192 token (~6.000 kata)</option>
                    <option value={16384}>16.384 token (Sangat Panjang)</option>
                    <option value={32768}>32.768 token (Ekstra Panjang)</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-zinc-200">
                      Anti-Pengulangan (Frequency Penalty)
                    </span>
                    <span className="font-mono text-zinc-400">
                      {frequencyPenalty.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.1"
                    value={frequencyPenalty}
                    onChange={(e) =>
                      setFrequencyPenalty(parseFloat(e.target.value))
                    }
                    className="w-full accent-white cursor-pointer mt-1.5"
                  />
                  <p className="text-[10px] text-zinc-500 mt-1">
                    Naikkan ke 0.3–0.6 untuk mencegah kalimat berulang di teks panjang.
                  </p>
                </div>
              </div>

              {/* Pinned Memory (Lorebook / Karakter / Aturan Tetap) */}
              <div className="space-y-1.5 pt-3 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-200">
                    Memori Tetap / Catatan Karakter &amp; Aturan (Sesi Ini)
                  </label>
                  {currentMemory.pinnedMemory && (
                    <button
                      type="button"
                      onClick={() =>
                        updateCurrentSessionMemory({ pinnedMemory: "" })
                      }
                      className="text-[11px] text-zinc-500 hover:text-zinc-300 cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={currentMemory.pinnedMemory}
                  onChange={(e) =>
                    updateCurrentSessionMemory({ pinnedMemory: e.target.value })
                  }
                  placeholder="Tulis profil tokoh, latar tempat, fakta penting, atau gaya penulisan yang WAJIB selalu diingat AI di setiap pesan..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700 resize-y"
                />
              </div>

              {/* Rolling Summary */}
              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-zinc-200">
                    Ringkasan Konteks Sebelumnya (Sesi Ini)
                  </label>
                  <button
                    type="button"
                    onClick={handleSummarizeConversation}
                    disabled={isSummarizing || currentMessages.length === 0}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-40 text-black text-[11px] font-semibold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Wand2
                      className={`w-3.5 h-3.5 ${
                        isSummarizing ? "animate-spin" : ""
                      }`}
                    />
                    <span>
                      {isSummarizing
                        ? "Meringkas..."
                        : "Ringkas Percakapan Otomatis"}
                    </span>
                  </button>
                </div>

                {summaryNotice && (
                  <div className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-[11px] text-emerald-300">
                    {summaryNotice}
                  </div>
                )}

                <textarea
                  rows={4}
                  value={currentMemory.summary}
                  onChange={(e) =>
                    updateCurrentSessionMemory({ summary: e.target.value })
                  }
                  placeholder="Ringkasan poin/alur dari percakapan sebelumnya. Klik 'Ringkas Percakapan Otomatis' agar AI merangkum chat ini menjadi memori jangka panjang..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700 resize-y"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. MODAL: PENGATURAN VOILABS CLOUD & PREFERENSI */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
            <div className="p-5 border-b border-zinc-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-zinc-800 border border-zinc-700/70 text-zinc-200 flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-zinc-100">
                    Pengaturan VoiLabs Cloud API
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Status:{" "}
                    {status?.connected
                      ? "Terhubung ke VoiLabs Cloud"
                      : status?.isConfigured
                      ? "API Key Terkonfigurasi"
                      : "API Key Belum Diatur"}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowSettingsModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {configNotice && (
                <div
                  className={`p-3.5 rounded-xl border text-xs ${
                    configNotice.type === "success"
                      ? "bg-emerald-950/60 border-emerald-800/60 text-emerald-300"
                      : "bg-red-950/60 border-red-800/60 text-red-300"
                  }`}
                >
                  {configNotice.text}
                </div>
              )}

              {/* Status card */}
              <div className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-2 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-400">Endpoint:</span>
                  <span className="font-mono text-zinc-200 truncate">
                    {status?.baseUrl || "https://ai.voi.co.id/v1"}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-400">Status API Key:</span>
                  <span
                    className={`font-medium ${
                      status?.isConfigured
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }`}
                  >
                    {status?.isConfigured ? "Terkonfigurasi" : "Belum Diatur"}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-400">Model Tersedia:</span>
                  <span className="text-zinc-200 font-medium">
                    {status?.models?.length ?? 0} Model
                  </span>
                </div>
                <div className="pt-1 border-t border-zinc-800 flex justify-end">
                  <a
                    href="https://ai.voi.co.id/quickstart"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-zinc-300 hover:text-white inline-flex items-center gap-1 transition"
                  >
                    <span>Buka Quickstart VoiLabs</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Form API VoiLabs */}
              <form onSubmit={handleSaveVoiConfig} className="space-y-3">
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">
                    VOI_BASE_URL
                  </label>
                  <input
                    type="url"
                    required
                    value={voiBaseUrl}
                    onChange={(e) => setVoiBaseUrl(e.target.value)}
                    placeholder="https://ai.voi.co.id/v1"
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-300 mb-1">
                    VOI_API_KEY{" "}
                    <span className="text-zinc-500">
                      (kosongkan jika tidak ingin mengubah)
                    </span>
                  </label>
                  <div className="relative">
                    <input
                      type={showApiKey ? "text" : "password"}
                      value={voiApiKey}
                      onChange={(e) => setVoiApiKey(e.target.value)}
                      placeholder={
                        status?.isConfigured
                          ? "•••••••••••••••••••••• (tersimpan)"
                          : "Tempel API Key dari dashboard ai.voi.co.id"
                      }
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-3.5 pr-10 py-2.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                    >
                      {showApiKey ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-300 mb-1">
                    Model Aktif (Dikunci — VOI_MODEL_ID)
                  </label>
                  <input
                    type="text"
                    value={LOCKED_MODEL_ID}
                    readOnly
                    className="w-full bg-zinc-900/60 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs font-mono text-zinc-300 focus:outline-none cursor-not-allowed"
                  />
                  <p className="text-[10px] text-zinc-500 mt-1">
                    Aplikasi dikunci khusus untuk model{" "}
                    <span className="font-mono text-zinc-300">
                      {LOCKED_MODEL_ID}
                    </span>
                    .
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isSavingConfig}
                  className="w-full py-2.5 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-50 text-black font-semibold text-xs transition cursor-pointer"
                >
                  {isSavingConfig
                    ? "Menyimpan..."
                    : "Simpan Konfigurasi ke .env.local"}
                </button>
              </form>

              {/* Preferensi Asisten (Client-side) */}
              <div className="space-y-3 pt-4 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-200">
                    Preferensi Chat (Lokal Browser)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSystemPrompt(DEFAULT_SYSTEM_PROMPT);
                      setTemperature(0.7);
                    }}
                    className="text-[11px] text-zinc-400 hover:text-zinc-200 transition cursor-pointer"
                  >
                    Reset Default
                  </button>
                </div>

                <div>
                  <label className="block text-xs text-zinc-300 mb-1">
                    System Prompt
                  </label>
                  <textarea
                    rows={3}
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700 resize-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-zinc-300">Temperature</span>
                    <span className="font-mono text-zinc-400">
                      {temperature.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.1"
                    value={temperature}
                    onChange={(e) => setTemperature(parseFloat(e.target.value))}
                    className="w-full accent-white cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
