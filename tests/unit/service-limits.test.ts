import { expect, it } from "vitest";
import {
  hardLimits,
  intersectPolicies,
  type Policy,
} from "../../packages/contracts/src/service-limits";
import {
  verifyImageEndpoint,
  imagePromptTokenBound,
} from "../../packages/ai-provider/src/index";
import { MODEL } from "../../packages/configuration/src/index";
import type { Config } from "../../packages/configuration/src/index";
import {
  recommendPolicy,
  policyState,
} from "../../apps/engine/src/service-policy";
import { estimateCost } from "../../apps/engine/src/ledger";
import { sanitizePng } from "../../apps/engine/src/media";
import { fixturePng } from "../support/media";

const config = {
  AI_MODEL: MODEL,
  MAX_INPUT_BYTES: 16_384,
  MAX_OUTPUT_TOKENS: 2_048,
  MAX_CONCURRENT_REQUESTS: 32,
  PROMPT_PRICE_CEILING_USD: 65_000n,
  OUTPUT_PRICE_CEILING_USD: 260_000n,
  ALSAF_VERIFIED_IMAGE_INPUT: true,
  ALSAF_DOCUMENT_INPUT: true,
} as Config;
const example = {
  data: {
    id: MODEL,
    architecture: {
      input_modalities: ["text", "image", "video"],
      output_modalities: ["text"],
    },
    endpoints: [
      {
        tag: "alibaba",
        context_length: 1_000_000,
        pricing: {
          prompt: "0.000000065",
          completion: "0.00000026",
          discount: 0,
        },
        supported_parameters: ["max_tokens", "reasoning"],
      },
    ],
  },
};

it("checks the pinned endpoint, its modality, the context ceiling and every advertised surcharge", () => {
  expect(() => verifyImageEndpoint(example, config)).not.toThrow();
  for (const mutate of [
    (input: typeof example) => {
      input.data.id = "unverified" as typeof MODEL;
    },
    (input: typeof example) => {
      input.data.architecture.input_modalities = ["text", "video"];
    },
    (input: typeof example) => {
      input.data.endpoints[0].context_length++;
    },
    (input: typeof example) => {
      input.data.endpoints[0].pricing.prompt = "0.00000007";
    },
    (input: typeof example) => {
      Object.assign(input.data.endpoints[0].pricing, { image: "0.001" });
    },
    (input: typeof example) => {
      input.data.endpoints.push(input.data.endpoints[0]);
    },
    (input: typeof example) => {
      input.data.endpoints[0].supported_parameters = ["max_tokens"];
    },
  ]) {
    const bad = structuredClone(example);
    mutate(bad);
    expect(() => verifyImageEndpoint(bad, config)).toThrow(
      "MODALITY_UNAVAILABLE",
    );
  }
});

it("reserves vision against a verified context bound independently of compressed size", () => {
  const estimate = estimateCost(
    [
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: "data:image/png;base64,AAAA" },
          },
        ],
      },
    ],
    64,
    config,
    "IMAGE",
  );
  expect(estimate).toBe(
    BigInt(imagePromptTokenBound) * config.PROMPT_PRICE_CEILING_USD +
      64n * config.OUTPUT_PRICE_CEILING_USD,
  );
});

it("keeps unavailable and unapproved capabilities off in deterministic recommendations", () => {
  const legacy = policyState(config, null, null, true);
  expect(
    recommendPolicy("vision", legacy, {
      recentAppPeak: 80,
      recentMediaPeak: 3,
    }),
  ).toMatchObject({
    capabilities: { image: false, document: false },
    limits: { dailyApp: 100, outputTokens: 512 },
  });
  const open: Policy = {
    capabilities: { image: true, document: true },
    limits: { ...hardLimits },
  };
  const state = { ...legacy, envelope: intersectPolicies(legacy.host, open) };
  expect(
    recommendPolicy("document", state, {
      recentAppPeak: 30,
      recentMediaPeak: 5,
    }),
  ).toMatchObject({
    capabilities: { image: false, document: true },
    limits: { dailyApp: 50, dailyMediaApp: 7 },
  });
  expect(
    recommendPolicy(
      "media",
      {
        ...state,
        available: { ...state.available, image: false, document: false },
      },
      { recentAppPeak: 80, recentMediaPeak: 4 },
    ).capabilities,
  ).toEqual({ image: false, document: false });
});

it("strips auxiliary PNG chunks and rejects corruption, invalid dimensions and a zlib expansion bomb", () => {
  const source = fixturePng({ metadata: "private synthetic marker" });
  const safe = sanitizePng(source, 1024);
  expect(safe.dimension).toBe(16);
  expect(safe.bytes).toEqual(fixturePng());
  for (const [test, code] of [
    [fixturePng({ edge: 17 }), "MEDIA_TOO_LARGE"],
    [fixturePng({ expansion: 2_000_000 }), "INVALID_MEDIA"],
    [Buffer.concat([source, Buffer.from("trailing bytes")]), "INVALID_MEDIA"],
    [
      Buffer.from(
        source.map((value, index) => (index === 11 ? value ^ 1 : value)),
      ),
      "INVALID_MEDIA",
    ],
  ] as const)
    expect(() => sanitizePng(test, 16)).toThrow(code);
});
