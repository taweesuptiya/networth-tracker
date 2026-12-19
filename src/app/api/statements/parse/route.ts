import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parseStatementWithClaude, textPrompt, userRulesBlock } from "@/lib/statements/parse";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Same prompt and JSON layout as the daily Gmail auto-import (lib/statements/parse.ts).
const ROUTE_VERSION = "v4-shared-parser";

export async function GET() {
  return NextResponse.json({ version: ROUTE_VERSION, ts: new Date().toISOString() });
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "ANTHROPIC_API_KEY not set" }, { status: 500 });
    }

    const form = await request.formData();
    const extractedText = form.get("text");
    const file = form.get("file");
    const workspaceId = form.get("workspace_id");

    let userInstructions = "";
    if (typeof workspaceId === "string" && workspaceId) {
      const { data } = await supabase
        .from("workspaces")
        .select("ai_categorization_instructions")
        .eq("id", workspaceId)
        .maybeSingle();
      userInstructions = (data?.ai_categorization_instructions as string | null) ?? "";
    }
    const userRules = userRulesBlock(userInstructions);

    let messageContent;
    if (typeof extractedText === "string" && extractedText.length > 0) {
      // The browser unlocked the PDF and sent its text.
      messageContent = [{ type: "text" as const, text: textPrompt(extractedText, userRules) }];
    } else if (file instanceof File) {
      if (file.type !== "application/pdf") {
        return NextResponse.json({ error: "Only PDF files supported" }, { status: 400 });
      }
      const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
      messageContent = [
        {
          type: "document" as const,
          source: { type: "base64" as const, media_type: "application/pdf" as const, data: base64 },
        },
        {
          type: "text" as const,
          text:
            "Extract all transactions from this bank or credit card statement. " +
            "Return as structured JSON. Dates ISO YYYY-MM-DD. Amounts positive; use direction. " +
            "Translate Thai descriptions to English where helpful but keep merchant names. " +
            "Skip running balance entries." +
            userRules,
        },
      ];
    } else {
      return NextResponse.json({ error: "No file or text provided" }, { status: 400 });
    }

    let result;
    try {
      result = await parseStatementWithClaude(apiKey, messageContent);
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Failed to parse Claude response" },
        { status: 500 }
      );
    }
    const parsed = result.parsed;
    return NextResponse.json({
      period: parsed.statement_period,
      currency: parsed.currency,
      account_holder: parsed.account_holder ?? null,
      account_number: parsed.account_number_masked ?? null,
      transactions: parsed.transactions,
      usage: result.usage,
    });
  } catch (err) {
    console.error("parse-statement error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
