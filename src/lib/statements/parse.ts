// Shared statement parser: turns unlocked statement text into structured
// transactions with Claude. Used by the Upload page (/api/statements/parse)
// and by the daily Gmail auto-import.
import Anthropic from "@anthropic-ai/sdk";

export const SCHEMA = {
  type: "object",
  properties: {
    statement_period: {
      type: "object",
      properties: {
        start: { type: "string" },
        end: { type: "string" },
      },
      required: ["start", "end"],
      additionalProperties: false,
    },
    account_holder: { type: "string" },
    account_number_masked: { type: "string" },
    currency: { type: "string" },
    transactions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string" },
          description: { type: "string" },
          amount: { type: "number" },
          currency: { type: "string" },
          direction: { type: "string", enum: ["credit", "debit"] },
          category: { type: "string" },
          card_last4: {
            type: "string",
            description:
              "Last 4 digits of the card the transaction belongs to. ONLY set for credit-card statements that contain multiple cards. Leave empty/omit if the statement is for a single card or a bank account.",
          },
        },
        required: ["date", "description", "amount", "currency", "direction"],
        additionalProperties: false,
      },
    },
  },
  required: ["statement_period", "currency", "transactions"],
  additionalProperties: false,
} as const;

export type ParsedStatement = {
  statement_period: { start: string; end: string };
  account_holder?: string;
  account_number_masked?: string;
  currency: string;
  transactions: {
    date: string;
    description: string;
    amount: number;
    currency: string;
    direction: "credit" | "debit";
    category?: string;
    card_last4?: string;
  }[];
};

export function textPrompt(extractedText: string, userRules: string) {
  return (
    "The following text was extracted from a bank or credit card statement PDF. " +
    "Extract all transactions as structured JSON. Dates ISO YYYY-MM-DD. " +
    "Amounts always positive — use direction (credit=in, debit=out). " +
    "Translate Thai descriptions to English where helpful but keep merchant names. " +
    "Skip running balance entries — only actual transactions. " +
    "If the statement contains MULTIPLE credit cards (e.g. UOB combined statement listing several card numbers like '5265 32XX XXXX 5949' / '4033 75XX XXXX 5758'), " +
    "set card_last4 on each transaction to the last 4 digits of the card it belongs to. " +
    "If only one card or it's a bank statement, leave card_last4 empty." +
    userRules +
    "\n\n=== STATEMENT TEXT ===\n" +
    extractedText
  );
}

export function userRulesBlock(instructions: string | null | undefined) {
  const t = (instructions ?? "").trim();
  return t
    ? "\n\nUser's specific categorization instructions (FOLLOW STRICTLY when applicable):\n" + t
    : "";
}

export async function parseStatementWithClaude(
  apiKey: string,
  content: Anthropic.MessageParam["content"]
): Promise<{ parsed: ParsedStatement; usage: unknown }> {
  const client = new Anthropic({ apiKey });
  // Stream because max_tokens > 16K can exceed default HTTP timeouts.
  const stream = client.messages.stream({
    model: "claude-haiku-4-5",
    max_tokens: 64000,
    output_config: { format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content }],
  });
  const response = await stream.finalMessage();
  const textBlock = response.content.find((b) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") throw new Error("No structured output from Claude");
  return { parsed: JSON.parse(textBlock.text) as ParsedStatement, usage: response.usage };
}
