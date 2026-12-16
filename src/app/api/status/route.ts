import { NextResponse } from "next/server";
import { checkVoiLabsStatus, saveVoiLabsConfig } from "@/lib/voilabs";

export async function GET() {
  const voilabs = await checkVoiLabsStatus();
  return NextResponse.json({ voilabs });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { baseUrl, apiKey, modelId } = body as {
      baseUrl?: string;
      apiKey?: string;
      modelId?: string;
    };

    if (
      !baseUrl?.trim() &&
      !apiKey?.trim() &&
      !modelId?.trim()
    ) {
      return NextResponse.json(
        { error: "Minimal satu pengaturan harus diisi" },
        { status: 400 }
      );
    }

    saveVoiLabsConfig({ baseUrl, apiKey, modelId });
    const voilabs = await checkVoiLabsStatus();

    return NextResponse.json({
      success: true,
      voilabs,
      message: "Konfigurasi VoiLabs berhasil disimpan ke .env.local",
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan konfigurasi VoiLabs",
      },
      { status: 500 }
    );
  }
}
