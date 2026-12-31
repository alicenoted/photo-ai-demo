import { NextResponse } from "next/server";
import { DEFAULT_MODEL, listModels, MissingApiKeyError } from "@/lib/gemini";
import type { ModelsResponseBody } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 「AI 模型」選單的內容：直接問 Google 這把金鑰能用哪些，不寫死名稱 */
export async function GET() {
  try {
    const models = await listModels();
    return NextResponse.json({ defaultModel: DEFAULT_MODEL, models } satisfies ModelsResponseBody);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: message },
      { status: error instanceof MissingApiKeyError ? 500 : 502 }
    );
  }
}
