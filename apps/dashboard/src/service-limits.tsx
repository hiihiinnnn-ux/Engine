"use client";

import { useId, useState } from "react";
import {
  fitsPolicy,
  limitNames,
  policySchema,
  profiles,
  type Limits,
  type Policy,
  type Profile,
} from "../../../packages/contracts/src/service-limits";
import { api, RequestError } from "./api";
import {
  date,
  Failure,
  Loading,
  message,
  num,
  usd,
  useData,
  type Notify,
  type Present,
} from "./components";

const copy = {
  ar: {
    application: "التطبيق",
    noApps: "لا توجد تطبيقات معيّنة لك.",
    modality: "نوع الإدخال",
    text: "نص",
    image: "صور PNG",
    document: "مستندات TXT وPDF النصية",
    audio: "صوت",
    video: "فيديو",
    unavailable: "غير متاح",
    enabled: "مفعّل",
    disabled: "متوقف",
    needsApproval: "يتطلب موافقة المشرف",
    noBudget: "نفدت الميزانية",
    selected: "الحدود المختارة",
    approved: "السقف المعتمد",
    effective: "الحد الفعلي",
    limits: "حدود الطلبات",
    recommendation: "التوصية",
    useRecommendation: "تطبيق التوصية",
    reset: "استعادة الحدود المعتمدة",
    request: "طلب الموافقة",
    save: "حفظ الحدود",
    approveSave: "اعتماد الحدود وتطبيقها",
    adminExpand: "سيُعتمد السقف المطلوب لهذه الخدمة ويُطبّق فور الحفظ.",
    appPaused: "وصول التطبيق للمحرّك متوقف. فعّله من التطبيقات المصغّرة بعد مراجعة القيود.",
    providerUnavailable: "الحفظ لا يفعّل مزوّد الوسائط غير المتاح على الخادم.",
    profile: "ملف استخدام الخدمة",
    defaults: "الحدود الافتراضية المعتمدة",
    admin: "الموافقات والحدود الإدارية",
    saveApproval: "حفظ السقف والحدود الافتراضية",
    ownership: "المطورون المعيّنون",
    noMembers: "لا يوجد مطورون نشطون للتعيين.",
    saveMembers: "حفظ التعيينات",
    requests: "طلبات الموافقة",
    noRequests: "لا توجد طلبات موافقة.",
    approve: "الموافقة والتطبيق",
    reject: "رفض",
    requestValues: "الحدود المطلوبة",
    saved: "تم حفظ التغييرات.",
    sent: "أُرسل الطلب للمراجعة.",
    budget: "المتاح هذا الشهر",
    peak: "أعلى عدد طلبات يومي خلال آخر ١٤ يوماً",
    mediaPeak: "أعلى عدد يومي لطلبات الوسائط خلال آخر ١٤ يوماً",
    upstream:
      "يرسل المحرّك صور PNG بعد التحقق منها والنص المستخرج من المستندات إلى OpenRouter. يعالج المحرّك المستندات محلياً ولا يرسل الملف الأصلي.",
    host: "الحد الأقصى للمحرّك",
    conflict: "تغيّرت السياسة. حدّث الصفحة للمراجعة والمحاولة مجدداً.",
    outside: "راجع القيم. يجب أن تكون ضمن حدود المحرّك وبترتيب منطقي.",
    needReview: "هذه القيم تتجاوز الموافقة الحالية. أرسل طلب موافقة.",
    days: "تُحسب الحصص اليومية والشهرية بالتوقيت العالمي UTC.",
    profiles: {
      chat: "محادثة نصية",
      vision: "دراسة بالصور",
      document: "تحليل مستندات",
      media: "وسائط مختلطة",
    },
    status: {
      PENDING: "قيد المراجعة",
      APPROVED: "مقبول",
      REJECTED: "مرفوض",
      SUPERSEDED: "أُغلق",
    },
    fields: {
      textBytes: "النص لكل طلب (بايت)",
      outputTokens: "رموز الإخراج لكل طلب",
      dailyApp: "طلبات التطبيق يومياً",
      dailyUser: "طلبات المستخدم يومياً",
      concurrent: "الطلبات المتزامنة",
      monthlyCents: "إنفاق التطبيق شهرياً (سنت أمريكي)",
      imageBytes: "حجم الصورة (بايت)",
      imageEdge: "أطول ضلع للصورة (بكسل)",
      documentBytes: "حجم المستند (بايت)",
      documentPages: "الصفحات لكل PDF",
      documentTextBytes: "النص المستخرج (بايت)",
      dailyMediaApp: "طلبات الوسائط للتطبيق يومياً",
      dailyMediaUser: "طلبات الوسائط للمستخدم يومياً",
    },
  },
  en: {
    application: "Application",
    noApps: "You have no assigned applications.",
    modality: "Input type",
    text: "Text",
    image: "PNG images",
    document: "TXT and text-based PDF",
    audio: "Audio",
    video: "Video",
    unavailable: "Unavailable",
    enabled: "Enabled",
    disabled: "Off",
    needsApproval: "Administrator approval required",
    noBudget: "Budget exhausted",
    selected: "Selected limits",
    approved: "Approved ceiling",
    effective: "Effective limit",
    limits: "Request limits",
    recommendation: "Recommendation",
    useRecommendation: "Apply recommendation",
    reset: "Reset to approved defaults",
    request: "Request approval",
    save: "Save limits",
    approveSave: "Approve and save limits",
    adminExpand:
      "Saving approves the required ceiling for this app and applies the limits.",
    appPaused:
      "Engine access is off for this app. Enable it in Mini applications after reviewing the limits.",
    providerUnavailable:
      "Saving does not activate a media provider that is unavailable on the server.",
    profile: "Service profile",
    defaults: "Approved defaults",
    admin: "Administrator limits and approvals",
    saveApproval: "Save ceilings and defaults",
    ownership: "Assigned developers",
    noMembers: "There are no active developers to assign.",
    saveMembers: "Save assignments",
    requests: "Approval requests",
    noRequests: "There are no approval requests.",
    approve: "Approve and apply",
    reject: "Reject",
    requestValues: "Requested limits",
    saved: "Changes saved.",
    sent: "Request sent for review.",
    budget: "Available this month",
    peak: "Peak daily requests in the last 14 days",
    mediaPeak: "Peak daily media requests in the last 14 days",
    upstream:
      "Engine sends validated PNG images and extracted document text to OpenRouter. Documents are processed locally and the original file stays with Engine for processing only.",
    host: "Engine maximum",
    conflict:
      "The policy changed. Refresh to review the latest values and try again.",
    outside:
      "Check the values. They must stay within Engine maximums and user quotas must fit within app quotas.",
    needReview:
      "These values exceed the approved ceiling. Submit an approval request.",
    days: "Daily and monthly quotas reset in UTC.",
    profiles: {
      chat: "Text and chat",
      vision: "Study and vision",
      document: "Document analysis",
      media: "Mixed media",
    },
    status: {
      PENDING: "Pending",
      APPROVED: "Approved",
      REJECTED: "Rejected",
      SUPERSEDED: "Closed",
    },
    fields: {
      textBytes: "Text per request (bytes)",
      outputTokens: "Output tokens per request",
      dailyApp: "Daily app requests",
      dailyUser: "Daily requests per user",
      concurrent: "Concurrent requests",
      monthlyCents: "Monthly app spend (US cents)",
      imageBytes: "Image size (bytes)",
      imageEdge: "Image long edge (pixels)",
      documentBytes: "Document size (bytes)",
      documentPages: "Pages per PDF",
      documentTextBytes: "Extracted text (bytes)",
      dailyMediaApp: "Daily app media requests",
      dailyMediaUser: "Daily media requests per user",
    },
  },
};
type Words = (typeof copy)[keyof typeof copy];
type Request = {
  id: string;
  requested: Policy;
  status: keyof Words["status"];
  createdAt: string;
  decidedAt: string | null;
};
type Index = {
  apps: { id: string; name: string }[];
  developers: { id: string; email: string }[];
  admin: boolean;
};
type Detail = {
  id: string;
  name: string;
  appEnabled: boolean;
  profile: Profile;
  revision: number;
  host: Policy;
  ceiling: Policy;
  defaults: Policy;
  selected: Policy;
  effective: Policy;
  recommendation: Policy;
  available: Record<"text" | "image" | "document" | "audio" | "video", boolean>;
  activity: { recentAppPeak: number; recentMediaPeak: number };
  remainingUsd: number;
  memberIds: string[];
  requests: Request[];
};
type Props = Present & { revision: number; retry: () => void; notify: Notify };

export function ServiceLimits(props: Props) {
  const labels = copy[props.locale];
  const picker = useId();
  const [selected, select] = useState("");
  const index = useData<Index>("service-limits", props.revision);
  if (index.failed) return <Failure t={props.t} retry={props.retry} />;
  if (!index.data) return <Loading t={props.t} />;
  const { apps } = index.data;
  if (!apps.length) return <p className="panel">{labels.noApps}</p>;
  const current = apps.some((app) => app.id === selected)
    ? selected
    : apps[0].id;
  return (
    <div className="service-limits">
      <div className="service-picker">
        <label htmlFor={picker}>{labels.application}</label>
        <select
          id={picker}
          value={current}
          onChange={(event) => select(event.currentTarget.value)}
        >
          {apps.map((app) => (
            <option key={app.id} value={app.id}>
              {app.name}
            </option>
          ))}
        </select>
      </div>
      <PolicyView key={current} {...props} id={current} index={index.data} />
    </div>
  );
}

function PolicyView(props: Props & { id: string; index: Index }) {
  const [generation, refresh] = useState(0);
  const path = "service-limits/" + encodeURIComponent(props.id);
  const result = useData<Detail>(path, props.revision + generation);
  if (result.failed)
    return <Failure t={props.t} retry={() => refresh((value) => value + 1)} />;
  if (!result.data) return <Loading t={props.t} />;
  return (
    <PolicyEditor
      key={result.key}
      {...props}
      detail={result.data}
      path={path}
      reload={() => refresh((value) => value + 1)}
    />
  );
}

function PolicyFields({
  title,
  value,
  set,
  detail,
  words,
  locale,
  compare = false,
}: {
  title: string;
  value: Policy;
  set: (value: Policy) => void;
  detail: Detail;
  words: Words;
  locale: Present["locale"];
  compare?: boolean;
}) {
  const prefix = useId();
  return (
    <fieldset className="service-fields">
      <legend>{title}</legend>
      <div className="service-toggles">
        {(["image", "document"] as const).map((kind) => (
          <label key={kind}>
            <input
              type="checkbox"
              checked={value.capabilities[kind]}
              onChange={(event) =>
                set({
                  ...value,
                  capabilities: {
                    ...value.capabilities,
                    [kind]: event.currentTarget.checked,
                  },
                })
              }
            />
            {words[kind]}
          </label>
        ))}
      </div>
      <div className="service-field-grid">
        {limitNames.map((key) => (
          <div key={key} className="service-field">
            <label htmlFor={prefix + key}>{words.fields[key]}</label>
            <input
              id={prefix + key}
              aria-describedby={prefix + key + "-note"}
              type="number"
              inputMode="numeric"
              min={1}
              max={detail.host.limits[key]}
              step={1}
              value={value.limits[key] || ""}
              onChange={(event) =>
                set({
                  ...value,
                  limits: {
                    ...value.limits,
                    [key]: Number(event.currentTarget.value),
                  },
                })
              }
            />
            <small id={prefix + key + "-note"}>
              {compare ? (
                <>
                  {words.approved} {num(detail.ceiling.limits[key], locale)} ·{" "}
                  {words.effective} {num(detail.effective.limits[key], locale)}
                </>
              ) : (
                <>
                  {words.host} {num(detail.host.limits[key], locale)}
                </>
              )}
            </small>
          </div>
        ))}
      </div>
    </fieldset>
  );
}

function PolicyEditor({
  t,
  locale,
  detail,
  index,
  notify,
  path,
  reload,
}: Props & {
  detail: Detail;
  index: Index;
  path: string;
  reload: () => void;
}) {
  const w = copy[locale];
  const profileInput = useId();
  const [selected, setSelected] = useState(detail.selected);
  const [ceiling, setCeiling] = useState(detail.ceiling);
  const [defaults, setDefaults] = useState(detail.defaults);
  const [profile, setProfile] = useState(detail.profile);
  const [memberIds, setMembers] = useState(detail.memberIds);
  const [busy, setBusy] = useState(false);
  const enabled = detail.effective.capabilities;
  const mediaUnavailable =
    (detail.selected.capabilities.image && !detail.available.image) ||
    (detail.selected.capabilities.document && !detail.available.document);
  const canSave =
    policySchema.safeParse(selected).success &&
    fitsPolicy(selected, detail.host);
  const within = fitsPolicy(selected, detail.ceiling);
  const submit = async (
    suffix: string,
    method: string,
    body: Record<string, unknown>,
    sent = false,
  ) => {
    setBusy(true);
    try {
      await api(path + suffix, method, { revision: detail.revision, ...body });
      notify(sent ? w.sent : w.saved);
      reload();
    } catch (error) {
      const key = error instanceof RequestError ? error.code : "";
      const translated: Record<string, string> = {
        POLICY_OUTSIDE_HARD_CAP: w.outside,
        POLICY_APPROVAL_REQUIRED: w.needReview,
        POLICY_CONFLICT: w.conflict,
        POLICY_REQUEST_NOT_COVERED: w.outside,
        POLICY_ALREADY_APPROVED: w.conflict,
        INVALID_REQUEST: w.outside,
      };
      notify(translated[key] ?? message(error, t), true);
    } finally {
      setBusy(false);
    }
  };
  const fieldProps = { detail, words: w, locale };
  const modalities = (
    ["text", "image", "document", "audio", "video"] as const
  ).map((kind) => {
    let status = w.unavailable;
    if (detail.available[kind]) {
      if (detail.remainingUsd <= 0) status = w.noBudget;
      else if (kind === "text") status = w.enabled;
      else if (kind === "image" || kind === "document") {
        if (enabled[kind]) status = w.enabled;
        else
          status = detail.ceiling.capabilities[kind]
            ? w.disabled
            : w.needsApproval;
      }
    }
    return (
      <div key={kind}>
        <dt>{w[kind]}</dt>
        <dd data-enabled={status === w.enabled}>{status}</dd>
      </div>
    );
  });
  return (
    <>
      <section className="panel service-overview">
        <div>
          <h2>{w.modality}</h2>
          <dl className="service-status">{modalities}</dl>
        </div>
        <div>
          <h2>{w.budget}</h2>
          <strong className="service-budget">
            {usd(String(Math.round(detail.remainingUsd * 1e12)), locale, true)}
          </strong>
          <p>{w.days}</p>
        </div>
        {!detail.appEnabled && (
          <p className="service-notice">{w.appPaused}</p>
        )}
        {mediaUnavailable && (
          <p className="service-notice">{w.providerUnavailable}</p>
        )}
        <p className="service-notice">{w.upstream}</p>
      </section>
      <section className="panel">
        <fieldset disabled={busy} className="service-actions">
          <legend>
            <h2>{w.limits}</h2>
          </legend>
          <PolicyFields
            title={w.selected}
            value={selected}
            set={setSelected}
            {...fieldProps}
            compare
          />
          <div className="service-buttons">
            <button
              type="button"
              className="primary"
              disabled={!canSave || (!index.admin && !within)}
              onClick={() =>
                submit("", "PUT", { action: "save", policy: selected })
              }
            >
              {index.admin && !within ? w.approveSave : w.save}
            </button>
            {!index.admin && (
              <button
                type="button"
                className="outline"
                disabled={!canSave || within}
                onClick={() =>
                  submit("/requests", "POST", { policy: selected }, true)
                }
              >
                {w.request}
              </button>
            )}
            <button
              type="button"
              className="outline"
              onClick={() => submit("", "PUT", { action: "reset" })}
            >
              {w.reset}
            </button>
          </div>
          {!within && (
            <p className="service-notice">
              {index.admin ? w.adminExpand : w.needReview}
            </p>
          )}
          <details className="service-details">
            <summary>
              {w.recommendation} · {w.profiles[detail.profile]}
            </summary>
            <p>
              {w.peak}{" "}
              <strong>{num(detail.activity.recentAppPeak, locale)}</strong> ·{" "}
              {w.mediaPeak}{" "}
              <strong>{num(detail.activity.recentMediaPeak, locale)}</strong>
            </p>
            <PolicySummary
              policy={detail.recommendation}
              w={w}
              locale={locale}
            />
            <button
              type="button"
              className="outline"
              onClick={() => submit("", "PUT", { action: "recommend" })}
            >
              {w.useRecommendation}
            </button>
          </details>
        </fieldset>
      </section>
      {index.admin && (
        <>
          <section className="panel">
            <details className="service-details">
              <summary>{w.admin}</summary>
              <fieldset disabled={busy} className="service-actions">
                <legend className="sr-only">{w.admin}</legend>
                <div className="service-picker">
                  <label htmlFor={profileInput}>{w.profile}</label>
                  <select
                    id={profileInput}
                    value={profile}
                    onChange={(event) =>
                      setProfile(event.currentTarget.value as Profile)
                    }
                  >
                    {profiles.map((value) => (
                      <option value={value} key={value}>
                        {w.profiles[value]}
                      </option>
                    ))}
                  </select>
                </div>
                <PolicyFields
                  title={w.approved}
                  value={ceiling}
                  set={setCeiling}
                  {...fieldProps}
                />
                <PolicyFields
                  title={w.defaults}
                  value={defaults}
                  set={setDefaults}
                  {...fieldProps}
                />
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    submit("/approval-ceiling", "PUT", {
                      profile,
                      ceiling,
                      defaults,
                    })
                  }
                >
                  {w.saveApproval}
                </button>
              </fieldset>
            </details>
          </section>
          <section className="panel">
            <fieldset disabled={busy} className="service-actions">
              <legend>
                <h2>{w.ownership}</h2>
              </legend>
              {index.developers.length === 0 && <p>{w.noMembers}</p>}
              <div className="service-toggles">
                {index.developers.map((dev) => (
                  <label key={dev.id}>
                    <input
                      type="checkbox"
                      checked={memberIds.includes(dev.id)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setMembers((ids) =>
                          checked
                            ? [...ids, dev.id]
                            : ids.filter((id) => id !== dev.id),
                        );
                      }}
                    />
                    <bdi>{dev.email}</bdi>
                  </label>
                ))}
              </div>
              <button
                type="button"
                className="outline"
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api(path + "/members", "PUT", {
                      accountIds: memberIds.filter((id) =>
                        index.developers.some((dev) => dev.id === id),
                      ),
                      expectedAccountIds: detail.memberIds,
                    });
                    notify(w.saved);
                    reload();
                  } catch (error) {
                    notify(message(error, t), true);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {w.saveMembers}
              </button>
            </fieldset>
          </section>
        </>
      )}
      <section className="panel">
        <h2>{w.requests}</h2>
        {detail.requests.length === 0 && <p>{w.noRequests}</p>}
        {detail.requests.map((entry) => (
          <details key={entry.id} className="service-details">
            <summary>
              {w.status[entry.status]} · {date(entry.createdAt, locale)}
            </summary>
            <h3>{w.requestValues}</h3>
            <PolicySummary policy={entry.requested} w={w} locale={locale} />
            {index.admin && entry.status === "PENDING" && (
              <div className="service-buttons">
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    const approved = structuredClone(detail.ceiling);
                    approved.capabilities.image ||=
                      entry.requested.capabilities.image;
                    approved.capabilities.document ||=
                      entry.requested.capabilities.document;
                    for (const key of limitNames)
                      approved.limits[key] = Math.max(
                        approved.limits[key],
                        entry.requested.limits[key],
                      );
                    void submit("/requests/" + entry.id, "POST", {
                      decision: "approve",
                      ceiling: approved,
                      defaults: detail.defaults,
                    });
                  }}
                >
                  {w.approve}
                </button>
                <button
                  type="button"
                  className="outline"
                  disabled={busy}
                  onClick={() =>
                    submit("/requests/" + entry.id, "POST", {
                      decision: "reject",
                    })
                  }
                >
                  {w.reject}
                </button>
              </div>
            )}
          </details>
        ))}
      </section>
    </>
  );
}

function PolicySummary({
  policy,
  w,
  locale,
}: {
  policy: Policy;
  w: Words;
  locale: Present["locale"];
}) {
  return (
    <dl className="service-summary">
      {(["image", "document"] as const).map((kind) => (
        <div key={kind}>
          <dt>{w[kind]}</dt>
          <dd>{policy.capabilities[kind] ? w.enabled : w.disabled}</dd>
        </div>
      ))}
      {(Object.keys(w.fields) as (keyof Limits)[]).map((key) => (
        <div key={key}>
          <dt>{w.fields[key]}</dt>
          <dd>{num(policy.limits[key], locale)}</dd>
        </div>
      ))}
    </dl>
  );
}
