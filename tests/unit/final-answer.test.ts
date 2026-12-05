import { expect, it } from "vitest";
import { FinalAnswer } from "../../apps/engine/src/final-answer";
import { packet } from "../../packages/ai-provider/src/index";

function collect(parts: string[]) {
  const guard = new FinalAnswer();
  return parts.map((part) => guard.write(part)).join("") + guard.finish();
}

it("removes private reasoning at every possible chunk boundary", () => {
  const input = "<think>private fixture</think>مرحباً! 2 < 3.";
  for (let i = 0; i <= input.length; i++) {
    const parts = [input.slice(0, i), input.slice(i)];
    expect(collect(parts)).toBe("مرحباً! 2 < 3.");
  }
  expect(collect(Array.from(input))).toBe("مرحباً! 2 < 3.");
  expect(collect(["A<THINKING>private</thinking>B"])).toBe("AB");
  const nested = "<think>outer<think>inner</think>outer</think>OK";
  expect(collect([nested])).toBe("OK");
});

it("never emits a leading unstructured thinking preamble", () => {
  for (const input of [
    "Thinking Process:\n1. Analyze the Request:\nprivate fixture",
    "  **Thinking Process:**\nprivate fixture",
    "### Internal reasoning:\nprivate fixture",
  ]) {
    const guard = new FinalAnswer();
    for (const char of input) expect(guard.write(char)).toBe("");
    expect(() => guard.finish()).toThrow("PROVIDER_ERROR");
  }
});

it("rejects incomplete or reasoning-only output", () => {
  for (const input of ["<think>private", "<think>private</think>", "<thi"]) {
    const guard = new FinalAnswer();
    expect(guard.write(input)).toBe("");
    expect(() => guard.finish()).toThrow("PROVIDER_ERROR");
  }
});

it("preserves ordinary educational explanations, whitespace and code", () => {
  for (const input of [
    "Thinking Processes in cognitive science",
    "Step 1: calculate the result.\nStep 2: check it.",
    "  شرح خطوة بخطوة\nالنتيجة: 42",
    "const valid = x < 3 && y > 2;",
    "a <",
    " ",
    "Thinking",
    "",
  ])
    expect(collect(Array.from(input))).toBe(input);
});

it("does not forward structured reasoning fields from upstream packets", () => {
  for (const field of ["delta", "message"]) {
    const response = packet({
      choices: [
        {
          [field]: {
            content: "answer",
            reasoning: "private",
            reasoning_content: "private",
            reasoning_details: [{ text: "private" }],
          },
        },
      ],
      usage: { prompt_tokens: 4, completion_tokens: 8, cost: 0.0000025 },
    });
    expect(response.content).toBe("answer");
    expect(JSON.stringify(response.content)).not.toContain("private");
    expect(response.usage?.outputTokens).toBe(8);
  }
});
