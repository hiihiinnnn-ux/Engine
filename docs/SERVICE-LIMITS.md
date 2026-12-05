# Service Limits developer guide

## Configure an application

1. An administrator opens **Service Limits**, selects an application, and adds its owners under **Assigned developers**. An assigned developer can see this application's policy and their own approval requests. Only administrators can change assignments, ceilings, service profiles and approved defaults.
2. The administrator selects a usage profile and sets the app's ceilings and defaults. A profile declares a workload for recommendations. App names and descriptions grant no permissions. All migrated apps start text-only and retain their existing text and output limits.
3. An assigned developer changes **Selected limits** and saves them within the approved ceiling. Developers can apply the current recommendation or reset to approved defaults. To exceed the approved ceiling, edit the values and select **Request approval**. An administrator can approve and apply the proposed policy or reject it. Requests are closed when their policy revision is replaced. A concurrent update prompts the client to refresh.
4. A mini-app backend uses its existing bearer key with [the public API](API.md) and checks `GET /v1/capabilities` before accepting uploads. Each request continues to use its original `app_id` and the mini-app's stable user ID. Keep the key server-side.

Selected, approved and effective limits appear separately. Engine intersects the saved policy with host limits and enabled provider features on every request. The existing Applications page continues to update approved request and output quotas, plus activation and instructions. Current OpenRouter compatibility and remaining budget can change after the dashboard loads. Daily and monthly quotas reset in UTC. The app's spending allocation is a cap within the shared budget and does not reserve a separate pool.

Recommendations use the selected service profile, the verified enabled modalities, and peak daily app/media requests from the preceding 14 days. Recommendations stay within existing approvals. Administrators can review policy changes and old/new nonsecret values through the existing audit endpoint. The separate Service Limits endpoints expose only app names and relevant policy data. Existing developer key access and analytics roles remain as before and require an owner decision before any access changes.

## Supported attachments

- One attachment per request. PNGs may use 8-bit grayscale, RGB, grayscale-alpha or RGBA without interlacing or animation. Engine validates the signature, CRCs, dimensions, filter bytes and bounded zlib output, and strips auxiliary chunks. Hard bounds are 512 KiB decoded and 1,024 pixels on the longest side.
- UTF-8 `text/plain` must be valid text without binary control bytes. The decoded hard limit is 1 MiB per document and the extracted-text hard limit is 16 KiB.
- Text PDFs use a restricted PDF 1.0–1.7 subset with directly sized, unfiltered or Flate-only streams. The hard limit is 1 MiB, five pages, 16 KiB of extracted text, 64 streams and 2 MiB cumulative stream expansion. Object streams, encryption, active content, external resources, image objects and scanned PDFs are rejected. Text extraction runs in one isolated local worker slot, without inherited credentials, and stops after 2.5 seconds. The worker terminates after each document. Use UTF-8 if a PDF's syntax is outside the supported subset.
- Video, audio and OCR remain unavailable. If a mini-app has its own authorized transcription, submit the result as ordinary text. Engine offers no automatic ASR, OCR or paid document parser.

Input bytes and extracted text are handled in memory. Approved PNG and extracted text are sent to OpenRouter for inference. Engine stores only usage and audit metadata, including modality, counters and observed cost. Scope your own logging and retention to the same constraints.

The pinned model advertises text, image and video inputs, with text output. Engine verified streaming text and inline PNG on the Alibaba endpoint with its existing privacy filters. Document extraction is an Engine feature. [OpenRouter model listing](https://openrouter.ai/qwen/qwen3.5-flash-02-23) · [OpenRouter image input format](https://openrouter.ai/docs/guides/overview/multimodal/images)
