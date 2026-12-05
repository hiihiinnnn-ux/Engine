import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Message } from "../../packages/ai-provider/src/index";
import {
  intersectPolicies,
  type Policy,
} from "../../packages/contracts/src/service-limits";
import { fakeProvider, localFixture, sample } from "../support/fixture";
import {
  documentPart,
  fixturePdf,
  fixturePng,
  imagePart,
} from "../support/media";

type Detail = {
  revision: number;
  ceiling: Policy;
  selected: Policy;
  defaults: Policy;
  effective: Policy;
  recommendation: Policy;
};
const path = "service-limits/sample";
const chat = (part: object[], extras = {}) => ({
  ...sample,
  ...extras,
  messages: [{ role: "user", content: part }],
});
const prompt = { type: "text", text: "Describe the attached fixture." };
let f: Awaited<ReturnType<typeof localFixture>>;
let token: string;
const detail = async () =>
  (await f.control(path, "GET", f.asAdmin)).json<Detail>();

async function adminCeiling(
  change: (policy: Policy) => void,
  profile = "media",
) {
  const before = await detail();
  const ceiling = structuredClone(before.ceiling);
  change(ceiling);
  const response = await f.control(
    path + "/approval-ceiling",
    "PUT",
    f.asAdmin,
    {
      revision: before.revision,
      profile,
      ceiling,
      defaults: intersectPolicies(before.defaults, ceiling),
    },
  );
  expect(response.statusCode, response.body).toBe(200);
  return detail();
}

beforeAll(async () => {
  f = await localFixture({
    ALSAF_VERIFIED_IMAGE_INPUT: "true",
    ALSAF_DOCUMENT_INPUT: "true",
  });
  token = await f.setupApp();
});
afterAll(async () => await f?.close());

describe.sequential("service policy workflow", () => {
  it("maintains legacy defaults, restricts the new endpoints and assigns ownership", async () => {
    expect((await detail()).effective.capabilities).toEqual({
      image: false,
      document: false,
    });
    expect(
      (await f.control("service-limits", "GET", f.asDev)).json().apps,
    ).toEqual([]);
    expect((await f.control(path, "GET", f.asDev)).statusCode).toBe(404);
    expect(
      (await f.control(path, "PUT", f.asDev, { revision: 0, action: "reset" }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await f.control(path + "/members", "PUT", f.asDev, {
          accountIds: [f.developer.id],
          expectedAccountIds: [],
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await f.control(path + "/members", "PUT", f.asAdmin, {
          accountIds: [f.admin.id],
          expectedAccountIds: [],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await f.control(path + "/members", "PUT", f.asAdmin, {
          accountIds: [f.developer.id],
          expectedAccountIds: [],
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await f.control(path + "/members", "PUT", f.asAdmin, {
          accountIds: [],
          expectedAccountIds: [],
        })
      ).statusCode,
    ).toBe(409);
    expect((await f.control("service-limits", "GET", f.asDev)).json()).toEqual({
      admin: false,
      developers: [],
      apps: [{ id: "sample", name: "Alsaf Lab" }],
    });
    expect(
      (await f.control("service-limits/other", "GET", f.asDev)).statusCode,
    ).toBe(404);
    expect(
      (
        await f.control("service-limits/other", "PUT", f.asDev, {
          revision: 0,
          action: "reset",
        })
      ).statusCode,
    ).toBe(404);
    const owner = (await f.control(path, "GET", f.asDev)).json();
    expect(owner.memberIds).toEqual([]);
    expect(JSON.stringify(owner)).not.toMatch(
      /fingerprint|wrapped|instructions|description|@fixture.test/,
    );
    expect(
      (
        await f.control(
          path,
          "PUT",
          "",
          { revision: 0, action: "reset" },
          { authorization: "Bearer " + token },
        )
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await f.control(
          path,
          "PUT",
          f.asDev,
          { revision: 0, action: "reset" },
          { origin: "https://invalid.example" },
        )
      ).statusCode,
    ).toBe(403);
    const caps = await f.app.inject({
      url: "/v1/capabilities",
      headers: { authorization: "Bearer " + token },
    });
    expect(caps.json()).toMatchObject({
      app_id: "sample",
      modalities: {
        text: true,
        image: false,
        document: false,
        audio: false,
        video: false,
      },
    });
    expect((await f.infer(token)).statusCode).toBe(200);
  });

  it("requires approval above ceilings, prevents cross-app approval and audits decisions", async () => {
    const before = await detail();
    const requested = structuredClone(before.selected);
    requested.capabilities = { image: true, document: true };
    const change = { revision: before.revision, policy: requested };
    expect(
      (
        await f.control(path, "PUT", f.asDev, { ...change, action: "save" })
      ).json().error.code,
    ).toBe("POLICY_APPROVAL_REQUIRED");
    const limit = {
      ...requested,
      limits: { ...requested.limits, monthlyCents: 801 },
    };
    expect(
      (
        await f.control(path + "/requests", "POST", f.asDev, {
          ...change,
          policy: limit,
        })
      ).statusCode,
    ).toBe(400);
    const request = await f.control(
      path + "/requests",
      "POST",
      f.asDev,
      change,
    );
    expect(request.statusCode, request.body).toBe(201);
    const review = "/requests/" + request.json().id;
    expect(
      (
        await f.control(path + review, "POST", f.asDev, {
          revision: before.revision,
          decision: "reject",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await f.control("service-limits/other" + review, "POST", f.asAdmin, {
          revision: before.revision,
          decision: "reject",
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await f.control(path + review, "POST", f.asAdmin, {
          revision: before.revision,
          decision: "approve",
          ceiling: requested,
          defaults: before.defaults,
        })
      ).statusCode,
    ).toBe(200);
    expect((await detail()).effective.capabilities).toEqual({
      image: true,
      document: true,
    });
    const audit = await f.db.auditLog.findFirstOrThrow({
      where: { action: "SERVICE_POLICY_APPROVED" },
    });
    expect(audit).toMatchObject({
      target: "sample",
      actorId: f.admin.id,
      metadata: {
        old: { selected: { capabilities: { image: false, document: false } } },
        new: { selected: { capabilities: { image: true, document: true } } },
      },
    });
  });

  it("lets any administrator approve and apply a new app policy directly", async () => {
    const other = "service-limits/other";
    const before = (await f.control(other, "GET", f.asAdmin)).json<Detail>();
    const policy = structuredClone(before.selected);
    policy.capabilities = { image: true, document: true };
    policy.limits.outputTokens = 768;
    const save = await f.control(other, "PUT", f.asAdmin, {
      revision: before.revision,
      action: "save",
      policy,
    });
    expect(save.statusCode, save.body).toBe(200);
    const after = (await f.control(other, "GET", f.asAdmin)).json<Detail>();
    expect(after.selected).toEqual(policy);
    expect(after.effective.capabilities).toEqual(policy.capabilities);
    expect(after.ceiling.capabilities).toEqual(policy.capabilities);
    expect(after.ceiling.limits.outputTokens).toBe(768);
    expect(after.defaults).toEqual(before.defaults);
    const over = structuredClone(policy);
    over.limits.monthlyCents = 801;
    const rejected = await f.control(other, "PUT", f.asAdmin, {
      revision: after.revision,
      action: "save",
      policy: over,
    });
    expect(rejected.statusCode).toBe(400);
    expect(
      (await f.control(other, "GET", f.asAdmin)).json<Detail>().revision,
    ).toBe(after.revision);
    const audit = await f.db.auditLog.findFirstOrThrow({
      where: { target: "other", action: "SERVICE_POLICY_CEILING" },
    });
    expect(audit.metadata).toMatchObject({ source: "admin_direct_save" });
  });

  it("serializes policy changes and retains existing Applications controls", async () => {
    const original = await detail();
    const first = {
      ...original.selected,
      limits: { ...original.selected.limits, outputTokens: 32 },
    };
    const next = { ...first, limits: { ...first.limits, outputTokens: 48 } };
    const results = await Promise.all(
      [first, next].map((policy) =>
        f.control(path, "PUT", f.asDev, {
          revision: original.revision,
          action: "save",
          policy,
        }),
      ),
    );
    expect(results.map((row) => row.statusCode).sort()).toEqual([200, 409]);
    await f.activate("sample", { maxOutput: 24 });
    const lowered = await detail();
    expect(lowered.effective.limits.outputTokens).toBe(24);
    const reset = await f.control(path, "PUT", f.asDev, {
      revision: lowered.revision,
      action: "reset",
    });
    expect(reset.statusCode).toBe(200);
    expect((await detail()).effective.capabilities.image).toBe(false);
    const defaulted = await detail();
    expect(
      (
        await f.control(path, "PUT", f.asDev, {
          revision: defaulted.revision,
          action: "recommend",
        })
      ).statusCode,
    ).toBe(200);
    expect((await detail()).selected).toEqual(defaulted.recommendation);
    const restore = await detail();
    expect(
      (
        await f.control(path, "PUT", f.asDev, {
          revision: restore.revision,
          action: "save",
          policy: {
            ...restore.ceiling,
            limits: { ...restore.ceiling.limits, concurrent: 4 },
          },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("rejects unsupported, remote, oversized and malformed attachments before dispatch", async () => {
    const cases = [
      [
        chat([
          prompt,
          { type: "input_audio", input_audio: { data: "AAAA", format: "wav" } },
        ]),
        "UNSUPPORTED_MODALITY",
      ],
      [
        chat([
          prompt,
          { type: "video_url", video_url: { url: "https://invalid.example" } },
        ]),
        "UNSUPPORTED_MODALITY",
      ],
      [
        chat([
          prompt,
          {
            type: "image_url",
            image_url: { url: "http://169.254.169.254/latest/meta-data/" },
          },
        ]),
        "UNSUPPORTED_MEDIA_TYPE",
      ],
      [chat([prompt, imagePart(), imagePart()]), "MEDIA_COUNT_EXCEEDED"],
      [chat([prompt, imagePart(Buffer.from("placeholder"))]), "INVALID_MEDIA"],
      [
        chat([prompt, imagePart(fixturePng({ edge: 1025 }))]),
        "MEDIA_TOO_LARGE",
      ],
      [
        chat([prompt, imagePart(fixturePng({ expansion: 200_000 }))]),
        "INVALID_MEDIA",
      ],
      [
        chat([prompt, imagePart(Buffer.alloc(512 * 1024 + 1))]),
        "MEDIA_TOO_LARGE",
      ],
      [
        chat([prompt, documentPart(Buffer.alloc(1024 * 1024 + 1))]),
        "MEDIA_TOO_LARGE",
      ],
      [
        chat([prompt, documentPart(Buffer.from([0xff, 0xff]))]),
        "INVALID_MEDIA",
      ],
      [chat([prompt, documentPart(Buffer.from([0, 65]))]), "INVALID_MEDIA"],
      [chat([prompt, documentPart(fixturePdf())]), "UNSUPPORTED_MEDIA_TYPE"],
      [
        chat([
          prompt,
          documentPart(fixturePdf({ active: true }), "application/pdf"),
        ]),
        "UNSUPPORTED_PDF",
      ],
      [
        chat([
          prompt,
          documentPart(fixturePdf({ text: "" }), "application/pdf"),
        ]),
        "SCANNED_PDF_UNSUPPORTED",
      ],
      [
        chat([
          prompt,
          documentPart(fixturePdf({ pages: 6 }), "application/pdf"),
        ]),
        "MEDIA_TOO_LARGE",
      ],
      [
        chat([
          prompt,
          documentPart(
            fixturePdf({ compressed: true, expansion: 3 * 1024 * 1024 }),
            "application/pdf",
          ),
        ]),
        "UNSUPPORTED_PDF",
      ],
    ] as const;
    const jobs = await f.db.usageJob.count();
    for (const [body, code] of cases) {
      const result = await f.infer(token, body);
      expect(result.json().error?.code, result.body).toBe(code);
    }
    expect(await f.db.usageJob.count()).toBe(jobs);
  });

  it("sanitizes media and settles actual cost without persisting raw input", async () => {
    let upstream: Message[] = [];
    f.provider(
      fakeProvider({
        async *complete(messages) {
          upstream = messages;
          yield {
            generation: "generated-fixture-" + Date.now(),
            content: "verified",
          };
          yield { usage: { inputTokens: 25, outputTokens: 2, cost: 70_000n } };
          yield { done: true };
        },
      }),
    );
    const marker = "fixture-private-metadata";
    const image = await f.infer(
      token,
      chat([prompt, imagePart(fixturePng({ metadata: marker }))], {
        stream: true,
      }),
    );
    expect(image.statusCode, image.body).toBe(200);
    expect(image.body).toContain("[DONE]");
    const upstreamPart = upstream[0].content;
    expect(upstreamPart).toBeInstanceOf(Array);
    if (
      typeof upstreamPart === "string" ||
      upstreamPart[1].type !== "image_url"
    )
      throw new Error("Missing image");
    expect(
      Buffer.from(
        upstreamPart[1].image_url.url.split(",")[1],
        "base64",
      ).includes(marker),
    ).toBe(false);
    await f.settle();
    const imageRow = await f.db.usageJob.findFirstOrThrow({
      where: { modality: "IMAGE" },
      orderBy: { createdAt: "desc" },
    });
    expect(imageRow.estimate).toBeGreaterThan(64_000_000_000n);
    expect(imageRow.cost).toBe(70_000n);
    const textMarker = "isolated plain UTF8 attachment";
    const document = await f.infer(
      token,
      chat([prompt, documentPart(Buffer.from(textMarker))]),
    );
    expect(document.statusCode, document.body).toBe(200);
    expect(upstream[0].content).toContain(textMarker);
    const pdf = await f.infer(
      token,
      chat([
        prompt,
        documentPart(fixturePdf({ compressed: true }), "application/pdf"),
      ]),
    );
    expect(pdf.statusCode, pdf.body).toBe(200);
    expect(upstream[0].content).toContain("Isolated document fixture");
    const rows = await f.db.usageJob.findMany({
      where: { modality: { not: "TEXT" } },
    });
    expect(rows.some((row) => row.modality === "DOCUMENT")).toBe(true);
    expect(
      JSON.stringify(rows, (_, v) => (typeof v === "bigint" ? String(v) : v)),
    ).not.toMatch(
      /fixture-private-metadata|isolated plain UTF8 attachment|Isolated document fixture/,
    );
    f.provider(fakeProvider());
  });

  it("enforces atomic media and app budget limits and immediate revocation", async () => {
    let s = await adminCeiling((policy) => {
      policy.limits.dailyMediaApp = 4;
      policy.limits.dailyMediaUser = 3;
    });
    const cap = {
      ...s.ceiling,
      limits: { ...s.ceiling.limits, monthlyCents: 5 },
    };
    expect(
      (
        await f.control(path, "PUT", f.asDev, {
          revision: s.revision,
          action: "save",
          policy: cap,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await f.infer(token, chat([prompt, imagePart()], { user_id: "quota" }))
      ).json().error.code,
    ).toBe("APP_MONTHLY_BUDGET_EXCEEDED");
    s = await detail();
    expect(
      (
        await f.control(path, "PUT", f.asDev, {
          revision: s.revision,
          action: "save",
          policy: s.ceiling,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await f.infer(token, chat([prompt, imagePart()]))).json().error.code,
    ).toBe("DAILY_USER_MEDIA_LIMIT_EXCEEDED");
    const simultaneous = await Promise.all(
      [1, 2].map((n) =>
        f.infer(token, chat([prompt, imagePart()], { user_id: "quota-" + n })),
      ),
    );
    expect(simultaneous.map((row) => row.statusCode).sort()).toEqual([
      200, 429,
    ]);
    expect(
      simultaneous.find((row) => row.statusCode === 429)?.json().error.code,
    ).toBe("DAILY_APP_MEDIA_LIMIT_EXCEEDED");
    await f.keyAction("revoke");
    expect(
      (
        await f.app.inject({
          url: "/v1/capabilities",
          headers: { authorization: "Bearer " + token },
        })
      ).json().error.code,
    ).toBe("API_KEY_REVOKED");
    expect(
      (
        await f.control(path + "/members", "PUT", f.asAdmin, {
          expectedAccountIds: [f.developer.id],
          accountIds: [],
        })
      ).statusCode,
    ).toBe(200);
    expect((await f.control(path, "GET", f.asDev)).statusCode).toBe(404);
  });
});
