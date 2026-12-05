import { parentPort, workerData } from "node:worker_threads";
import { inflateSync } from "node:zlib";
import { getDocument } from "unpdf/pdfjs";

// Require bounded, directly sized streams. Reject extra codecs, object streams,
// image XObjects and active content. A text reader never rasterizes pages.
function preflight(bytes) {
  const source = bytes.toString("latin1");
  if (
    !/^%PDF-1\.[0-7](?:\r\n|\n|\r)/.test(source) ||
    !/%%EOF[\t\r\n ]*$/.test(source)
  )
    return "INVALID_MEDIA";
  const streams = /\bstream(?:\r\n|\r|\n)/g;
  let start = 0;
  let expanded = 0;
  let count = 0;
  let outside = "";
  for (const match of source.matchAll(streams)) {
    if (match.index < start) continue;
    if (++count > 64) return "MEDIA_TOO_LARGE";
    const prefix = source.slice(start, match.index);
    const open = prefix.lastIndexOf("<<");
    if (open < 0 || !/>>\s*$/.test(prefix)) return "UNSUPPORTED_PDF";
    const dictionary = prefix.slice(open);
    const lengthMatch = /\/Length[\x00\t\r\n\f ]+(\d+)(?=[\t\r\n />])/.exec(
      dictionary,
    );
    if (
      !lengthMatch ||
      dictionary.match(/\/Length\b/g)?.length !== 1 ||
      /\/Length\s+\d+\s+\d+\s+R\b/.test(dictionary)
    )
      return "UNSUPPORTED_PDF";
    const length = Number(lengthMatch[1]);
    const content = match.index + match[0].length;
    const end = content + length;
    const separator = /^(?:\r\n|\r|\n)?endstream\b/.exec(
      source.slice(end, end + 14),
    );
    if (!Number.isSafeInteger(length) || end > bytes.length || !separator)
      return "INVALID_MEDIA";
    let dict = dictionary;
    if (/\/Filter\b/.test(dictionary)) {
      if (
        !/\/Filter\s*\/FlateDecode\b/.test(dictionary) ||
        /\/DecodeParms\b/.test(dictionary)
      )
        return "UNSUPPORTED_PDF";
      const remaining = 2 * 1024 * 1024 - expanded;
      if (remaining <= 0) return "MEDIA_TOO_LARGE";
      try {
        const decoded = inflateSync(bytes.subarray(content, end), {
          maxOutputLength: remaining,
        });
        expanded += decoded.length;
      } catch {
        return "UNSUPPORTED_PDF";
      }
      dict = dictionary.replace(/\/Filter\s*\/FlateDecode\b/, "");
    } else {
      expanded += length;
    }
    if (expanded > 2 * 1024 * 1024) return "MEDIA_TOO_LARGE";
    outside += prefix.slice(0, open) + dict + "\n";
    start = end + separator[0].length;
  }
  outside += source.slice(start);
  if (/\/Subtype\s*\/Image\b/.test(outside)) return "SCANNED_PDF_UNSUPPORTED";
  if (
    /\b(?:stream|endstream)\b|\/[^\s<>]*#|\/(?:Filter|ObjStm|Encrypt|JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|OpenAction|AA|URI|GoToR|F)\b/.test(
      outside,
    )
  )
    return "UNSUPPORTED_PDF";
  return null;
}

async function extract() {
  const { bytes, maxPages, maxText } = workerData;
  const data = Buffer.from(bytes);
  const rejected = preflight(data);
  if (rejected) return { error: rejected };
  const task = getDocument({
    data: new Uint8Array(data),
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    isEvalSupported: false,
    useWasm: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    stopAtErrors: true,
    maxImageSize: 0,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > maxPages) return { error: "MEDIA_TOO_LARGE" };
    const parts = [];
    let size = 0;
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const reader = page.streamTextContent().getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const item of value.items) {
            if (typeof item.str !== "string" || !item.str) continue;
            size += Buffer.byteLength(item.str) + 1;
            if (size > maxText) return { error: "MEDIA_TOO_LARGE" };
            parts.push(item.str, item.hasEOL ? "\n" : " ");
          }
        }
      } finally {
        await reader.cancel();
        page.cleanup();
      }
    }
    const text = parts.join("").trim();
    return text
      ? { text, pages: pdf.numPages }
      : { error: "SCANNED_PDF_UNSUPPORTED" };
  } finally {
    await task.destroy();
  }
}

try {
  parentPort.postMessage(await extract());
} catch {
  parentPort.postMessage({ error: "INVALID_MEDIA" });
}
