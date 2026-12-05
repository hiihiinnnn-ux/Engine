import { crc32, deflateSync } from "node:zlib";

function pngChunk(type: string, body: Buffer) {
  const data = Buffer.concat([Buffer.from(type), body]);
  const header = Buffer.alloc(4),
    trailer = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  trailer.writeUInt32BE(crc32(data));
  return Buffer.concat([header, data, trailer]);
}

export function fixturePng({
  edge = 16,
  expansion = 0,
  metadata = "",
  rgb = [255, 0, 0],
}: {
  edge?: number;
  expansion?: number;
  metadata?: string;
  rgb?: number[];
} = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(edge);
  header.writeUInt32BE(edge, 4);
  header[8] = 8;
  header[9] = 2;
  const pixels = Buffer.alloc(expansion || edge * (edge * 3 + 1));
  if (!expansion)
    for (let y = 0; y < edge; y++)
      for (let x = 0; x < edge; x++)
        pixels.set(rgb, y * (edge * 3 + 1) + 1 + x * 3);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    ...(metadata
      ? [pngChunk("tEXt", Buffer.from("Comment\0" + metadata))]
      : []),
    pngChunk("IDAT", deflateSync(pixels)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export function fixturePdf({
  pages = 1,
  text = "Isolated document fixture",
  compressed = false,
  expansion = 0,
  active = false,
} = {}) {
  const objects: Buffer[] = [];
  const push = (text: string) => objects.push(Buffer.from(text));
  push(
    "<< /Type /Catalog /Pages 2 0 R" +
      (active ? " /OpenAction 3 0 R" : "") +
      " >>",
  );
  push(
    "<< /Type /Pages /Count " +
      pages +
      " /Kids [" +
      Array.from({ length: pages }, (_, i) => 4 + 2 * i + " 0 R").join(" ") +
      "] >>",
  );
  push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 0; i < pages; i++) {
    push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 3 0 R >> >> /Contents " +
        (5 + 2 * i) +
        " 0 R >>",
    );
    const stream = Buffer.concat([
      Buffer.from(text ? "BT /F1 14 Tf 10 60 Td (" + text + ") Tj ET" : ""),
      Buffer.alloc(expansion, 32),
    ]);
    const data = compressed ? deflateSync(stream) : stream;
    objects.push(
      Buffer.concat([
        Buffer.from(
          "<< /Length " +
            data.length +
            (compressed ? " /Filter /FlateDecode" : "") +
            " >>\nstream\n",
        ),
        data,
        Buffer.from("\nendstream"),
      ]),
    );
  }
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let size = parts[0].length;
  for (const [index, body] of objects.entries()) {
    offsets.push(size);
    const object = Buffer.concat([
      Buffer.from(index + 1 + " 0 obj\n"),
      body,
      Buffer.from("\nendobj\n"),
    ]);
    size += object.length;
    parts.push(object);
  }
  parts.push(
    Buffer.from(
      "xref\n0 " +
        offsets.length +
        "\n0000000000 65535 f \n" +
        offsets
          .slice(1)
          .map((offset) => String(offset).padStart(10, "0") + " 00000 n \n")
          .join("") +
        "trailer\n<< /Size " +
        offsets.length +
        " /Root 1 0 R >>\nstartxref\n" +
        size +
        "\n%%EOF\n",
    ),
  );
  return Buffer.concat(parts);
}

export const imagePart = (bytes = fixturePng()) => ({
  type: "image_url",
  image_url: { url: "data:image/png;base64," + bytes.toString("base64") },
});
export const documentPart = (
  bytes: Buffer,
  mime: "text/plain" | "application/pdf" = "text/plain",
) => ({
  type: "document",
  mime_type: mime,
  data: bytes.toString("base64"),
});
