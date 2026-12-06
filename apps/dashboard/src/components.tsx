"use client";
import {
  ArrowLeftRight,
  ChartNoAxesCombined,
  LayoutDashboard,
  ListChecks,
  Settings2,
  Users,
  Boxes,
  Languages,
  Moon,
  Sun,
  Monitor,
  RefreshCw,
  Activity,
  Coins,
  Gauge,
  Zap,
  KeyRound,
  BookOpen,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { Pill, Table } from "../../../packages/ui/src/primitives";
import { api, RequestError } from "./api";
import type { Copy, Section } from "./copy";
import type { Language } from "./copy";
import { UsageChart } from "./usage-chart";

export const icons = {
  overview: LayoutDashboard,
  applications: Boxes,
  "api-keys": KeyRound,
  "service-limits": Gauge,
  "integration-docs": BookOpen,
  analytics: ChartNoAxesCombined,
  developers: Users,
  audit: ListChecks,
  settings: Settings2,
};
export const adminOnly = (section: Section) =>
  section === "developers" || section === "audit";
export type Theme = "system" | "light" | "dark";
export type Viewer = {
  id: string;
  email: string;
  role: "ADMIN" | "DEVELOPER";
  mustChangePassword: boolean;
};
export type Pager = { page: number; total: number; pageSize: number };
export type Present = { t: Copy; locale: Language };
export type Notify = (message: string, error?: boolean) => void;

export function useData<T>(path: string, revision = 0) {
  const [state, set] = useState<{ key: string; data?: T; failed?: boolean }>({
    key: "",
  });
  const key = path + ":" + revision;
  useEffect(() => {
    let live = true;
    api<T>(path).then(
      (data) => {
        if (live) set({ key, data });
      },
      () => {
        if (live) set({ key, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [path, key]);
  return state.key === key ? state : { key };
}

export function message(error: unknown, t: Copy) {
  if (!(error instanceof RequestError)) return t.error;
  const errors: Record<string, string> = {
    INVALID_CREDENTIALS: t.invalidCredentials,
    LOGIN_RATE_LIMITED: t.loginLimited,
    ACCOUNT_DISABLED: t.accountDisabled,
    ALREADY_EXISTS: t.accountExists,
    ACCOUNT_ROLE_MISMATCH: t.accountRoleMismatch,
    FORBIDDEN: t.accountForbidden,
    INVALID_REQUEST: t.invalidInput,
    INVALID_PASSWORD_CHANGE: t.invalidInput,
    SYNC_UPSTREAM_ERROR: t.syncFailed,
    SYNC_INVALID_RESPONSE: t.syncFailed,
    SYNC_UNAVAILABLE: t.syncFailed,
  };
  const description = errors[error.code] ?? t.error;
  return error.requestId
    ? description + " (" + error.requestId + ")"
    : description;
}
export const num = (
  value: number | string | null | undefined,
  locale: Language,
) =>
  value === null || value === undefined
    ? "—"
    : new Intl.NumberFormat(locale).format(Number(value));
export const usd = (
  value: string | null | undefined,
  locale: Language,
  precise = false,
) =>
  value === null || value === undefined
    ? "—"
    : new Intl.NumberFormat(locale, {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: precise ? 9 : 2,
      }).format(Number(value) / 1e12);
export const date = (value: string | null, locale: Language) =>
  value
    ? new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(new Date(value))
    : "—";

export function Brand({ label }: { label: string }) {
  return (
    <span className="brand-art">
      <img className="brand-light" src="/brand/logo.svg" alt={label} />
      <img className="brand-dark" src="/brand/logo-white.svg" alt={label} />
    </span>
  );
}

export function Preferences({
  t,
  locale,
  theme,
  onLanguage,
  onTheme,
  compact,
}: Present & {
  theme: Theme;
  onLanguage: (v: Language) => void;
  onTheme: (v: Theme) => void;
  compact?: boolean;
}) {
  const appearance = { light: Sun, dark: Moon, system: Monitor };
  return (
    <div className={compact ? "preferences compact" : "preferences"}>
      <div className="row-inline">
        <Languages size={17} aria-hidden />
        <label
          className={compact ? "sr-only" : undefined}
          htmlFor={compact ? "quick-language" : "language"}
        >
          {t.language}
        </label>
        <select
          id={compact ? "quick-language" : "language"}
          value={locale}
          onChange={(event) =>
            onLanguage(event.currentTarget.value as Language)
          }
        >
          <option value="ar">العربية</option>
          <option value="en">English</option>
        </select>
      </div>
      <div className="row-inline" role="group" aria-label={t.appearance}>
        {(Object.keys(appearance) as Theme[]).map((value) => {
          const Icon = appearance[value];
          return (
            <button
              key={value}
              type="button"
              className="icon-button"
              title={t[value]}
              aria-label={t[value]}
              aria-pressed={theme === value}
              onClick={() => onTheme(value)}
            >
              <Icon size={16} aria-hidden />
              {!compact && t[value]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function PasswordForm({
  t,
  forced,
  onDone,
  notify,
}: {
  t: Copy;
  forced?: boolean;
  onDone: () => void;
  notify: Notify;
}) {
  const [busy, setBusy] = useState(false);
  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api("auth/password", "POST", {
        current: form.get("current"),
        password: form.get("new"),
      });
      onDone();
      notify(t.signInAgain);
    } catch (error) {
      notify(message(error, t), true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={change}>
      {forced && <p>{t.forced}</p>}
      <Field label={t.current}>
        <input
          name="current"
          type="password"
          autoComplete="current-password"
          required
          maxLength={128}
        />
      </Field>
      <Field label={t.newPassword}>
        <input
          name="new"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={128}
        />
      </Field>
      <button disabled={busy} className="primary">
        {t.change}
      </button>
    </form>
  );
}

export function Loading({ t, cards = false }: { t: Copy; cards?: boolean }) {
  return (
    <div className="data-loading" aria-busy="true" aria-label={t.loading}>
      <div
        className={cards ? "skeleton-cards" : "data-loading"}
        aria-hidden="true"
      >
        {[1, 2, 3, 4].map((item) => (
          <div className="skeleton" key={item} />
        ))}
      </div>
    </div>
  );
}
export function Failure({ t, retry }: { t: Copy; retry: () => void }) {
  return (
    <div className="empty" role="alert">
      <p>{t.error}</p>
      <button className="outline" onClick={retry}>
        <RefreshCw size={14} aria-hidden />
        {t.retry}
      </button>
    </div>
  );
}

export function Pagination({
  data,
  t,
  set,
}: {
  data: Pager;
  t: Copy;
  set: (v: number) => void;
}) {
  return (
    <div className="pagination">
      <button
        className="outline"
        disabled={data.page <= 1}
        onClick={() => set(data.page - 1)}
      >
        {t.previous}
      </button>
      <b dir="ltr">
        {data.page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}
      </b>
      <button
        className="outline"
        disabled={data.page * data.pageSize >= data.total}
        onClick={() => set(data.page + 1)}
      >
        {t.next}
      </button>
    </div>
  );
}

type Log = {
  requestId: string;
  appId: string;
  appName?: string;
  userId: string;
  cost: string | null;
  outcome: string;
  createdAt: string;
  latencyMs: number | null;
};
type UsageSums = {
  cost: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
};
export type AnalyticsData = Pager & {
  summary: {
    _count: number;
    _sum: UsageSums;
    _avg: {
      latencyMs: number | null;
      firstTokenMs: number | null;
      gatewayMs: number | null;
    };
  };
  failures: number;
  chart: { day: string; requests: string; cost: string | null }[];
  applications: {
    appId: string;
    appName?: string;
    failures: number;
    _count: { _all: number };
    _sum: UsageSums;
    _avg: { latencyMs: number | null; firstTokenMs: number | null };
  }[];
  users: {
    appId: string;
    appName?: string;
    userId: string;
    _count: { userId: number };
  }[];
  logs: Log[];
  active: number;
  pending: number;
  paused: boolean;
  ready: boolean;
  model: string;
  budget: {
    spent: string;
    limit: string;
    reserved: string;
    remaining: string;
    utilization: number;
    warning: boolean;
  };
};

function CountUp({
  value,
  locale,
  currency = false,
}: {
  value: number;
  locale: Language;
  currency?: boolean;
}) {
  const visual = useRef<HTMLSpanElement>(null);
  const end = currency ? usd(String(value), locale) : num(value, locale);
  useEffect(() => {
    const node = visual.current;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    if (!node) return;
    node.textContent = end;
    if (!Number.isFinite(value) || !value || preference.matches) return;
    const formatter = new Intl.NumberFormat(
      locale,
      currency
        ? {
            style: "currency",
            currency: "USD",
            maximumFractionDigits: 2,
          }
        : { maximumFractionDigits: 0 },
    );
    const target = currency ? value / 1e12 : value;
    const started = performance.now();
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      node.textContent = end;
    };
    const tick = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - started) / 220));
      node.textContent = formatter.format(target * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    node.textContent = formatter.format(0);
    frame = requestAnimationFrame(tick);
    preference.addEventListener("change", stop);
    return () => {
      cancelAnimationFrame(frame);
      preference.removeEventListener("change", stop);
    };
  }, [currency, end, locale, value]);
  return (
    <>
      <span className="metric-number" aria-hidden="true">
        <span>{end}</span>
        <span className="metric-number-current" ref={visual}>
          {end}
        </span>
      </span>
      <span className="sr-only">{end}</span>
    </>
  );
}

export function MetricCards({
  data,
  t,
  locale,
  overview,
}: Present & { data: AnalyticsData; overview?: boolean }) {
  const milliseconds = (value: number | null) =>
    value === null
      ? "—"
      : num(Math.round(value), locale) + " " + t.milliseconds;
  const ratio = data.summary._count
    ? ((100 * data.failures) / data.summary._count).toFixed(1) + "%"
    : "—";
  const budgetPercent = Math.min(100, data.budget.utilization);
  return (
    <div className="metric-grid">
      {overview && (
        <article className="panel spend">
          <div className="row">
            <span>{t.spent}</span>
            <span className="metric-icon">
              <Coins size={19} aria-hidden />
            </span>
          </div>
          <strong>
            <CountUp
              value={Number(data.budget.spent)}
              locale={locale}
              currency
            />
          </strong>
          <div className="budget-track">
            <progress
              className="sr-only"
              value={budgetPercent}
              max={100}
              aria-label={t.budget}
            />
            <span
              className="budget-fill"
              aria-hidden="true"
              style={{ "--budget-value": budgetPercent / 100 } as CSSProperties}
            />
          </div>
          <div className="row">
            <span>
              {usd(data.budget.limit, locale)} · {t.budget}
            </span>
            <b dir="ltr">{data.budget.utilization}%</b>
          </div>
          <small>
            {t.remaining} {usd(data.budget.remaining, locale)} · {t.reserved}{" "}
            {usd(data.budget.reserved, locale, true)}
          </small>
          {data.budget.warning && (
            <p className="warning" role="status">
              {t.warning}
            </p>
          )}
        </article>
      )}
      <article className="panel">
        <div className="row">
          <span>{t.requests}</span>
          <span className="metric-icon">
            <Activity size={19} aria-hidden />
          </span>
        </div>
        <strong>
          <CountUp value={data.summary._count} locale={locale} />
        </strong>
        <small>
          {t.successful} {num(data.summary._count - data.failures, locale)} ·{" "}
          {t.failures} {num(data.failures, locale)} ({ratio})
        </small>
      </article>
      <article className="panel">
        <div className="row">
          <span>{t.latency}</span>
          <span className="metric-icon">
            <Gauge size={19} aria-hidden />
          </span>
        </div>
        <strong>{milliseconds(data.summary._avg.latencyMs)}</strong>
        <small>
          {t.ttft} {milliseconds(data.summary._avg.firstTokenMs)} · {t.gateway}{" "}
          {milliseconds(data.summary._avg.gatewayMs)}
        </small>
      </article>
      <article className="panel">
        <div className="row">
          <span>
            {t.input} / {t.output}
          </span>
          <span className="metric-icon">
            <Zap size={19} aria-hidden />
          </span>
        </div>
        <strong>
          <CountUp value={data.summary._sum.inputTokens ?? 0} locale={locale} />{" "}
          <span>/</span>{" "}
          <CountUp
            value={data.summary._sum.outputTokens ?? 0}
            locale={locale}
          />
        </strong>
        <small>
          {t.pending} {num(data.pending, locale)}
          {overview
            ? " · " + t.activeApps + " " + num(data.active, locale)
            : ""}
        </small>
      </article>
    </div>
  );
}

export function Usage({ data, t, locale }: Present & { data: AnalyticsData }) {
  const maximum = Math.max(
    1,
    ...data.chart.map((point) => Number(point.requests)),
  );
  return (
    <div className="usage-grid">
      <article className="panel chart">
        <h2>{t.usage}</h2>
        {data.chart.length ? (
          <UsageChart
            key={data.chart[0].day + data.chart.at(-1)?.day}
            label={t.usage}
            locale={locale}
            points={data.chart.map((point) => ({
              day: point.day,
              height: (Number(point.requests) / maximum) * 100,
              description: `${point.day} · ${t.requests} ${num(point.requests, locale)} · ${t.cost} ${usd(point.cost, locale, true)}`,
            }))}
          />
        ) : (
          <div className="empty chart-empty">
            <ChartNoAxesCombined size={24} aria-hidden />
            {t.empty}
          </div>
        )}
      </article>
      <article className="panel">
        <h2>{t.topUsers}</h2>
        <Table
          columns={[t.user, t.application, t.requests]}
          rows={data.users.map((row) => [
            <bdi key="u">{row.userId}</bdi>,
            <bdi key="a">{row.appName || row.appId}</bdi>,
            num(row._count.userId, locale),
          ])}
          empty={t.empty}
        />
      </article>
      <article className="panel wide">
        <h2>{t.topApps}</h2>
        <Table
          columns={[
            t.application,
            t.requests,
            t.cost,
            t.input,
            t.output,
            t.failures,
            t.latency,
            t.ttft,
          ]}
          rows={data.applications.map((row) => [
            <bdi key="a">{row.appName || row.appId}</bdi>,
            num(row._count._all, locale),
            usd(row._sum.cost, locale, true),
            num(row._sum.inputTokens, locale),
            num(row._sum.outputTokens, locale),
            num(row.failures, locale),
            num(
              row._avg.latencyMs === null
                ? null
                : Math.round(row._avg.latencyMs),
              locale,
            ),
            num(
              row._avg.firstTokenMs === null
                ? null
                : Math.round(row._avg.firstTokenMs),
              locale,
            ),
          ])}
          empty={t.empty}
        />
      </article>
    </div>
  );
}
export function UsageLogs({
  data,
  t,
  locale,
  setPage,
}: Present & { data: AnalyticsData; setPage?: (page: number) => void }) {
  return (
    <article className="panel">
      <h2>{t.recent}</h2>
      <Table
        columns={[
          t.time,
          t.application,
          t.user,
          t.result,
          t.cost,
          t.latency,
          t.requestId,
        ]}
        rows={data.logs.map((row) => [
          date(row.createdAt, locale),
          <bdi key="a">{row.appName || row.appId}</bdi>,
          <bdi key="u">{row.userId}</bdi>,
          <Pill key="r" good={row.outcome === "SUCCESS"}>
            {row.outcome === "SUCCESS" ? t.successful : row.outcome}
          </Pill>,
          row.cost === null ? t.pending : usd(row.cost, locale, true),
          num(row.latencyMs, locale),
          <code key="id" dir="ltr">
            {row.requestId}
          </code>,
        ])}
        empty={t.empty}
      />
      {setPage && <Pagination data={data} t={t} set={setPage} />}
    </article>
  );
}
export function Health({ data, t }: { data: AnalyticsData; t: Copy }) {
  return (
    <div className="panel row health">
      <div className="row-inline">
        <ArrowLeftRight size={18} aria-hidden />
        <span>{t.health}</span>
        <Pill key={String(data.ready)} good={data.ready}>
          {data.ready ? t.ready : t.unavailable}
        </Pill>
      </div>
      <div className="row-inline">
        <span>{t.model}</span>
        <code dir="ltr">{data.model}</code>
      </div>
    </div>
  );
}
