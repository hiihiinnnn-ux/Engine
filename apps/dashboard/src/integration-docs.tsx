"use client";

import Link from "next/link";
import { Copy, Download, FileCode } from "lucide-react";
import type { Notify, Present } from "./components";
import { integrationSections } from "./integration-content";

const words = {
  ar: {
    title: "دليل ربط الخدمة بالمحرّك",
    intro:
      "دليل للمطورين والإدارة: من إعداد المفتاح إلى اختبار الربط وتتبع الاستهلاك.",
    download: "تحميل الدليل (Markdown)",
    copy: "نسخ الدليل",
    agent: "نسخ للوكيل البرمجي",
    copied: "تم النسخ",
    failed: "تعذّر النسخ. حمّل الملف بدلاً من ذلك.",
    contents: "المحتويات",
    api: "مخطط OpenAPI",
    keys: "مفاتيح API",
    limits: "حدود الخدمة",
    analytics: "الإحصائيات",
    agentIntro:
      "نفّذ هذا الدليل داخل Backend الخدمة الحالية. افحص البنية والمصادقة أولاً، وحافظ على التصميم والبيانات. استخدم المتغيرات السرية الموجودة فقط ولا تخترع مفاتيح أو تضعها في الكود. لا تفعّل وسائط غير متاحة أو تتجاوز الحصص. اختبر ببيانات اصطناعية دون استهلاك مدفوع غير مصرح به، واذكر ما لم تتحقق منه.",
  },
  en: {
    title: "Engine integration guide",
    intro:
      "For administrators and developers: from app credentials to integration tests and usage tracking.",
    download: "Download guide (Markdown)",
    copy: "Copy guide",
    agent: "Copy for coding agent",
    copied: "Copied",
    failed: "Copy failed. Download the guide instead.",
    contents: "Contents",
    api: "OpenAPI schema",
    keys: "API Keys",
    limits: "Service Limits",
    analytics: "Analytics",
    agentIntro:
      "Implement this guide in the existing app backend. Inspect the architecture and authentication first; preserve the design and data. Use configured secret variables only. Never invent credentials or embed them in code. Do not enable unavailable modalities or bypass quotas. Test with synthetic fixtures without unauthorized paid usage and report anything not verified.",
  },
};

function markdown(locale: Present["locale"]) {
  const w = words[locale];
  const sections = integrationSections.map((section) => {
    const item = section[locale];
    const body = ["## " + item.title, ...item.paragraphs];
    if ("code" in section)
      body.push("```" + section.language + "\n" + section.code + "\n```");
    return body.join("\n\n");
  });
  return ["# " + w.title, w.intro, ...sections].join("\n\n") + "\n";
}

export function IntegrationDocs({
  locale,
  notify,
}: Present & { notify: Notify }) {
  const w = words[locale];
  const guide = markdown(locale);
  async function copy(forAgent = false) {
    try {
      await navigator.clipboard.writeText(
        forAgent ? w.agentIntro + "\n\n" + guide : guide,
      );
      notify(w.copied);
    } catch {
      notify(w.failed, true);
    }
  }
  function download() {
    const blob = new Blob([guide], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "alsaf-engine-integration-" + locale + ".md";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="integration-docs">
      <section className="panel integration-header">
        <h2>{w.title}</h2>
        <p>{w.intro}</p>
        <div className="integration-actions">
          <button className="primary" type="button" onClick={download}>
            <Download size={16} aria-hidden />
            {w.download}
          </button>
          <button className="outline" type="button" onClick={() => copy()}>
            <Copy size={16} aria-hidden />
            {w.copy}
          </button>
          <button className="outline" type="button" onClick={() => copy(true)}>
            <FileCode size={16} aria-hidden />
            {w.agent}
          </button>
        </div>
        <div className="integration-links">
          <Link href="/api-keys">{w.keys}</Link>
          <Link href="/service-limits">{w.limits}</Link>
          <Link href="/analytics">{w.analytics}</Link>
          <a href="/openapi.json" target="_blank" rel="noreferrer">
            {w.api}
          </a>
        </div>
      </section>
      <section className="panel">
        <h2>{w.contents}</h2>
        <ol className="integration-contents">
          {integrationSections.map((section) => (
            <li key={section.id}>
              <a href={"#docs-" + section.id}>{section[locale].title}</a>
            </li>
          ))}
        </ol>
      </section>
      {integrationSections.map((section) => (
        <section
          className="panel integration-section"
          id={"docs-" + section.id}
          key={section.id}
        >
          <h2>{section[locale].title}</h2>
          {section[locale].paragraphs.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
          {"code" in section && (
            <pre className="snippet-code" dir="ltr">
              <code>{section.code}</code>
            </pre>
          )}
        </section>
      ))}
    </div>
  );
}
