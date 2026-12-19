import { NextResponse } from "next/server";
import { checkVoiLabsStatus, saveVoiLabsConfig } from "@/lib/voilabs";
import { isPasswordProtectionEnabled, isRequestAuthorized } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isRequestAuthorized())) {
    return NextResponse.json(
      { error: "Autentikasi diperlukan" },
      { status: 401 }
    );
  }

  const voilabs = await checkVoiLabsStatus();
  return NextResponse.json({
    voilabs: {
      ...voilabs,
      readOnlyEnv: process.env.VERCEL === "1",
      passwordProtected: isPasswordProtectionEnabled(),
    },
  });
}

export async function POST(req: Request) {
  if (!(await isRequestAuthorized())) {
    return NextResponse.json(
      { error: "Autentikasi diperlukan" },
      { status: 401 }
    );
  }

  if (process.env.VERCEL === "1") {
    return NextResponse.json(
      {
        error:
          "Deployment Vercel menggunakan filesystem read-only. Ubah VOI_API_KEY, VOI_BASE_URL, atau VOI_MODEL_ID langsung di Vercel Dashboard -> Settings -> Environment Variables.",
      },
      { status: 400 }
    );
  }

  try {
    const body = await req.json();
    const { baseUrl, apiKey, modelId } = body as {
      baseUrl?: string;
      apiKey?: string;
      modelId?: string;
    };

    if (!baseUrl?.trim() && !apiKey?.trim() && !modelId?.trim()) {
      return NextResponse.json(
        { error: "Minimal satu pengaturan harus diisi" },
        { status: 400 }
      );
    }

    saveVoiLabsConfig({ baseUrl, apiKey, modelId });
    const voilabs = await checkVoiLabsStatus();

    return NextResponse.json({
      success: true,
      voilabs: {
        ...voilabs,
        readOnlyEnv: false,
        passwordProtected: isPasswordProtectionEnabled(),
      },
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
