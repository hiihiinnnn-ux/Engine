import { afterAll, beforeAll, expect, it } from "vitest";
import { fakeProvider, localFixture, sample } from "../support/fixture";

let f: Awaited<ReturnType<typeof localFixture>>;
let token: string;
beforeAll(async () => {
  f = await localFixture();
  token = await f.setupApp();
});
afterAll(async () => await f?.close());

it("protects JSON and streaming clients without changing upstream accounting", async () => {
  f.provider(
    fakeProvider({
      async *complete() {
        yield { content: "<thi" };
        yield { content: "nk>private fixture</th" };
        yield { content: "ink>أهلاً" };
        yield {
          usage: { inputTokens: 10, outputTokens: 12, cost: 900_000n },
        };
        yield { done: true };
      },
    }),
  );
  const json = await f.infer(token, { ...sample, stream: false });
  expect(json.statusCode, json.body).toBe(200);
  expect(json.json().choices[0].message.content).toBe("أهلاً");
  expect(json.json().usage.completion_tokens).toBe(12);
  const stream = await f.infer(token, { ...sample, stream: true });
  expect(stream.statusCode, stream.body).toBe(200);
  expect(stream.body).not.toMatch(/private fixture|<think>/);
  expect(stream.body).toContain("أهلاً");
  expect(stream.body).toContain('"completion_tokens":12');
  expect(stream.body).toContain("data: [DONE]");
});

it("fails closed on the reported untagged thinking preamble", async () => {
  f.provider(
    fakeProvider({
      async *complete() {
        yield { content: "Think" };
        yield { content: "ing Process:\nprivate fixture" };
        yield {
          usage: { inputTokens: 10, outputTokens: 12, cost: 900_000n },
        };
        yield { done: true };
      },
    }),
  );
  for (const stream of [false, true]) {
    const response = await f.infer(token, { ...sample, stream });
    expect(response.statusCode, response.body).toBe(502);
    expect(response.json().error.code).toBe("PROVIDER_ERROR");
    expect(response.body).not.toContain("private fixture");
  }
});
