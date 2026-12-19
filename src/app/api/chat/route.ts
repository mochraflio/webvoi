import { NextResponse } from "next/server";
import {
  LOCKED_VOI_MODEL_ID,
  generateVoiLabsAnswer,
  getVoiLabsChatStream,
  ChatHistoryMessage,
} from "@/lib/voilabs";
import { isRequestAuthorized } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ParsedSseChunk {
  token: string;
  thinking: string;
  done: boolean;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

function parseVoiLabsSseLine(rawLine: string): ParsedSseChunk {
  const trimmed = rawLine.trim();
  if (!trimmed || !trimmed.startsWith("data:")) {
    return { token: "", thinking: "", done: false };
  }

  const payload = trimmed.slice(5).trim();
  if (payload === "[DONE]") {
    return { token: "", thinking: "", done: true };
  }

  const parsed = JSON.parse(payload);
  const delta = parsed?.choices?.[0]?.delta || {};
  const token = typeof delta.content === "string" ? delta.content : "";
  const reasoning =
    typeof delta.reasoning_content === "string"
      ? delta.reasoning_content
      : typeof delta.reasoning === "string"
      ? delta.reasoning
      : "";

  return {
    token,
    thinking: reasoning,
    done: false,
    usage: parsed?.usage,
  };
}

/** Memisahkan tag <think>...</think> yang mungkin muncul di dalam stream content. */
function createThinkTagSplitter() {
  let inThink = false;
  let pending = "";

  return {
    push(chunk: string): { content: string; thinking: string } {
      pending += chunk;
      let content = "";
      let thinking = "";

      while (pending.length > 0) {
        if (!inThink) {
          const openIdx = pending.indexOf("<think>");
          const strayCloseIdx = pending.indexOf("</think>");
          if (strayCloseIdx !== -1 && (openIdx === -1 || strayCloseIdx < openIdx)) {
            // Model lupa mengirim tag pembuka <think>: anggap teks sebelum </think> sebagai penalaran
            thinking += content + pending.slice(0, strayCloseIdx);
            content = "";
            pending = pending.slice(strayCloseIdx + 8);
            continue;
          }
          if (openIdx === -1) {
            const safeLen = Math.max(0, pending.length - 7);
            if (safeLen > 0) {
              content += pending.slice(0, safeLen);
              pending = pending.slice(safeLen);
            }
            break;
          }
          if (openIdx > 0) {
            content += pending.slice(0, openIdx);
          }
          pending = pending.slice(openIdx + 7);
          inThink = true;
        } else {
          const closeIdx = pending.indexOf("</think>");
          if (closeIdx === -1) {
            const safeLen = Math.max(0, pending.length - 7);
            if (safeLen > 0) {
              thinking += pending.slice(0, safeLen);
              pending = pending.slice(safeLen);
            }
            break;
          }
          if (closeIdx > 0) {
            thinking += pending.slice(0, closeIdx);
          }
          pending = pending.slice(closeIdx + 8);
          inThink = false;
        }
      }

      return { content, thinking };
    },
    flush(): { content: string; thinking: string } {
      const rest = pending;
      pending = "";
      return inThink
        ? { content: "", thinking: rest }
        : { content: rest, thinking: "" };
    },
  };
}

function formatUpstreamError(status: number, errBody: string): string {
  if (status === 401 || status === 403) {
    return "API Key VoiLabs tidak valid atau belum memiliki akses (HTTP 401). Periksa VOI_API_KEY di Pengaturan atau .env.local.";
  }
  if (status === 402) {
    return "Saldo token VoiLabs tidak mencukupi (HTTP 402). Silakan top-up saldo di ai.voi.co.id.";
  }
  return `VoiLabs API error (HTTP ${status})${
    errBody ? `: ${errBody.slice(0, 220)}` : ""
  }`;
}

export async function POST(req: Request) {
  try {
    if (!(await isRequestAuthorized())) {
      return NextResponse.json(
        { error: "Sesi terkunci. Silakan masukkan password akses terlebih dahulu." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const model = LOCKED_VOI_MODEL_ID;
    const {
      action = "chat",
      question,
      history = [],
      systemPrompt,
      pinnedMemory,
      conversationSummary,
      maxHistoryMessages,
      modelContextLength,
      maxOutputTokens,
      temperature,
      topP,
      frequencyPenalty,
      stream = true,
    } = body;

    // Mode khusus: meringkas percakapan menjadi memori konteks padat
    if (action === "summarize") {
      const validHistory = Array.isArray(history)
        ? (history as ChatHistoryMessage[]).filter(
            (m) => m && typeof m.content === "string" && m.content.trim()
          )
        : [];

      if (validHistory.length === 0) {
        return NextResponse.json(
          { error: "Belum ada percakapan untuk diringkas" },
          { status: 400 }
        );
      }

      const transcript = validHistory
        .map(
          (m, idx) =>
            `[${idx + 1}] ${m.role === "user" ? "User" : "Assistant"}: ${m.content}`
        )
        .join("\n\n");

      const summaryInstruction = [
        "Buat ringkasan konteks yang padat, terstruktur, dan akurat dari percakapan berikut agar dapat dipakai sebagai memori jangka panjang.",
        "Pertahankan: nama tokoh/entitas, fakta penting, keputusan, detail alur/plot, preferensi gaya, dan hal yang belum selesai.",
        conversationSummary
          ? `Ringkasan sebelumnya yang perlu digabungkan & diperbarui:\n${conversationSummary}\n`
          : "",
        `Transkrip percakapan:\n${transcript}`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const result = await generateVoiLabsAnswer({
        question: summaryInstruction,
        history: [],
        systemPrompt:
          "Kamu adalah asisten peringkas memori konteks. Tulis ringkasan dalam poin-poin singkat yang jelas dalam Bahasa Indonesia tanpa basa-basi pembuka/penutup.",
        model,
        modelContextLength,
        maxOutputTokens: 1500,
        temperature: 0.3,
        signal: req.signal,
      });

      return NextResponse.json({
        summary: result.answer,
        model: result.model,
      });
    }

    if (!question || typeof question !== "string" || !question.trim()) {
      return NextResponse.json(
        { error: "Pesan tidak boleh kosong" },
        { status: 400 }
      );
    }

    const requestParams = {
      question,
      history,
      model,
      systemPrompt,
      pinnedMemory,
      conversationSummary,
      maxHistoryMessages,
      modelContextLength,
      maxOutputTokens,
      temperature,
      topP,
      frequencyPenalty,
      signal: req.signal,
    };

    if (!stream) {
      const result = await generateVoiLabsAnswer(requestParams);
      return NextResponse.json(result);
    }

    const { response: upstreamRes, meta } = await getVoiLabsChatStream(
      requestParams
    );

    if (!upstreamRes.ok || !upstreamRes.body) {
      const errBody = await upstreamRes.text().catch(() => "");
      return NextResponse.json(
        { error: formatUpstreamError(upstreamRes.status, errBody) },
        { status: upstreamRes.status || 502 }
      );
    }

    const encoder = new TextEncoder();
    const reader = upstreamRes.body.getReader();
    const splitter = createThinkTagSplitter();
    let fullAnswer = "";
    let fullThinking = "";
    let lastUsage: ParsedSseChunk["usage"];

    const readableStream = new ReadableStream({
      async start(controller) {
        controller.enqueue(
          encoder.encode(
            JSON.stringify({
              type: "meta",
              model,
              includedMessages: meta.includedMessages,
              totalMessages: meta.totalMessages,
              estimatedInputTokens: meta.estimatedInputTokens,
              modelContextLength: meta.modelContextLength,
            }) + "\n"
          )
        );

        let buffer = "";
        let shouldStop = false;
        const decoder = new TextDecoder("utf-8");

        const processSseLine = (line: string) => {
          try {
            const parsed = parseVoiLabsSseLine(line);
            if (parsed.usage) {
              lastUsage = parsed.usage;
            }
            if (parsed.done) {
              shouldStop = true;
              return;
            }
            if (parsed.thinking) {
              fullThinking += parsed.thinking;
              controller.enqueue(
                encoder.encode(
                  JSON.stringify({
                    type: "thinking",
                    text: parsed.thinking,
                  }) + "\n"
                )
              );
            }
            if (parsed.token) {
              const split = splitter.push(parsed.token);
              if (split.thinking) {
                fullThinking += split.thinking;
                controller.enqueue(
                  encoder.encode(
                    JSON.stringify({
                      type: "thinking",
                      text: split.thinking,
                    }) + "\n"
                  )
                );
              }
              if (split.content) {
                fullAnswer += split.content;
                controller.enqueue(
                  encoder.encode(
                    JSON.stringify({
                      type: "token",
                      text: split.content,
                    }) + "\n"
                  )
                );
              }
            }
          } catch {
            // Abaikan chunk JSON parsial
          }
        };

        try {
          while (!shouldStop) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
              processSseLine(line);
              if (shouldStop) break;
            }
          }

          // Flush sisa byte UTF-8 & baris SSE terakhir jika tanpa newline penutup
          buffer += decoder.decode();
          if (!shouldStop && buffer.trim()) {
            processSseLine(buffer);
          }

          const flushed = splitter.flush();
          if (flushed.thinking) {
            fullThinking += flushed.thinking;
            controller.enqueue(
              encoder.encode(
                JSON.stringify({
                  type: "thinking",
                  text: flushed.thinking,
                }) + "\n"
              )
            );
          }
          if (flushed.content) {
            fullAnswer += flushed.content;
            controller.enqueue(
              encoder.encode(
                JSON.stringify({
                  type: "token",
                  text: flushed.content,
                }) + "\n"
              )
            );
          }

          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "done",
                answer: fullAnswer,
                thinking: fullThinking || undefined,
                usage: lastUsage,
              }) + "\n"
            )
          );
          controller.close();
        } catch (streamErr) {
          if ((streamErr as { name?: string })?.name === "AbortError") {
            controller.close();
            return;
          }
          controller.error(streamErr);
        }
      },
      cancel() {
        reader.cancel().catch(() => null);
      },
    });

    return new Response(readableStream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === "AbortError") {
      return new Response(null, { status: 499 });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat memproses permintaan chat",
      },
      { status: 500 }
    );
  }
}
