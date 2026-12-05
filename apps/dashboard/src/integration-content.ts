export const integrationSections = [
  {
    "id": "start",
    "ar": {
      "title": "١. تجهيز الخدمة والمفتاح",
      "paragraphs": [
        "انشر الخدمة داخل الصف أولاً. اطلب من الأدمن مزامنة التطبيقات من Mini applications إذا لم تظهر الخدمة. يجب أن يكون معرّف التطبيق هو المعرّف الحقيقي المسجل في الصف، وليس اسم الخدمة.",
        "من API Keys يختار الأدمن التطبيق ويولّد مفتاحه. ينسخ المطوّر المخوّل المفتاح إلى مدير أسرار الخادم. لا تولّد مفتاح OpenRouter خاصاً بالخدمة؛ المحرّك يدير المزوّد. عند تجديد المفتاح أو إلغائه، المفتاح السابق لا يعمل.",
        "من Service Limits يعيّن الأدمن المطوّر ويعتمد السقف والقدرات المطلوبة. احفظ الحدود، وفعّل وصول التطبيق من Mini applications. ظهور التطبيق في القائمة أو إصدار مفتاح لا يعني أن الاستدلال مفعّل. لا تستخدم حساب الأدمن بدلاً من مفتاح التطبيق."
      ]
    },
    "en": {
      "title": "1. Register the app and create its API key",
      "paragraphs": [
        "Publish the mini-app in Alsaf. Ask an administrator to run Sync applications under Mini applications if it is missing. Use the real registered app ID, not its display name.",
        "In API Keys, an administrator generates the app key. An authorized developer copies it into the backend secret manager. Do not create an OpenRouter key for the app; Engine manages the provider. Rotation or revocation invalidates the old key.",
        "In Service Limits, the administrator assigns the developer and approves the required capabilities and ceiling. Save the selected policy and enable Engine access under Mini applications. A listed app or generated key does not imply inference is enabled. Never use a dashboard account as an app credential."
      ]
    }
  },
  {
    "id": "environment",
    "ar": {
      "title": "٢. متغيرات البيئة",
      "paragraphs": [
        "هذه المتغيرات الثلاثة هي المطلوبة لربط الخادم بالمحرّك. ضعها في بيئة خادم الخدمة على Vercel أو أي استضافة تستخدمها، وأعد النشر بعد تغييرها. القيم أدناه أمثلة فقط؛ لا تستخدم NEXT_PUBLIC_ أو VITE_ مع المفتاح. لا ترفعه إلى GitHub ولا تضعه داخل تطبيق الموبايل أو المتصفح.",
        "تحقق من جلسة الصف على خادمك واستخرج user_id ثابتاً منها. لا تقبل معرّف المستخدم الذي يرسله المتصفح دون تحقق. إعدادات SSO الخاصة بخدمتك منفصلة عن متغيرات المحرّك."
      ]
    },
    "en": {
      "title": "2. Environment variables",
      "paragraphs": [
        "These three variables are required by the mini-app backend. Set them in your backend hosting secret manager (Vercel or your existing host), and redeploy after changes. Values below are placeholders. Never use NEXT_PUBLIC_ or VITE_ for the key, commit it to GitHub, or bundle it into a mobile or browser app.",
        "Verify the Alsaf session on your backend and derive a stable user_id from it. Never trust a browser-supplied user ID. Your existing SSO configuration is separate from the Engine variables."
      ]
    },
    "code": "# Server-side only: .env.local / hosting secret manager\nALSAF_ENGINE_URL=https://alsaf-ai-engine-bb977.faable.link\nMINI_APP_ID=YOUR_REGISTERED_APP_ID\nMINI_APP_ENGINE_KEY=YOUR_APP_KEY",
    "language": "dotenv"
  },
  {
    "id": "capabilities",
    "ar": {
      "title": "٣. اكتشاف القدرات والروابط",
      "paragraphs": [
        "استخدم GET /v1/capabilities مع Bearer الخاص بتطبيقك قبل عرض خيار رفع الصور أو الملفات. اقرأ app_id وmodalities وformats وlimits وmax_request_bytes وmax_attachments_per_request وbudget.remaining_usd. القيم لحظية وقد يتغير القبول بسبب استهلاك متزامن.",
        "الرابط الأساسي هو ALSAF_ENGINE_URL. مسار الاستدلال POST /v1/chat/completions، ومخطط API هو GET /openapi.json. فحص /health/live يدل على عمل العملية و/health/ready على جاهزية الاعتماديات، ولا يثبت نجاح طلب بمفتاح تطبيق. لا تتعامل مع روابط الصور الخارجية كمدخل وسائط؛ المحرّك يقبل PNG مشفراً داخل الطلب فقط."
      ]
    },
    "en": {
      "title": "3. Discover capabilities and endpoints",
      "paragraphs": [
        "Call GET /v1/capabilities with your app bearer key before showing upload controls. Read app_id, modalities, formats, limits, max_request_bytes, max_attachments_per_request and budget.remaining_usd. These are snapshots; concurrent usage may change admission.",
        "Use ALSAF_ENGINE_URL as the base origin. Inference is POST /v1/chat/completions and the schema is GET /openapi.json. /health/live checks the process; /health/ready checks dependencies and readiness, not app-key inference. External image links are not accepted as media: Engine requires inline encoded PNG."
      ]
    },
    "code": "curl --fail-with-body \"$ALSAF_ENGINE_URL/v1/capabilities\" \\\n  -H \"Authorization: Bearer $MINI_APP_ENGINE_KEY\"",
    "language": "sh"
  },
  {
    "id": "backend",
    "ar": {
      "title": "٤. عميل TypeScript للخادم",
      "paragraphs": [
        "هذا مثال عميل خادم وليس مساراً عاماً جاهزاً. اربطه بمسار Backend محمي بجلسة الصف، وضع حدوداً لحجم الطلب قبل قراءة الملف. تحقّق من الملفات والأحجام حسب capabilities؛ المحرّك يعيد التحقق بنفسه. مرّر AbortSignal وأضف مهلة مناسبة. لا تسجّل المفتاح أو المحتوى.",
        "الطلب يتضمن app_id وuser_id وmessages. الأدوار user وassistant فقط، وآخر رسالة user. لا ترسل model أو system أو tools أو provider؛ يديرها المحرّك. المثال يرسل رسالة واحدة؛ يمكن إضافة سياق المحادثة النصي ضمن الحدود."
      ]
    },
    "en": {
      "title": "4. Server-side TypeScript client",
      "paragraphs": [
        "This is a server client example, not a public authenticated route. Integrate it with your existing verified Alsaf session, enforce upload limits before reading files, and validate file types and effective capabilities. Engine validates again. Pass an AbortSignal and a suitable timeout. Never log credentials or content.",
        "Send app_id, user_id and messages. Only user and assistant roles are allowed; the final message must be user. Do not send model, system, tools or provider overrides. The example uses a single message; bounded text history is also supported."
      ]
    },
    "code": "// Node.js / TypeScript, server-only module\nconst origin = process.env.ALSAF_ENGINE_URL!;\nconst appId = process.env.MINI_APP_ID!;\nconst key = process.env.MINI_APP_ENGINE_KEY!;\n\ntype Part =\n  | { type: \"text\"; text: string }\n  | { type: \"image_url\"; image_url: { url: string } }\n  | { type: \"document\"; mime_type: \"text/plain\" | \"application/pdf\"; data: string };\n\nexport async function capabilities(signal?: AbortSignal) {\n  const res = await fetch(new URL(\"/v1/capabilities\", origin), {\n    headers: { Authorization: \"Bearer \" + key },\n    cache: \"no-store\",\n    signal,\n  });\n  if (!res.ok) throw new Error(\"Engine capabilities: \" + res.status);\n  return res.json();\n}\n\nexport async function askEngine(\n  verifiedUserId: string,\n  content: string | Part[],\n  stream = false,\n  signal?: AbortSignal,\n) {\n  // verifiedUserId MUST come from your verified server-side Alsaf session.\n  const caps = await capabilities(signal);\n  if (caps.app_id !== appId || !caps.modalities.text)\n    throw new Error(\"Engine unavailable or app mismatch\");\n  if (Array.isArray(content)) {\n    for (const part of content) {\n      if (part.type === \"image_url\" && !caps.modalities.image)\n        throw new Error(\"Images unavailable for this app\");\n      if (part.type === \"document\" && !caps.modalities.document)\n        throw new Error(\"Documents unavailable for this app\");\n    }\n  }\n  const body = JSON.stringify({\n    app_id: appId,\n    user_id: verifiedUserId,\n    messages: [{ role: \"user\", content }],\n    max_tokens: Math.min(512, caps.limits.outputTokens),\n    stream,\n  });\n  if (Buffer.byteLength(body) > caps.max_request_bytes)\n    throw new Error(\"Request too large\");\n  const res = await fetch(new URL(\"/v1/chat/completions\", origin), {\n    method: \"POST\",\n    headers: {\n      Authorization: \"Bearer \" + key,\n      \"Content-Type\": \"application/json\",\n    },\n    body,\n    signal,\n  });\n  if (!res.ok) {\n    const data = await res.json().catch(() => ({}));\n    // Return a sanitized error to UI; retain request ID and Retry-After.\n    throw new Error(data.error?.code ?? \"ENGINE_ERROR\");\n  }\n  if (stream) return res; // relay body as SSE from your authenticated backend\n  return res.json();\n}",
    "language": "ts"
  },
  {
    "id": "text",
    "ar": {
      "title": "٥. المحادثة النصية",
      "paragraphs": [
        "الرسائل النصية القديمة تبقى مدعومة. استخرج الإجابة من choices[0].message.content. يتحكم المحرّك بحد الإخراج وبالميزانية."
      ]
    },
    "en": {
      "title": "5. Text chat",
      "paragraphs": [
        "Legacy string messages remain supported. Read choices[0].message.content. Engine enforces the output limit and budget."
      ]
    },
    "code": "const result = await askEngine(verifiedUserId, \"Explain OOP.\");\n// JSON: result.choices[0].message.content\n// Tracking: result.id, result.usage",
    "language": "ts"
  },
  {
    "id": "images",
    "ar": {
      "title": "٦. رفع الصور وتحليلها",
      "paragraphs": [
        "واجهة الخدمة تتيح اختيار صورة أو الكاميرا حسب صلاحياتها. يرسل المتصفح الملف إلى Backend الخدمة، لا إلى المحرّك مباشرة. تحقّق من PNG الفعلي أو حوّل JPEG/HEIC إلى PNG بصورة آمنة في خدمتك. المحرّك لا يحوّل الصور نيابة عنك.",
        "الحد الأعلى للمحرّك 512 KiB بعد فك base64 وأطول ضلع 1024 بكسل. PNG غير متشابك أو متحرك، بعمق 8-bit من الأنواع المدعومة. قد تكون حدود الخدمة أقل؛ استخدم imageBytes وimageEdge. لا ترسل رابط HTTP أو عنوان تخزين أو أكثر من مرفق واحد في الطلب. لا تُرسل صورة شخصية دون إذن مناسب."
      ]
    },
    "en": {
      "title": "6. Upload and analyze images",
      "paragraphs": [
        "Your UI may offer a gallery or camera subject to its own permissions. Send the file to your authenticated backend, never directly to Engine from the browser. Validate PNG or safely convert JPEG/HEIC to PNG in your app. Engine does not convert other formats.",
        "Hard maximum: 512 KiB decoded and 1024 pixels on the longest edge; supported non-interlaced, non-animated 8-bit PNG. The app may have lower imageBytes/imageEdge limits. Do not send HTTP URLs, storage URLs or more than one attachment per request. Obtain appropriate permission for personal images."
      ]
    },
    "code": "// pngBytes: validated, non-interlaced 8-bit PNG Buffer.\n// Reject or safely resize/re-encode at your own backend first.\n// Enforce caps.limits.imageBytes / imageEdge before sending.\nconst result = await askEngine(verifiedUserId, [\n  { type: \"text\", text: \"Explain this image.\" },\n  {\n    type: \"image_url\",\n    image_url: { url: \"data:image/png;base64,\" + pngBytes.toString(\"base64\") },\n  },\n]);",
    "language": "ts"
  },
  {
    "id": "documents",
    "ar": {
      "title": "٧. رفع المستندات",
      "paragraphs": [
        "يدعم المحرّك TXT بترميز UTF-8 وPDF النصي المحدود؛ أقصى حجم 1 MiB، خمس صفحات PDF و16 KiB نص مستخرج. استخدم documentBytes وdocumentPages وdocumentTextBytes الفعلية. PDF المشفّر أو المصوّر أو المحتوي على عناصر صور/محتوى نشط غير مدعوم، وقد يُرفض PDF عادي إذا لم يطابق صيغة المحلل المحدودة. استخرج النص في خدمتك بطريقة آمنة عند الحاجة وأرسله TXT.",
        "الصوت والفيديو وOCR غير متاحة. لا تعد المستخدم بتلك القدرات؛ يمكن إرسال نص تفريغ صوتي تم الحصول عليه بشكل مستقل ومصرح به. المخرجات نص فقط."
      ]
    },
    "en": {
      "title": "7. Upload documents",
      "paragraphs": [
        "Engine supports valid UTF-8 TXT and a restricted text PDF subset. Hard limits: 1 MiB decoded, five PDF pages and 16 KiB extracted text. Read effective documentBytes/documentPages/documentTextBytes. Encrypted, scanned, image-containing and active-content PDFs are unsupported; other PDFs may be rejected by the restricted parser. Safely extract text in your app and submit TXT when necessary.",
        "Audio, video and OCR are unavailable. Do not advertise them. Independently authorized audio transcription may be submitted as text. Output is text only."
      ]
    },
    "code": "// fileBytes: validated Buffer; check effective document limits first.\n// mime: \"text/plain\" or \"application/pdf\"\nconst result = await askEngine(verifiedUserId, [\n  { type: \"text\", text: \"Summarize this document.\" },\n  {\n    type: \"document\",\n    mime_type: mime,\n    data: fileBytes.toString(\"base64\"),\n  },\n]);",
    "language": "ts"
  },
  {
    "id": "stream",
    "ar": {
      "title": "٨. البث المباشر SSE",
      "paragraphs": [
        "أرسل stream: true ثم مرّر البث عبر خادم الخدمة. على الواجهة حلّل أحداث data: واستخرج choices[0].delta.content. الحدث النهائي يحتوي usage وfinish_reason ثم [DONE]. قد يصل حدث error بعد HTTP 200؛ توقف وعالج الخطأ ولا تعتبر الإجابة مكتملة. ألغِ الطلب عند انقطاع المستخدم ولا تعاود الإرسال تلقائياً."
      ]
    },
    "en": {
      "title": "8. Streaming (SSE)",
      "paragraphs": [
        "Send stream: true and relay through your backend. Parse data: events, append choices[0].delta.content, and handle terminal usage/finish_reason and [DONE]. An error event can arrive after HTTP 200; stop and mark the answer incomplete. Propagate cancellation on disconnect and do not automatically replay requests."
      ]
    },
    "code": "// Inside YOUR authenticated server route, after validating inputs:\nconst upstream = await askEngine(verifiedUserId, \"Explain arrays.\", true, signal);\nif (!(upstream instanceof Response) || !upstream.body)\n  throw new Error(\"Missing stream\");\nreturn new Response(upstream.body, {\n  headers: {\n    \"Content-Type\": \"text/event-stream; charset=utf-8\",\n    \"Cache-Control\": \"no-store, no-transform\",\n  },\n});",
    "language": "ts"
  },
  {
    "id": "tracking",
    "ar": {
      "title": "٩. التتبع والميزانية",
      "paragraphs": [
        "من Analytics اختر التطبيق والفترة الزمنية لمراجعة الطلبات والتوكنات والكلفة وزمن الاستجابة. استخدم response.id لمطابقة الطلب مع السجلات. في الخطأ استخدم error.request_id إن توفر؛ في البث يكون usage في الحدث النهائي. usage.cost_usd قيمة عشرية نصية أو null عند غياب التسوية، وليست صفراً بالضرورة.",
        "الميزانية المشتركة 8 دولارات شهرياً. تخصيص إنفاق التطبيق سقف وليس رصيداً منفصلاً. يحجز المحرّك الكلفة قبل الإرسال ويسوي الاستخدام الفعلي لاحقاً. الحصص اليومية والشهرية حسب UTC. حدود الصور والمستندات تشترك في حصة الوسائط. راقب الحصص والطلبات المتزامنة؛ لا تسجل النصوص أو الصور أو الأسرار. تُرسل PNG بعد التحقق والنص المستخرج إلى OpenRouter، ولا يُرسل ملف PDF الأصلي."
      ]
    },
    "en": {
      "title": "9. Tracking and budget",
      "paragraphs": [
        "Use Analytics to select your app and date range and inspect requests, tokens, cost and latency. Match response.id to usage records and error.request_id when present. Streaming usage arrives in the terminal event. usage.cost_usd is a decimal string or null when settlement is unavailable, not necessarily zero.",
        "The shared monthly budget is $8. Per-app allocation is a cap, not a separate wallet. Engine reserves before dispatch and settles observed usage later. Daily and monthly windows use UTC; images and documents share the media quota. Monitor concurrency and limits. Do not log content, attachments or secrets. Validated PNG and extracted document text go to OpenRouter; original PDF files do not."
      ]
    }
  },
  {
    "id": "errors",
    "ar": {
      "title": "١٠. الأخطاء والفحص قبل النشر",
      "paragraphs": [
        "401 INVALID_API_KEY / API_KEY_REVOKED: تحقق من المفتاح أو اطلب تجديده. 403 APP_ID_MISMATCH / APP_DISABLED: راجع المعرف وحالة التطبيق. 413 PAYLOAD_TOO_LARGE / TEXT_TOO_LARGE / MEDIA_TOO_LARGE / MEDIA_COUNT_EXCEEDED: خفّض المحتوى. 415/422 UNSUPPORTED_MEDIA_TYPE / INVALID_MEDIA / UNSUPPORTED_PDF: تحقق من الصيغة.",
        "MODALITY_DISABLED: اطلب اعتماد القدرة أو فعّلها ضمن السقف. MODALITY_UNAVAILABLE / SERVICE_UNAVAILABLE: تحقق من جاهزية المحرّك والمزوّد والإيقاف. 429: حصة يومية/شهرية أو تزامن؛ احترم Retry-After إن وجد. 502/504: خطأ المزوّد أو مهلة، وقد تكون هناك كلفة؛ لا تكرر تلقائياً.",
        "قبل النشر: تأكد من جلسة الصف، المفتاح ومتغيرات البيئة، capabilities، طلب نصي مصرح به، ثم PNG/TXT/PDF معتمدة ببيانات اختبار غير شخصية، وأخطاء الحصص والصيغ، وإلغاء البث، وAnalytics. لا تختبر بحساب طالب حقيقي أو تنفق من الميزانية دون إذن."
      ]
    },
    "en": {
      "title": "10. Errors and pre-release checklist",
      "paragraphs": [
        "401 INVALID_API_KEY / API_KEY_REVOKED: verify or rotate the key. 403 APP_ID_MISMATCH / APP_DISABLED: verify the ID and activation. 413 PAYLOAD_TOO_LARGE / TEXT_TOO_LARGE / MEDIA_TOO_LARGE / MEDIA_COUNT_EXCEEDED: reduce the payload. 415/422 UNSUPPORTED_MEDIA_TYPE / INVALID_MEDIA / UNSUPPORTED_PDF: validate the format.",
        "MODALITY_DISABLED: get approval or enable within the ceiling. MODALITY_UNAVAILABLE / SERVICE_UNAVAILABLE: check Engine/provider readiness and pauses. 429: quotas, budget or concurrency; honor Retry-After when present. 502/504: provider error or timeout, possibly billable; do not automatically replay.",
        "Before release, verify Alsaf session, secrets, capabilities, authorized text request, approved PNG/TXT/PDF with synthetic non-personal fixtures, invalid format/quota handling, stream cancellation and Analytics. Never test using a real student's data or spend without authorization."
      ]
    }
  }
] as const;
