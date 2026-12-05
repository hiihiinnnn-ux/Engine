"use client";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  KeyRound,
  LogOut,
  Menu,
  RefreshCw,
  X,
} from "lucide-react";
import { api, RequestError } from "./api";
import {
  adminOnly,
  Brand,
  Failure,
  Field,
  icons,
  Loading,
  message,
  PasswordForm,
  Preferences,
  type Theme,
  type Viewer,
} from "./components";
import {
  dictionary,
  sectionAtPath,
  sectionPath,
  sections,
  type Language,
  type Section,
} from "./copy";
import {
  Analytics,
  Applications,
  Audit,
  Developers,
  Overview,
  Settings,
} from "./pages";
import { ServiceLimits } from "./service-limits";
import { IntegrationDocs } from "./integration-docs";

export function Console({ children }: { children: ReactNode }) {
  const section = sectionAtPath(usePathname());
  return section ? <Dashboard section={section} /> : children;
}

function Dashboard({ section }: { section: Section }) {
  const [user, setUser] = useState<Viewer | null>();
  const [locale, setLocale] = useState<Language>("ar");
  const [theme, setTheme] = useState<Theme>("system");
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; error: boolean }>();
  const sessionRequest = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const focusHeading = useRef(false);
  const t = dictionary[locale];

  function applyLanguage(value: Language) {
    setLocale(value);
    document.documentElement.lang = value;
    document.documentElement.dir = value === "ar" ? "rtl" : "ltr";
    localStorage.setItem("alsaf-language", value);
  }
  function applyTheme(value: Theme) {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    localStorage.setItem("alsaf-theme", value);
  }
  async function load() {
    const request = ++sessionRequest.current;
    setLoadError(false);
    try {
      const account = await api<Viewer>("auth/me");
      if (request === sessionRequest.current) setUser(account);
    } catch (error) {
      if (request !== sessionRequest.current) return;
      if (error instanceof RequestError && [401, 403].includes(error.status))
        setUser(null);
      else setLoadError(true);
    }
  }
  useEffect(() => {
    applyLanguage(
      localStorage.getItem("alsaf-language") === "en" ? "en" : "ar",
    );
    const saved = localStorage.getItem("alsaf-theme");
    applyTheme(saved === "light" || saved === "dark" ? saved : "system");
  }, []);
  useEffect(() => {
    setOpen(false);
    void load();
  }, [section]);
  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (sidebar.current?.contains(target)) return;
      if (menuButton.current?.contains(target)) return;
      setOpen(false);
    }
    function dismissEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      menuButton.current?.focus();
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("keydown", dismissEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("keydown", dismissEscape);
    };
  }, [open]);
  useEffect(() => {
    if (!focusHeading.current) return;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    focusHeading.current = false;
  }, [section]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 6_000);
    return () => clearTimeout(timer);
  }, [toast]);
  const notify = (text: string, error = false) => setToast({ text, error });
  const refresh = () => setRevision((current) => current + 1);
  const signedOut = () => {
    sessionRequest.current++;
    setOpen(false);
    setUser(null);
  };
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const account = await api<Viewer>("auth/login", "POST", {
        email: form.get("email"),
        password: form.get("password"),
      });
      sessionRequest.current++;
      setUser(account);
    } catch (error) {
      notify(message(error, t), true);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await api("auth/logout", "POST");
      signedOut();
    } catch (error) {
      notify(message(error, t), true);
    } finally {
      setBusy(false);
    }
  }
  const preferenceProps = {
    t,
    locale,
    theme,
    onTheme: applyTheme,
    onLanguage: applyLanguage,
  };
  const toastView = toast && (
    <div
      className={toast.error ? "toast toast-error" : "toast"}
      role={toast.error ? "alert" : "status"}
    >
      <span>{toast.text}</span>
      <button
        type="button"
        className="icon-button"
        aria-label={t.close}
        onClick={() => setToast(undefined)}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
  if (!user || user.mustChangePassword) {
    return (
      <main className="signin">
        <section className="signin-editorial">
          <Brand label={t.logo} />
          <div className="login-title">
            <p>{t.console}</p>
            <h1>{t.brand}</h1>
            <p>{t.intro}</p>
          </div>
          <div aria-hidden="true" className="squares">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
        </section>
        <section className="signin-main">
          <div className="signin-preferences">
            <Preferences {...preferenceProps} compact />
          </div>
          <div className="signin-card">
            <span className="metric-icon">
              <KeyRound size={21} aria-hidden />
            </span>
            <h2>{user ? t.change : t.login}</h2>
            {loadError ? (
              <Failure t={t} retry={load} />
            ) : user === undefined ? (
              <Loading t={t} />
            ) : user ? (
              <>
                <PasswordForm forced t={t} onDone={signedOut} notify={notify} />
                <button className="outline" onClick={logout} disabled={busy}>
                  {t.logout}
                </button>
              </>
            ) : (
              <>
                <p>{t.loginIntro}</p>
                <form className="form" onSubmit={login}>
                  <Field label={t.email}>
                    <input
                      name="email"
                      type="email"
                      dir="ltr"
                      autoComplete="username"
                      required
                      maxLength={254}
                    />
                  </Field>
                  <Field label={t.password}>
                    <input
                      name="password"
                      type="password"
                      dir="ltr"
                      autoComplete="current-password"
                      required
                      maxLength={128}
                    />
                  </Field>
                  <button className="primary signin-submit" disabled={busy}>
                    {t.login}
                    {locale === "ar" ? (
                      <ArrowDownLeft size={18} aria-hidden />
                    ) : (
                      <ArrowUpRight size={18} aria-hidden />
                    )}
                  </button>
                </form>
              </>
            )}
          </div>
        </section>
        {toastView}
      </main>
    );
  }

  const allowed = section && (!adminOnly(section) || user.role === "ADMIN");
  const current = allowed ? section : "overview";
  const viewProps = {
    t,
    locale,
    viewer: user,
    revision,
    retry: refresh,
    notify,
  };
  let panel;
  switch (current) {
    case "overview":
      panel = <Overview {...viewProps} />;
      break;
    case "applications":
      panel = <Applications {...viewProps} />;
      break;
    case "api-keys":
      panel = <Applications {...viewProps} keysOnly />;
      break;
    case "service-limits":
      panel = <ServiceLimits {...viewProps} />;
      break;
    case "integration-docs":
      panel = <IntegrationDocs {...viewProps} />;
      break;
    case "analytics":
      panel = <Analytics {...viewProps} />;
      break;
    case "developers":
      panel = <Developers {...viewProps} />;
      break;
    case "audit":
      panel = <Audit {...viewProps} />;
      break;
    case "settings":
      panel = (
        <Settings
          {...viewProps}
          preferences={<Preferences {...preferenceProps} />}
          signedOut={signedOut}
        />
      );
      break;
  }
  return (
    <div className="layout">
      <aside
        ref={sidebar}
        id="dashboard-sidebar"
        className={open ? "sidebar open" : "sidebar"}
      >
        <div className="sidebar-brand">
          <Brand label={t.logo} />
          <span>{t.brand}</span>
        </div>
        <nav aria-label={t.console}>
          {sections
            .filter((item) => user.role === "ADMIN" || !adminOnly(item))
            .map((item) => {
              const Icon = icons[item];
              return (
                <Link
                  href={sectionPath(item)}
                  key={item}
                  onNavigate={() => {
                    setOpen(false);
                    focusHeading.current = current !== item;
                  }}
                  aria-current={current === item ? "page" : undefined}
                >
                  <Icon size={19} aria-hidden />
                  <span>{t[item]}</span>
                </Link>
              );
            })}
        </nav>
        <div className="sidebar-account">
          <span className="avatar" aria-hidden>
            {user.email.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <strong>
              {user.role === "ADMIN" ? t.administrator : t.developer}
            </strong>
            <small dir="ltr">{user.email}</small>
          </div>
        </div>
      </aside>
      <div className="layout-main">
        <header className="topbar">
          <div className="row-inline">
            <button
              type="button"
              ref={menuButton}
              className="icon-button mobile-menu"
              onClick={() => setOpen((value) => !value)}
              aria-controls="dashboard-sidebar"
              aria-expanded={open}
              aria-label={t.menu}
            >
              <Menu size={21} aria-hidden />
            </button>
            <span>{t.console}</span>
          </div>
          <div className="row-inline">
            <Preferences {...preferenceProps} compact />
            <button
              type="button"
              className="outline signout"
              onClick={logout}
              disabled={busy}
              aria-label={t.logout}
            >
              <LogOut size={16} aria-hidden />
              <span>{t.logout}</span>
            </button>
          </div>
        </header>
        <main className="content" data-section={current} key={current}>
          <header className="page-heading row">
            <div>
              <h1 ref={heading} tabIndex={-1}>
                {t[current]}
              </h1>
              <p>{t[(current + "Intro") as keyof typeof t]}</p>
            </div>
            <button className="outline refresh" onClick={refresh}>
              <RefreshCw size={16} aria-hidden />
              {t.refresh}
            </button>
          </header>
          {panel}
        </main>
        {toastView}
      </div>
    </div>
  );
}
