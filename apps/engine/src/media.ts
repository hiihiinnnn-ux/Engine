import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { crc32, inflateSync } from "node:zlib";
import { ApiError, type Chat } from "../../../packages/contracts/src/index";
import {
  hardLimits,
  type Modality,
} from "../../../packages/contracts/src/service-limits";
import type { Message } from "../../../packages/ai-provider/src/index";
import type { policyState } from "./service-policy";

type InputMessage = Chat["messages"][number];
type Part = Exclude<InputMessage["content"], string>[number];
type Attachment = Exclude<Part, { type: "text" }>;
type PolicyState = ReturnType<typeof policyState>;
type AttachedInput = { attachment?: Attachment; modality: Modality };
type MediaMetadata = {
  bytes: number;
  dimension?: number;
  pages?: number;
  textBytes?: number;
};
export type PreparedInput = {
  messages: Message[];
  modality: Modality;
  media?: MediaMetadata;
};

const mediaError = (code: string, status = 422): never => {
  throw new ApiError(status, code);
};
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const allowedAncillary = new Set([
  "sRGB",
  "gAMA",
  "cHRM",
  "pHYs",
  "tIME",
  "tEXt",
  "iTXt",
  "zTXt",
  "iCCP",
  "bKGD",
  "sBIT",
]);

export function rejectUnsupportedTypes(payload: unknown) {
  if (
    !payload ||
    typeof payload !== "object" ||
    !("messages" in payload) ||
    !Array.isArray(payload.messages)
  )
    return;
  for (const message of payload.messages.slice(0, 33)) {
    if (!Array.isArray(message?.content)) continue;
    for (const part of message.content.slice(0, 9)) {
      if (
        [
          "input_audio",
          "audio",
          "audio_url",
          "video",
          "video_url",
          "input_video",
          "file",
          "input_file",
        ].includes(part?.type)
      )
        mediaError("UNSUPPORTED_MODALITY");
      if (
        part?.type === "document" &&
        !["text/plain", "application/pdf"].includes(part.mime_type)
      )
        mediaError("UNSUPPORTED_MEDIA_TYPE");
    }
  }
}

export function attachmentFor(input: Chat): AttachedInput {
  let result: AttachedInput = { modality: "TEXT" };
  for (const { role, content } of input.messages) {
    if (typeof content === "string") continue;
    for (const part of content) {
      if (part.type === "text") continue;
      if (role !== "user") mediaError("INVALID_MEDIA");
      if (result.attachment) mediaError("MEDIA_COUNT_EXCEEDED", 413);
      result = {
        attachment: part,
        modality: part.type === "image_url" ? "IMAGE" : "DOCUMENT",
      };
    }
  }
  return result;
}

export function assertModality(modality: Modality, state: PolicyState) {
  if (modality === "TEXT") return;
  const kind = modality === "IMAGE" ? "image" : "document";
  if (!state.available[kind]) mediaError("MODALITY_UNAVAILABLE");
  if (!state.effective.capabilities[kind]) mediaError("MODALITY_DISABLED");
}

export function assertMediaLimits(
  kind: Modality,
  metadata: MediaMetadata,
  state: PolicyState,
) {
  const { limits } = state.effective;
  if (
    kind === "IMAGE" &&
    (metadata.bytes > limits.imageBytes ||
      (metadata.dimension ?? 0) > limits.imageEdge)
  )
    mediaError("MEDIA_TOO_LARGE", 413);
  if (
    kind === "DOCUMENT" &&
    (metadata.bytes > limits.documentBytes ||
      (metadata.pages ?? 0) > limits.documentPages ||
      (metadata.textBytes ?? 0) > limits.documentTextBytes)
  )
    mediaError("MEDIA_TOO_LARGE", 413);
}

function decoded(encoded: string, max: number) {
  if (encoded.length > Math.ceil(max / 3) * 4)
    mediaError("MEDIA_TOO_LARGE", 413);
  if (encoded.length % 4 || /[^A-Za-z0-9+/=]/.test(encoded))
    return mediaError("INVALID_MEDIA");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > max) mediaError("MEDIA_TOO_LARGE", 413);
  if (!bytes.length || bytes.toString("base64") !== encoded)
    return mediaError("INVALID_MEDIA");
  return bytes;
}

export function sanitizePng(bytes: Buffer, edge: number) {
  if (!bytes.subarray(0, 8).equals(pngSignature))
    return mediaError("INVALID_MEDIA");
  const data: Buffer[] = [];
  const clean: Buffer[] = [pngSignature];
  let offset = 8,
    expected = 0,
    stride = 0,
    dimension = 0,
    ended = false,
    dataClosed = false;
  for (let count = 0; offset < bytes.length; count++) {
    if (count >= 128 || offset + 12 > bytes.length)
      return mediaError("INVALID_MEDIA");
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) return mediaError("INVALID_MEDIA");
    const kind = bytes.toString("latin1", offset + 4, offset + 8);
    const chunk = bytes.subarray(offset + 8, end - 4);
    if (
      crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)
    )
      return mediaError("INVALID_MEDIA");
    if (count === 0) {
      if (kind !== "IHDR" || length !== 13) return mediaError("INVALID_MEDIA");
      const width = chunk.readUInt32BE(),
        height = chunk.readUInt32BE(4);
      dimension = Math.max(width, height);
      if (!width || !height) return mediaError("INVALID_MEDIA");
      if (dimension > edge || width * height > hardLimits.imageEdge ** 2)
        mediaError("MEDIA_TOO_LARGE", 413);
      const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[
        chunk[9]
      ];
      if (!channels || chunk[8] !== 8 || chunk[10] || chunk[11] || chunk[12])
        return mediaError("UNSUPPORTED_MEDIA_TYPE");
      stride = 1 + width * channels;
      expected = height * stride;
      clean.push(bytes.subarray(offset, end));
    } else if (kind === "IDAT") {
      if (dataClosed) return mediaError("INVALID_MEDIA");
      data.push(chunk);
      clean.push(bytes.subarray(offset, end));
    } else if (kind === "IEND") {
      if (length !== 0 || end !== bytes.length || !data.length)
        return mediaError("INVALID_MEDIA");
      clean.push(bytes.subarray(offset, end));
      ended = true;
    } else {
      if (!allowedAncillary.has(kind))
        return mediaError("UNSUPPORTED_MEDIA_TYPE");
      dataClosed ||= data.length > 0;
    }
    offset = end;
  }
  if (!ended) return mediaError("INVALID_MEDIA");
  try {
    const compressed = Buffer.concat(data);
    const { buffer: scanlines, engine } = inflateSync(compressed, {
      info: true,
      maxOutputLength: expected,
    }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } };
    if (
      scanlines.length !== expected ||
      engine.bytesWritten !== compressed.length
    )
      return mediaError("INVALID_MEDIA");
    for (let i = 0; i < expected; i += stride)
      if (scanlines[i] > 4) return mediaError("INVALID_MEDIA");
  } catch {
    return mediaError("INVALID_MEDIA");
  }
  return { bytes: Buffer.concat(clean), dimension };
}

let extracting = false;
type Extraction = { text: string; pages: number } | { error: string };
async function extractPdf(
  bytes: Buffer,
  maxPages: number,
  maxText: number,
  signal?: AbortSignal,
) {
  if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-")
    return mediaError("INVALID_MEDIA");
  if (extracting)
    throw new ApiError(429, "MEDIA_CONCURRENCY_LIMIT_EXCEEDED", 1);
  extracting = true;
  let worker: Worker | undefined;
  try {
    const abort = AbortSignal.any([
      AbortSignal.timeout(2_500),
      ...(signal ? [signal] : []),
    ]);
    abort.throwIfAborted();
    worker = new Worker(
      join(process.cwd(), "apps", "engine", "src", "pdf-worker.mjs"),
      {
        workerData: { bytes, maxPages, maxText },
        env: {},
        execArgv: [],
        resourceLimits: {
          maxOldGenerationSizeMb: 48,
          maxYoungGenerationSizeMb: 8,
          stackSizeMb: 2,
        },
        stdout: true,
        stderr: true,
      },
    );
    worker.stdout?.resume();
    worker.stderr?.resume();
    const instance = worker;
    const result = await new Promise<Extraction>((resolve, reject) => {
      const expired = () =>
        reject(new ApiError(422, "DOCUMENT_PROCESSING_LIMIT"));
      abort.addEventListener("abort", expired, { once: true });
      instance.once("message", resolve);
      instance.once("error", reject);
      instance.once("exit", () => {
        abort.removeEventListener("abort", expired);
        reject(new Error("PDF process closed"));
      });
      if (abort.aborted) expired();
    });
    if ("error" in result) {
      const code = [
        "MEDIA_TOO_LARGE",
        "SCANNED_PDF_UNSUPPORTED",
        "UNSUPPORTED_PDF",
        "INVALID_MEDIA",
      ].includes(result.error)
        ? result.error
        : "INVALID_MEDIA";
      return mediaError(code, code === "MEDIA_TOO_LARGE" ? 413 : 422);
    }
    return result;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return mediaError("DOCUMENT_PROCESSING_LIMIT");
  } finally {
    try {
      await worker?.terminate();
    } finally {
      extracting = false;
    }
  }
}

const documentDecoder = new TextDecoder("utf-8", { fatal: true });

async function mediaPart(
  part: Attachment,
  state: PolicyState,
  signal?: AbortSignal,
) {
  const { limits } = state.effective;
  if (part.type === "image_url") {
    const prefix = "data:image/png;base64,";
    if (!part.image_url.url.startsWith(prefix))
      return mediaError("UNSUPPORTED_MEDIA_TYPE");
    const source = decoded(
      part.image_url.url.slice(prefix.length),
      limits.imageBytes,
    );
    const { bytes, dimension } = sanitizePng(source, limits.imageEdge);
    return {
      part: {
        type: "image_url",
        image_url: { url: prefix + bytes.toString("base64") },
      } as const,
      media: { bytes: source.length, dimension },
    };
  }
  const bytes = decoded(part.data, limits.documentBytes);
  let result: { text: string; pages: number };
  if (part.mime_type === "text/plain") {
    try {
      result = { text: documentDecoder.decode(bytes), pages: 0 };
    } catch {
      return mediaError("INVALID_MEDIA");
    }
    if (result.text.startsWith("%PDF-"))
      return mediaError("UNSUPPORTED_MEDIA_TYPE");
    if (
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(result.text)
    )
      return mediaError("INVALID_MEDIA");
  } else
    result = await extractPdf(
      bytes,
      limits.documentPages,
      limits.documentTextBytes,
      signal,
    );
  const textBytes = Buffer.byteLength(result.text);
  if (!result.text.trim()) return mediaError("INVALID_MEDIA");
  if (textBytes > limits.documentTextBytes) mediaError("MEDIA_TOO_LARGE", 413);
  return {
    part: {
      type: "text",
      text:
        "[Document supplied by user]\n" + result.text + "\n[End of document]",
    } as const,
    media: { bytes: bytes.length, pages: result.pages, textBytes },
  };
}

export async function prepareInput(
  input: Chat,
  attached: AttachedInput,
  state: PolicyState,
  signal?: AbortSignal,
): Promise<PreparedInput> {
  assertModality(attached.modality, state);
  const normalized = attached.attachment
    ? await mediaPart(attached.attachment, state, signal)
    : undefined;
  const messages: Message[] = input.messages.map(({ role, content }) => {
    if (typeof content === "string") return { role, content };
    const parts = content.map((part) =>
      part.type === "text" ? part : normalized!.part,
    );
    if (parts.every((part) => part.type === "text"))
      return { role, content: parts.map((part) => part.text).join("\n") };
    return { role, content: parts };
  });
  return { messages, modality: attached.modality, media: normalized?.media };
}
