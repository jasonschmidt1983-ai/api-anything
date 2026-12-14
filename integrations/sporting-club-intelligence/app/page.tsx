"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import {
  Activity, AlertTriangle, ArrowLeft, BarChart3, Building2, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Compass, Database,
  Download, ExternalLink, FileText, Filter, Globe2, KeyRound, LayoutDashboard, LogOut, Mail, MapPin, Menu, Phone, Play, RefreshCw, Search,
  ShieldCheck, Sparkles, Target, Trophy, Upload, Users, X,
} from "lucide-react";
import Sidebar from "./Sidebar";
import { THEMES, isTheme, type ThemeId } from "../lib/nav";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "", key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const supabase = url && key ? createClient(url, key) : null;

type Api = <T = any>(path: string, init?: RequestInit) => Promise<T>;
type Club = Record<string, any>;

const CLASS_LABELS: Record<string, string> = {
  grassroots_club: "Grassroots club", junior_club: "Junior club", senior_club: "Senior club", junior_senior_club: "Junior & senior club",
  womens_club: "Women's club", inclusive_organisation: "Inclusive organisation", state_sporting_organisation: "State sporting organisation",
  regional_association: "Regional association", local_association: "Local association", league_competition: "League / competition",
  sporting_facility: "Sporting facility", community_organisation: "Community / licensed venue", school_program: "School program",
  inactive_dissolved: "Inactive / dissolved", unclassified: "Unclassified",
};
const ACCESS_LABELS: Record<string, string> = {
  integrated: "Integrated", accessible_not_integrated: "Accessible – not yet integrated", requires_permission: "Needs permission / API key",
  blocked: "Blocked", not_club_level: "Not club-level", untested: "Not yet tested", retired: "Retired",
};
const FIELD_LABELS: Record<string, string> = { website_url: "Website", contact_email: "Email", phone: "Phone", facebook_url: "Facebook", instagram_url: "Instagram" };
const fmtDate = (v?: string | null) => (v ? new Date(v).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "—");
const fmtN = (v: any) => (typeof v === "number" ? v.toLocaleString("en-AU") : v ?? "—");
const place = (c: Club) => [c.suburb, c.postcode, c.state].filter(Boolean).join(" ") || c.lga || "Location not recorded";
const href = (u?: string | null) => (!u ? "#" : /^https?:/i.test(u) ? u : `https://${u}`);

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<string>("Overview");
  const [clubId, setClubId] = useState<string | null>(null);
  const [preset, setPreset] = useState<Record<string, string> | null>(null);
  const [overview, setOverview] = useState<any>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeId>("navy");
  const menuBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => { try { const t = localStorage.getItem("sci-theme"); if (isTheme(t)) setTheme(t); } catch { /* storage unavailable */ } }, []);
  const chooseTheme = (t: ThemeId) => { setTheme(t); try { localStorage.setItem("sci-theme", t); } catch { /* storage unavailable */ } };
  const closeMenu = () => { setMenuOpen(false); menuBtn.current?.focus(); };

  useEffect(() => {
    if (!supabase) { setMessage("Configure the Supabase public URL and anon key."); setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const api: Api = useCallback(async (path, init) => {
    const { data } = await supabase!.auth.getSession();
    const token = data.session?.access_token || session?.access_token || "";
    const isForm = typeof FormData !== "undefined" && init?.body instanceof FormData;
    const r = await fetch(path, { ...init, cache: "no-store", headers: { Authorization: "Bearer " + token, ...(isForm ? {} : { "Content-Type": "application/json" }), ...(init?.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
    return j;
  }, [session]);

  const loadOverview = useCallback(() => { api("/api/overview").then(setOverview).catch((e) => setMessage(e.message)); }, [api]);
  useEffect(() => { if (session) loadOverview(); else setOverview(null); }, [session, loadOverview]);

  const go = (t: string, p?: Record<string, string>) => { setTab(t); setClubId(null); setPreset(p || null); setMessage(""); window.scrollTo(0, 0);
    // The drawer hides the button that had focus, so hand focus to the page it opened.
    if (menuOpen) { setMenuOpen(false); requestAnimationFrame(() => document.getElementById("content")?.focus({ preventScroll: true })); } };
  const openClub = (id: string) => { setClubId(id); window.scrollTo(0, 0); };

  async function signIn(e: FormEvent) {
    e.preventDefault(); if (!supabase) return; setMessage("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setMessage(error.message === "Invalid login credentials" ? "That email and password don't match. If you haven't set a password yet, use the email link instead." : error.message);
  }
  async function sendLink() {
    if (!supabase) return; if (!email) { setMessage("Enter your email address first."); return; }
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.origin } });
    setMessage(error ? (error.status === 429 ? "Too many sign-in emails were sent. Wait about an hour, then try once." : error.message) : "Check your email for a secure sign-in link.");
  }

  if (loading) return <main className="center"><div className="spinner" />Loading workspace…</main>;
  if (!session) return (
    <main className="login"><section className="login-card">
      <div className="logo"><Trophy /></div>
      <p className="eyebrow">AUSTRALIAN SPORT · CLUB INTELLIGENCE</p>
      <h1>Know your clubs.</h1>
      <p className="muted">Find the clubs you don't know yet. Keep the ones you do up to date.</p>
      <form onSubmit={signIn}>
        <label htmlFor="email">Email address</label>
        <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" required />
        <label htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <button className="primary">Sign in</button>
      </form>
      <button type="button" className="link email-link" onClick={sendLink}>No password yet? Email me a sign-in link</button>
      {message && <p className="notice">{message}</p>}
      <small>Private workspace · approved accounts only</small>
    </section></main>
  );

  const stats = overview?.stats || {};
  const badge = (t: string) => {
    const n = t === "Club Discovery" ? stats.discovered : t === "Data Verification" ? (stats.possible_duplicates || 0) + (stats.duplicate_pairs || 0) + (stats.contact_conflicts || 0) + (stats.needs_review_clubs || 0) : 0;
    return n ? { n: String(fmtN(n)), label: t === "Club Discovery" ? "newly discovered" : "to review" } : null;
  };

  return (
    <div className="shell" data-theme={theme}>
      <a className="skip" href="#content">Skip to content</a>
      <Sidebar current={clubId ? "" : tab} open={menuOpen} email={session.user.email || ""} badge={badge} go={go}
        onClose={closeMenu} onSignOut={() => supabase?.auth.signOut()} />
      <main className="main" id="content" tabIndex={-1}>
        <header className="top">
          <button ref={menuBtn} type="button" className="menu-btn" aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen} aria-controls="sidebar" onClick={() => setMenuOpen(!menuOpen)}><Menu size={18} aria-hidden="true" /></button>
          <span>Workspace › {clubId ? "Club profile" : tab}</span>
          <b>● NSW & ACT FOCUS · {fmtN(stats.total)} ORGANISATIONS</b>
        </header>
        <div className="content">
          {message && <div className="notice" role="alert">{message}<button className="icon" onClick={() => setMessage("")} aria-label="Dismiss"><X size={14} /></button></div>}
          {clubId ? <ClubProfile api={api} id={clubId} back={() => setClubId(null)} onError={setMessage} />
            : tab === "Overview" ? <Overview data={overview} reload={loadOverview} go={go} openClub={openClub} />
            : tab === "National Club Directory" ? <Directory api={api} options={overview?.options} preset={preset} openClub={openClub} onError={setMessage} />
            : tab === "Club Discovery" ? <Discovery api={api} openClub={openClub} onError={setMessage} onChange={loadOverview} />
            : tab === "My Portfolio" ? <Portfolio api={api} openClub={openClub} onError={setMessage} />
            : tab === "Contact Intelligence" ? <ContactIntel api={api} stats={stats} openClub={openClub} onError={setMessage} onChange={loadOverview} go={go} />
            : tab === "Data Verification" ? <Verification api={api} stats={stats} openClub={openClub} onError={setMessage} onChange={loadOverview} go={go} />
            : tab === "Sources" ? <Sources api={api} onError={setMessage} onChange={loadOverview} />
            : tab === "Workbook Import" ? <WorkbookImport api={api} openClub={openClub} onError={setMessage} onChange={loadOverview} go={go} />
            : tab === "Opportunities" ? <Opportunities stats={stats} go={go} />
            : tab === "Reports" ? <Reports api={api} stats={stats} options={overview?.options} onError={setMessage} />
            : <Account onMessage={setMessage} theme={theme} onTheme={chooseTheme} />}
        </div>
      </main>
    </div>
  );
}

/* ---------------------------------------------------------------- shared bits */
function Heading({ eyebrow, title, sub, children }: { eyebrow: string; title: string; sub?: ReactNode; children?: ReactNode }) {
  return <div className="heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>{children && <div className="heading-actions">{children}</div>}</div>;
}
function Metric({ icon, label, value, note, onClick, tone }: { icon: ReactNode; label: string; value: any; note?: string; onClick?: () => void; tone?: "gold" | "green" | "red" }) {
  const C: any = onClick ? "button" : "article";
  return <C className={"metric" + (onClick ? " clickable" : "") + (tone ? " tone-" + tone : "")} onClick={onClick}><div className="metric-icon">{icon}</div><span>{label}</span><strong>{fmtN(value)}</strong>{note && <small>{note}</small>}</C>;
}
function Bar({ label, n, total, onClick }: { label: string; n: number; total: number; onClick?: () => void }) {
  return <button className="bar" onClick={onClick} disabled={!onClick}><div><span>{label}</span><b>{fmtN(n)}</b></div><div className="track"><i style={{ width: (total ? Math.max(1, (n / total) * 100) : 0) + "%" }} /></div></button>;
}
function Pill({ children, tone }: { children: ReactNode; tone?: string }) { return <span className={"pill " + (tone || "")}>{children}</span>; }
function ContactDots({ c }: { c: Club }) {
  return <span className="dots" title="Website · Email · Phone"><i className={c.website_url ? "on" : ""}><Globe2 size={12} /></i><i className={c.contact_email ? "on" : ""}><Mail size={12} /></i><i className={c.phone ? "on" : ""}><Phone size={12} /></i></span>;
}
function Empty({ title, children }: { title: string; children?: ReactNode }) { return <div className="empty"><b>{title}</b>{children && <p className="muted">{children}</p>}</div>; }
function Skeleton({ rows = 6 }: { rows?: number }) { return <div className="skeleton">{Array.from({ length: rows }).map((_, i) => <i key={i} />)}</div>; }
function originPill(c: Club) {
  if (c.origin === "discovered") return <Pill tone={c.record_status === "needs_review" ? "amber" : "green"}>{c.record_status === "needs_review" ? "New · needs review" : "Newly discovered"}</Pill>;
  if (c.origin === "workbook_import") return <Pill tone="gold">From workbook</Pill>;
  return null;
}

function ClubTable({ rows, openClub, showScore = true }: { rows: Club[]; openClub: (id: string) => void; showScore?: boolean }) {
  return (
    <div className="table" role="table">
      <div className="thead" role="row"><span>ORGANISATION</span><span>SPORT</span><span>TYPE</span><span>GOOD SPORTS</span><span>CONTACT</span>{showScore && <span>SCORE</span>}<span /></div>
      {rows.map((c) => (
        <button className="tr" key={c.id} onClick={() => openClub(c.id)} role="row">
          <span className="cell-main"><b>{c.club_name}</b><small><MapPin size={11} /> {place(c)} {originPill(c)}</small></span>
          <span>{c.sport || "—"}</span>
          <span><small className="type">{CLASS_LABELS[c.organisation_class] || "—"}</small></span>
          <span>{c.good_sports_status || <em className="muted-em">Not in Good Sports</em>}</span>
          <span><ContactDots c={c} /></span>
          {showScore && <b>{c.total_score ?? "—"}</b>}
          <ChevronRight size={15} />
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- overview */
function Overview({ data, reload, go, openClub }: { data: any; reload: () => void; go: (t: string, p?: Record<string, string>) => void; openClub: (id: string) => void }) {
  if (!data) return <><Heading eyebrow="YOUR SPORTING COMMUNITY" title="Overview" /><Skeleton rows={8} /></>;
  const s = data.stats;
  const hour = new Date().getHours();
  const total = s.total || 0;
  return (
    <>
      <Heading eyebrow="NATIONAL CLUB INTELLIGENCE" title={hour < 12 ? "Good morning." : hour < 18 ? "Good afternoon." : "Good evening."}
        sub={<>Every known organisation, what discovery has found, and what still needs checking. {s.last_run_at ? `Last source scan ${fmtDate(s.last_run_at)}.` : ""}</>}>
        <button className="outline" onClick={reload}><RefreshCw size={14} /> Refresh</button>
      </Heading>
      <div className="metrics">
        <Metric icon={<Building2 />} label="Total known organisations" value={s.total} note={`${fmtN(s.grassroots)} grassroots clubs`} onClick={() => go("National Club Directory")} />
        <Metric icon={<Compass />} label="Newly discovered" value={s.discovered} note="Not in the original database" tone="gold" onClick={() => go("Club Discovery")} />
        <Metric icon={<CheckCircle2 />} label="Clubs with contact details" value={total - (s.no_contact || 0)} note={`${fmtN(s.verified_contacts)} with source-evidenced contacts`} tone="green" onClick={() => go("National Club Directory", { contact: "partial_or_complete" })} />
        <Metric icon={<CircleAlert />} label="Need contact verification" value={s.needs_verification} note="Never confirmed by a source" tone="red" onClick={() => go("National Club Directory", { verified: "never" })} />
      </div>
      <div className="metrics">
        <Metric icon={<AlertTriangle />} label="Potential duplicates" value={(s.possible_duplicates || 0) + (s.duplicate_pairs || 0)} note={`${fmtN(s.possible_duplicates)} from sources · ${fmtN(s.duplicate_pairs)} in the database`} onClick={() => go("Data Verification")} />
        <Metric icon={<ShieldCheck />} label="Awaiting manual review" value={(s.possible_duplicates || 0) + (s.duplicate_pairs || 0) + (s.contact_conflicts || 0) + (s.needs_review_clubs || 0)} note={`${fmtN(s.contact_conflicts)} contact conflicts · ${fmtN(s.needs_review_clubs)} new clubs`} onClick={() => go("Data Verification")} />
        <Metric icon={<RefreshCw />} label="Contact details added or refreshed" value={s.contact_updates} note="From source evidence" onClick={() => go("Contact Intelligence")} />
        <Metric icon={<Database />} label="Sources working" value={`${s.sources_integrated ?? 0} / ${s.sources_total ?? 0}`} note={`${fmtN(s.source_records)} source records · ${fmtN(s.runs)} scans`} onClick={() => go("Sources")} />
      </div>
      <div className="two">
        <article className="panel">
          <h2>Clubs by state and territory</h2><p className="muted">Known organisations, with newly discovered in brackets</p>
          {(s.by_state || []).map((r: any) => <Bar key={r.state} label={`${r.state}${r.discovered ? ` (+${fmtN(r.discovered)} new)` : ""}`} n={r.n} total={total} onClick={() => go("National Club Directory", { state: r.state })} />)}
          <h2 className="mt">Good Sports status</h2>
          {(s.by_good_sports || []).map((r: any) => <Bar key={r.status} label={r.status} n={r.n} total={total} onClick={() => go("National Club Directory", { good_sports: r.status === "Not in Good Sports" ? "none" : r.status })} />)}
        </article>
        <article className="panel">
          <h2>Top sports</h2><p className="muted">Across every known organisation</p>
          {(s.by_sport || []).slice(0, 12).map((r: any) => <Bar key={r.sport} label={r.sport} n={r.n} total={s.by_sport[0]?.n || 1} onClick={r.sport === "Not recorded" ? undefined : () => go("National Club Directory", { sport: r.sport })} />)}
        </article>
      </div>
      <div className="two">
        <article className="panel">
          <div className="panel-head"><div><h2>Latest discoveries</h2><p className="muted">Organisations found in sources that weren't in the database</p></div><button className="link" onClick={() => go("Club Discovery")}>View all ›</button></div>
          {data.recent?.length ? data.recent.map((c: Club) => (
            <button key={c.id} className="list-row" onClick={() => openClub(c.id)}>
              <span><b>{c.club_name}</b><small>{[c.sport, place(c)].filter(Boolean).join(" · ")}</small></span>
              <small className="muted">{c.source_registry?.source_name}</small><ChevronRight size={14} />
            </button>
          )) : <Empty title="No discoveries yet">Run a source scan from the Sources page.</Empty>}
        </article>
        <article className="panel">
          <h2>Organisation types</h2><p className="muted">Heuristic classification from name and source. Correct it on the club profile when wrong.</p>
          {(s.by_class || []).map((r: any) => <Bar key={r.class} label={CLASS_LABELS[r.class] || r.class} n={r.n} total={total} onClick={() => go("National Club Directory", { class: r.class })} />)}
        </article>
      </div>
      <article className="panel">
        <div className="panel-head"><div><h2>Discovery activity</h2><p className="muted">Most recent source scans</p></div><button className="link" onClick={() => go("Sources")}>All sources ›</button></div>
        <RunsTable runs={data.runs || []} />
      </article>
    </>
  );
}

function RunsTable({ runs }: { runs: any[] }) {
  if (!runs.length) return <Empty title="No scans recorded yet" />;
  return (
    <div className="table runs">
      <div className="thead"><span>SOURCE</span><span>DATE</span><span>FOUND</span><span>NEW</span><span>MATCHED</span><span>CONTACTS UPDATED</span><span>POSSIBLE DUPES</span><span>STATUS</span></div>
      {runs.map((r) => (
        <div className="tr static" key={r.id}>
          <span className="cell-main"><b>{r.source_registry?.source_name}</b><small>{r.trigger === "scheduled" ? "Scheduled" : "Manual"}{r.run_metadata?.loaded_by ? ` · ${r.run_metadata.loaded_by}` : ""}</small></span>
          <span>{fmtDate(r.started_at)}</span><span>{fmtN(r.records_seen)}</span><b className="good">{fmtN(r.records_new)}</b><span>{fmtN(r.records_matched)}</span>
          <span>{fmtN(r.records_contacts_updated)}</span><span>{fmtN(r.records_possible_duplicates)}</span>
          <span>{r.status === "succeeded" ? <Pill tone="green">Succeeded</Pill> : r.status === "running" ? <Pill>Running</Pill> : <Pill tone="red" >{r.status}</Pill>}{r.error_message && <small className="err">{r.error_message}</small>}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- directory */
const EMPTY_FILTERS = { q: "", state: "", sport: "", lga: "", suburb: "", good_sports: "", class: "", contact: "", verified: "", origin: "", record_status: "", sort: "name" };
function useDebounced<T>(v: T, ms = 300) { const [d, setD] = useState(v); useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; }

function Directory({ api, options, preset, openClub, onError }: { api: Api; options: any; preset: Record<string, string> | null; openClub: (id: string) => void; onError: (m: string) => void }) {
  const [f, setF] = useState<Record<string, string>>(() => {
    let saved: Record<string, string> = {};
    try { saved = JSON.parse(sessionStorage.getItem("dir-filters") || "{}"); } catch { /* storage unavailable */ }
    const p = preset ? { ...preset } : null;
    if (p?.contact === "partial_or_complete") { p.contact = "any"; }
    return { ...EMPTY_FILTERS, ...(p ? p : saved) };
  });
  const [page, setPage] = useState(0);
  const [res, setRes] = useState<{ total: number; rows: Club[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const df = useDebounced(f);
  const PAGE = 50;
  useEffect(() => { try { sessionStorage.setItem("dir-filters", JSON.stringify(f)); } catch { /* ignore */ } }, [f]);
  useEffect(() => { setPage(0); }, [df]);
  useEffect(() => {
    let live = true; setBusy(true);
    const qs = new URLSearchParams(Object.entries(df).filter(([, v]) => v)); qs.set("limit", String(PAGE)); qs.set("offset", String(page * PAGE));
    api(`/api/clubs?${qs}`).then((j) => { if (live) setRes(j); }).catch((e) => onError(e.message)).finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [api, df, page, onError]);
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === "state" ? { lga: "" } : {}) }));
  const lgas = useMemo(() => (options?.lgas || []).filter((l: any) => !f.state || l.state === f.state), [options, f.state]);
  const active = Object.entries(f).filter(([k, v]) => v && k !== "sort").length;
  const pages = res ? Math.max(1, Math.ceil(res.total / PAGE)) : 1;
  return (
    <>
      <Heading eyebrow="ALL KNOWN ORGANISATIONS" title="National Club Directory" sub={res ? `${fmtN(res.total)} organisations match${active ? ` ${active} filter${active > 1 ? "s" : ""}` : ""}` : "Loading…"}>
        {active > 0 && <button className="outline" onClick={() => setF(EMPTY_FILTERS)}><X size={14} /> Clear filters</button>}
      </Heading>
      <div className="filters panel">
        <div className="search wide"><Search size={16} /><input aria-label="Search clubs" value={f.q} onChange={set("q")} placeholder="Search name, suburb, postcode or LGA" /></div>
        <Select label="State" value={f.state} onChange={set("state")} options={(options?.states || []).map((s: string) => [s, s])} />
        <Select label="Sport" value={f.sport} onChange={set("sport")} options={(options?.sports || []).map((s: string) => [s, s])} />
        <Select label="LGA" value={f.lga} onChange={set("lga")} options={lgas.map((l: any) => [l.lga, l.lga])} />
        <label className="field"><span>Suburb / postcode</span><input value={f.suburb} onChange={set("suburb")} placeholder="e.g. Belconnen or 2617" /></label>
        <Select label="Good Sports" value={f.good_sports} onChange={set("good_sports")} options={[["none", "Not in Good Sports"], ...(options?.good_sports || []).map((s: string) => [s, s])]} />
        <Select label="Organisation type" value={f.class} onChange={set("class")} options={[["grassroots", "All grassroots clubs"], ["non_grassroots", "Not grassroots"], ...Object.entries(CLASS_LABELS).filter(([k]) => k !== "unclassified")]} />
        <Select label="Contact details" value={f.contact} onChange={set("contact")} options={[["none", "No contact details"], ["partial", "Some contact details"], ["complete", "Website, email & phone"], ["has_email", "Has email"], ["has_phone", "Has phone"], ["has_website", "Has website"]]} />
        <Select label="Last verified" value={f.verified} onChange={set("verified")} options={[["never", "Never verified"], ["30d", "In the last 30 days"], ["90d", "In the last 90 days"], ["stale", "Over a year ago"]]} />
        <Select label="Origin" value={f.origin} onChange={set("origin")} options={[["legacy_import", "Original database"], ["discovered", "Newly discovered"], ["workbook_import", "Workbook import"]]} />
        <Select label="Sort by" value={f.sort} onChange={set("sort")} options={[["name", "Name"], ["score", "Priority score"], ["recent", "Recently discovered"], ["verified", "Recently verified"]]} blank={false} />
      </div>
      <article className="panel flush">
        {!res ? <Skeleton /> : res.rows.length ? <ClubTable rows={res.rows} openClub={openClub} /> : <Empty title="No organisations match these filters">Clear a filter or broaden the search.</Empty>}
        {res && res.total > PAGE && (
          <div className="pager">
            <button className="outline" disabled={page === 0 || busy} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Previous</button>
            <span>Page {page + 1} of {fmtN(pages)}</span>
            <button className="outline" disabled={page + 1 >= pages || busy} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} /></button>
          </div>
        )}
      </article>
    </>
  );
}
function Select({ label, value, onChange, options, blank = true }: { label: string; value: string; onChange: (e: any) => void; options: Array<[string, string]>; blank?: boolean }) {
  return <label className="field"><span>{label}</span><select value={value} onChange={onChange}>{blank && <option value="">All</option>}{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}

/* ---------------------------------------------------------------- club profile */
function ClubProfile({ api, id, back, onError }: { api: Api; id: string; back: () => void; onError: (m: string) => void }) {
  const [d, setD] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const load = useCallback(() => { api(`/api/clubs/${id}`).then(setD).catch((e) => onError(e.message)); }, [api, id, onError]);
  useEffect(() => { setD(null); setEditing(false); load(); }, [load]);
  if (!d) return <><button className="back" onClick={back}><ArrowLeft size={15} /> Back</button><Skeleton rows={10} /></>;
  const c = d.club;
  const general = [
    ["Website", c.website_url, c.website_url && <a href={href(c.website_url)} target="_blank" rel="noreferrer">{c.website_url} <ExternalLink size={12} /></a>],
    ["Public email", c.contact_email, c.contact_email && <a href={`mailto:${c.contact_email}`}>{c.contact_email}</a>],
    ["Public telephone", c.phone, c.phone && <a href={`tel:${c.phone}`}>{c.phone}</a>],
    ["Facebook", c.facebook_url, c.facebook_url && <a href={href(c.facebook_url)} target="_blank" rel="noreferrer">Facebook page <ExternalLink size={12} /></a>],
    ["Instagram", c.instagram_url, c.instagram_url && <a href={href(c.instagram_url)} target="_blank" rel="noreferrer">Instagram <ExternalLink size={12} /></a>],
  ];
  const latest = (field: string) => (d.history || []).find((h: any) => h.field_name === field && ["applied", "accepted"].includes(h.review_status));
  return (
    <>
      <button className="back" onClick={back}><ArrowLeft size={15} /> Back</button>
      <div className="heading">
        <div>
          <p className="eyebrow">CLUB PROFILE {c.origin === "discovered" ? "· NEWLY DISCOVERED" : c.origin === "workbook_import" ? "· WORKBOOK IMPORT" : "· ORIGINAL DATABASE"}</p>
          <h1>{c.club_name}</h1>
          <p className="muted">{[c.sport, place(c), c.lga && `${c.lga} LGA`].filter(Boolean).join(" · ")}</p>
          {c.alternative_names?.length > 0 && <p className="muted small">Also listed as: {c.alternative_names.join("; ")}</p>}
        </div>
        <div className="heading-actions col">
          <Pill tone={c.good_sports_status ? "gold" : ""}>{c.good_sports_status || "Not in Good Sports"}</Pill>
          <Pill>{CLASS_LABELS[c.organisation_class] || "Unclassified"}</Pill>
          {c.record_status === "needs_review" && <Pill tone="amber">Needs review</Pill>}
          {!editing && <button className="outline sm" onClick={() => setEditing(true)}>Edit details</button>}
        </div>
      </div>
      {editing && <EditClub api={api} club={c} onError={onError} onDone={(saved) => { setEditing(false); if (saved) load(); }} />}
      <div className="detail-grid">
        <article className="panel">
          <h3>Organisation</h3>
          {[["Sport", c.sport], ["Location", place(c)], ["Street address", c.street_address], ["Map", c.latitude ? <a href={`https://www.openstreetmap.org/?mlat=${c.latitude}&mlon=${c.longitude}#map=16/${c.latitude}/${c.longitude}`} target="_blank" rel="noreferrer">View location <ExternalLink size={12} /></a> : null], ["LGA", c.lga],
            ["Organisation type", CLASS_LABELS[c.organisation_class]], ["Grassroots club", c.is_grassroots === null ? null : c.is_grassroots ? "Yes" : "No"],
            ["Legacy type", c.organisation_type], ["Activity status", c.activity_status], ["Junior participation", c.junior_participation === null ? "Not recorded" : c.junior_participation ? "Yes" : "No"],
            ["Licensed venue", c.licensed_venue_status], ["Association", c.association_name], ["ABN", c.abn], ["Program registration", c.program_registration],
            ["First seen", fmtDate(c.first_seen_at)], ["Last verified", c.last_verified_at ? fmtDate(c.last_verified_at) : "Never verified"], ["Verification status", c.verification_status?.replace(/_/g, " ")],
          ].filter(([, v]) => v).map(([k, v]) => <div className="detail" key={k as string}><span>{k as string}</span><b>{v as ReactNode}</b></div>)}
        </article>
        <article className="panel">
          <h3>General contact details</h3>
          {general.map(([k, v, el]) => {
            const ev = latest(({ Website: "website_url", "Public email": "contact_email", "Public telephone": "phone" } as any)[k as string]);
            return <div className="detail" key={k as string}><span>{k}</span><b>{v ? el : <em className="muted-em">Not recorded</em>}{v && ev && <small className="evidence-note">via {ev.source_registry?.source_name}, {fmtDate(ev.created_at)}</small>}</b></div>;
          })}
          <h3 className="mt">Public organisational contacts</h3>
          <p className="muted small">People published in an official club role. No private or member data is stored.</p>
          {d.contacts?.length ? d.contacts.map((p: any) => (
            <div className="person" key={p.id}><b>{p.contact_name || "Name not published"}</b><small>{p.role_title}</small>
              <small>{[p.email, p.phone].filter(Boolean).join(" · ")}</small><small className="muted">{p.verification_status} · {fmtDate(p.last_verified_at)}{p.contact_source_url && <> · <a href={p.contact_source_url} target="_blank" rel="noreferrer">source</a></>}</small></div>
          )) : <p className="muted">No named role contacts recorded.</p>}
        </article>
        <article className="panel">
          <h3>Source evidence</h3>
          {d.links?.length ? d.links.map((l: any) => (
            <a className="evidence" href={l.source_url} target="_blank" rel="noreferrer" key={l.id}>
              <span><b>{l.source_registry?.source_name || "Source"}</b><small>Seen {fmtDate(l.first_seen_at)}{l.last_seen_at !== l.first_seen_at ? ` – ${fmtDate(l.last_seen_at)}` : ""} · {l.source_registry?.trust_level?.replace(/_/g, " ")}</small></span><ExternalLink size={13} />
            </a>
          )) : <p className="muted">Not yet found in any scanned source. This is a verification gap.</p>}
          <h3 className="mt">Priority score</h3>
          <div className="score">{d.score?.total_score ?? "—"}<small>/100</small></div><p className="muted">{d.score?.priority_band || "Not scored"}</p>
          {d.portfolio?.length > 0 && <><h3 className="mt">Portfolio</h3>{d.portfolio.map((p: any) => <p key={p.portfolio_key}><b>{p.cohort}</b><br /><small className="muted">{p.owner_label} · {p.assignment_status}</small></p>)}</>}
        </article>
      </div>
      <article className="panel">
        <h3>Contact history</h3>
        <p className="muted small">Every contact change, with the source and date that supports it. Earlier values are kept.</p>
        {d.history?.length ? (
          <div className="table history">
            <div className="thead"><span>DATE</span><span>FIELD</span><span>CHANGE</span><span>SOURCE</span><span>STATUS</span></div>
            {d.history.map((h: any) => (
              <div className="tr static" key={h.id}>
                <span>{fmtDate(h.created_at)}</span><span>{FIELD_LABELS[h.field_name]}</span>
                <span className="cell-main"><b>{h.new_value}</b>{h.old_value && h.old_value !== h.new_value && <small>was {h.old_value}</small>}{h.contact_kind && <small>{h.contact_kind.replace(/_/g, " ")}</small>}</span>
                <span>{h.evidence_url ? <a href={h.evidence_url} target="_blank" rel="noreferrer">{h.source_registry?.source_name} <ExternalLink size={11} /></a> : h.source_registry?.source_name}</span>
                <span><Pill tone={h.action === "conflict" ? "amber" : h.action === "confirmed" ? "" : "green"}>{h.action}{h.review_status === "pending_review" ? " · review" : ""}</Pill></span>
              </div>
            ))}
          </div>
        ) : <p className="muted">No contact changes recorded yet.</p>}
      </article>
      <div className="two">
        <article className="panel"><h3>Opportunities</h3>
          {d.opportunities?.length ? d.opportunities.map((o: any) => <p key={o.id}><b>{o.title}</b><br /><small>{o.opportunity_type} · {o.status}</small></p>) : <p className="muted">No opportunities recorded yet.</p>}
          {!c.good_sports_status && c.is_grassroots && <p className="callout"><Target size={14} /> Grassroots club not in Good Sports: a recruitment prospect.</p>}
        </article>
        <article className="panel"><h3>Engagement notes</h3>
          {d.activities?.length ? d.activities.map((a: any) => <p key={a.id}><b>{a.activity_type}</b> · {fmtDate(a.activity_at)}<br /><small>{a.outcome || a.notes || "Activity logged"}</small></p>) : <p className="muted">No engagement activity recorded yet.</p>}
        </article>
      </div>
    </>
  );
}

const EDIT_FIELDS: Array<[string, string, string?]> = [
  ["website_url", "Website"], ["contact_email", "Public email"], ["phone", "Public telephone"],
  ["facebook_url", "Facebook page"], ["instagram_url", "Instagram"],
  ["sport", "Sport"], ["suburb", "Suburb"], ["postcode", "Postcode"], ["street_address", "Street address"],
];
function EditClub({ api, club, onError, onDone }: { api: Api; club: Club; onError: (m: string) => void; onDone: (saved: boolean) => void }) {
  const initial = useMemo(() => Object.fromEntries([...EDIT_FIELDS.map(([k]) => [k, club[k] ?? ""]),
    ["organisation_class", club.organisation_class ?? ""], ["junior_participation", club.junior_participation === null ? "" : club.junior_participation ? "yes" : "no"]]), [club]);
  const [f, setF] = useState<Record<string, string>>(initial);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    const changes = Object.fromEntries(Object.entries(f).filter(([k, v]) => (v ?? "") !== (initial[k] ?? "")));
    if (!Object.keys(changes).length) { onDone(false); return; }
    setBusy(true);
    try { await api(`/api/clubs/${club.id}`, { method: "POST", body: JSON.stringify({ changes }) }); onDone(true); }
    catch (err: any) { onError(err.message); } finally { setBusy(false); }
  }
  return (
    <form className="panel edit-form" onSubmit={save}>
      <h3>Edit details</h3>
      <p className="muted small">Changes are saved with your email as the source and appear in the contact history. Only public organisational contacts, please.</p>
      <div className="edit-grid">
        {EDIT_FIELDS.map(([k, label]) => (
          <label className="field" key={k}><span>{label}</span><input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
        ))}
        <label className="field"><span>Organisation type</span>
          <select value={f.organisation_class} onChange={(e) => setF({ ...f, organisation_class: e.target.value })}>
            <option value="">Not set</option>{Object.entries(CLASS_LABELS).filter(([k]) => k !== "unclassified").map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select></label>
        <label className="field"><span>Junior participation</span>
          <select value={f.junior_participation} onChange={(e) => setF({ ...f, junior_participation: e.target.value })}>
            <option value="">Not recorded</option><option value="yes">Yes</option><option value="no">No</option>
          </select></label>
      </div>
      <div className="actions">
        <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save changes"}</button>
        <button type="button" className="outline" disabled={busy} onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------- discovery */
function Discovery({ api, openClub, onError, onChange }: { api: Api; openClub: (id: string) => void; onError: (m: string) => void; onChange: () => void }) {
  const [view, setView] = useState("new");
  const [state, setState] = useState(""), [grass, setGrass] = useState("");
  const [page, setPage] = useState(0);
  const [d, setD] = useState<any>(null);
  const load = useCallback(() => {
    const qs = new URLSearchParams({ limit: "50", offset: String(page * 50) }); if (state) qs.set("state", state); if (grass) qs.set("grassroots", grass);
    api(`/api/discovery?${qs}`).then(setD).catch((e) => onError(e.message));
  }, [api, state, grass, page, onError]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(0); }, [state, grass]);
  const tabs: Array<[string, string, number | undefined]> = [
    ["new", "New organisations", d?.newClubs.total], ["possible", "Possible duplicates", d?.possible.total],
    ["updates", "Contact refreshes on known clubs", d?.updates.total], ["matched", "Matched to known clubs", d?.matched.total],
  ];
  return (
    <>
      <Heading eyebrow="FINDING CLUBS WE DON'T KNOW" title="Club Discovery" sub="Organisations found in approved sources, checked against the existing database: new, duplicate or uncertain." />
      <div className="tabs" role="tablist">{tabs.map(([k, l, n]) => <button key={k} role="tab" aria-selected={view === k} className={view === k ? "active" : ""} onClick={() => setView(k)}>{l}{n !== undefined && <em>{fmtN(n)}</em>}</button>)}</div>
      {!d ? <Skeleton /> : view === "new" ? (
        <article className="panel flush">
          <div className="filters inline">
            <Select label="State" value={state} onChange={(e) => setState(e.target.value)} options={[["NSW", "NSW"], ["ACT", "ACT"]]} />
            <Select label="Type" value={grass} onChange={(e) => setGrass(e.target.value)} options={[["1", "Grassroots clubs only"], ["0", "Associations, venues & others"]]} />
          </div>
          {d.newClubs.rows.length ? (
            <div className="table">
              <div className="thead"><span>ORGANISATION</span><span>SPORT</span><span>TYPE</span><span>FOUND IN</span><span>CONTACT</span><span /></div>
              {d.newClubs.rows.map((c: Club) => (
                <button className="tr" key={c.id} onClick={() => openClub(c.id)}>
                  <span className="cell-main"><b>{c.club_name}</b><small><MapPin size={11} /> {place(c)} {c.record_status === "needs_review" && <Pill tone="amber">Needs review</Pill>}</small></span>
                  <span>{c.sport || "—"}</span><span><small className="type">{CLASS_LABELS[c.organisation_class]}</small>{c.licensed_venue_status && <small className="muted block">Licensed venue</small>}</span>
                  <span><small>{c.source_registry?.source_name}</small><small className="muted block">{fmtDate(c.discovered_at)}</small></span>
                  <span><ContactDots c={c} /></span><ChevronRight size={15} />
                </button>
              ))}
            </div>
          ) : <Empty title="No new organisations for this filter" />}
          {d.newClubs.total > 50 && <div className="pager"><button className="outline" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /> Previous</button><span>Page {page + 1} of {Math.ceil(d.newClubs.total / 50)}</span><button className="outline" disabled={(page + 1) * 50 >= d.newClubs.total} onClick={() => setPage(page + 1)}>Next <ChevronRight size={14} /></button></div>}
        </article>
      ) : view === "possible" ? <PossibleQueue rows={d.possible.rows} api={api} onDone={() => { load(); onChange(); }} onError={onError} openClub={openClub} />
        : view === "updates" ? (
          <article className="panel flush">
            {d.updates.rows.length ? (
              <div className="table history">
                <div className="thead"><span>CLUB</span><span>FIELD</span><span>NEW VALUE</span><span>SOURCE</span><span>ACTION</span></div>
                {d.updates.rows.map((u: any) => (
                  <button className="tr" key={u.id} onClick={() => openClub(u.clubs.id)}>
                    <span className="cell-main"><b>{u.clubs.club_name}</b><small>{[u.clubs.sport, u.clubs.suburb, u.clubs.state].filter(Boolean).join(" · ")}</small></span>
                    <span>{FIELD_LABELS[u.field_name]}</span><span className="cell-main"><b>{u.new_value}</b>{u.old_value && <small>was {u.old_value}</small>}</span>
                    <span><small>{u.source_registry?.source_name}</small></span><span><Pill tone="green">{u.action}</Pill></span>
                  </button>
                ))}
              </div>
            ) : <Empty title="No contact refreshes yet">When a source lists a club you already know, its public contact details are compared and refreshed here.</Empty>}
          </article>
        ) : (
          <article className="panel flush">
            {d.matched.rows.length ? (
              <div className="table history">
                <div className="thead"><span>AS LISTED IN SOURCE</span><span>MATCHED CLUB</span><span>CONFIDENCE</span><span>SOURCE</span><span /></div>
                {d.matched.rows.map((m: any) => (
                  <button className="tr" key={m.id} onClick={() => m.matched && openClub(m.matched.id)}>
                    <span>{m.extracted_name}</span><span className="cell-main"><b>{m.matched?.club_name}</b><small>{[m.matched?.sport, m.matched?.state].filter(Boolean).join(" · ")}</small></span>
                    <span><Pill tone={m.match_class === "exact" ? "green" : ""}>{m.match_class === "exact" ? "Exact" : "High"} · {Math.round(m.match_score)}</Pill></span>
                    <span><small>{m.source_registry?.source_name}</small></span><ChevronRight size={15} />
                  </button>
                ))}
              </div>
            ) : <Empty title="No matches yet" />}
          </article>
        )}
    </>
  );
}

function PossibleQueue({ rows, api, onDone, onError, openClub }: { rows: any[]; api: Api; onDone: () => void; onError: (m: string) => void; openClub: (id: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(r: any, decision: string, clubId?: string) {
    setBusy(r.id);
    try { await api("/api/discovery", { method: "POST", body: JSON.stringify({ action: "resolve_match", source_record_id: r.id, decision, club_id: clubId }) }); onDone(); }
    catch (e: any) { onError(e.message); } finally { setBusy(null); }
  }
  if (!rows.length) return <Empty title="No possible duplicates waiting">Uncertain matches between source records and known clubs will appear here for a decision.</Empty>;
  return (
    <div className="review-list">
      {rows.map((r) => {
        const cand = (r.match_candidates || []).find((m: any) => m.decision === "human_review") || r.match_candidates?.[0];
        const c = cand?.clubs;
        return (
          <article className="panel review" key={r.id}>
            <div className="pair">
              <div><p className="eyebrow">FOUND IN {r.source_registry?.source_name?.toUpperCase()}</p><b>{r.extracted_name}</b>
                <small>{[r.extracted_sport, r.extracted_suburb, r.extracted_postcode, r.extracted_state].filter(Boolean).join(" · ")}</small>
                <small>{[r.extracted_website, r.extracted_email, r.extracted_phone].filter(Boolean).join(" · ")}</small>
                <a href={r.source_url} target="_blank" rel="noreferrer" className="small">Source record <ExternalLink size={11} /></a></div>
              <div className="score-chip">{Math.round(r.match_score)}<small>match</small></div>
              <div>{c ? <><p className="eyebrow">EXISTING CLUB</p><button className="link strong" onClick={() => openClub(c.id)}>{c.club_name}</button>
                <small>{[c.sport, c.suburb, c.postcode, c.state].filter(Boolean).join(" · ")}</small>
                <small>{[c.website_url, c.contact_email, c.phone].filter(Boolean).join(" · ") || "No contact details on file"}</small>
                <small className="muted">{c.good_sports_status || "Not in Good Sports"}</small></> : <p className="muted">Candidate unavailable</p>}</div>
            </div>
            <div className="actions">
              {c && <button className="primary" disabled={busy === r.id} onClick={() => decide(r, "accept", c.id)}>Same club – link & refresh contacts</button>}
              <button className="outline" disabled={busy === r.id} onClick={() => decide(r, "new")}>Different club – add as new</button>
              <button className="link" disabled={busy === r.id} onClick={() => decide(r, "reject")}>Not a club – dismiss</button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- portfolio */
function Portfolio({ api, openClub, onError }: { api: Api; openClub: (id: string) => void; onError: (m: string) => void }) {
  const [d, setD] = useState<any>(null); const [q, setQ] = useState("");
  useEffect(() => { api("/api/portfolio").then(setD).catch((e) => onError(e.message)); }, [api, onError]);
  const rows = (d?.rows || []).filter((c: Club) => !q || (c.club_name + " " + (c.sport || "") + " " + (c.suburb || "")).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <Heading eyebrow="ACT PILOT PORTFOLIO" title="My Portfolio" sub={d ? `${rows.length} of ${d.rows.length} assigned clubs` : "Loading…"} />
      <div className="filters panel"><div className="search wide"><Search size={16} /><input aria-label="Search portfolio" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your clubs" /></div></div>
      <article className="panel flush">{!d ? <Skeleton /> : rows.length ? <ClubTable rows={rows} openClub={openClub} /> : <Empty title="No clubs match" />}</article>
    </>
  );
}

/* ---------------------------------------------------------------- contact intelligence */
function ContactIntel({ api, stats, openClub, onError, onChange, go }: { api: Api; stats: any; openClub: (id: string) => void; onError: (m: string) => void; onChange: () => void; go: (t: string, p?: Record<string, string>) => void }) {
  const [d, setD] = useState<any>(null);
  const load = useCallback(() => { api("/api/discovery?limit=1").then(setD).catch((e) => onError(e.message)); }, [api, onError]);
  useEffect(() => { load(); }, [load]);
  const total = stats.total || 0;
  return (
    <>
      <Heading eyebrow="PUBLIC ORGANISATIONAL CONTACTS" title="Contact Intelligence" sub="General club contact channels and officially published role contacts, each tied to a source and date." />
      <div className="metrics">
        <Metric icon={<Globe2 />} label="Websites" value={stats.with_website} note={`${total ? Math.round((stats.with_website / total) * 100) : 0}% of organisations`} onClick={() => go("National Club Directory", { contact: "has_website" })} />
        <Metric icon={<Mail />} label="Public emails" value={stats.with_email} note={`${total ? Math.round((stats.with_email / total) * 100) : 0}% of organisations`} onClick={() => go("National Club Directory", { contact: "has_email" })} />
        <Metric icon={<Phone />} label="Public phone numbers" value={stats.with_phone} note={`${total ? Math.round((stats.with_phone / total) * 100) : 0}% of organisations`} onClick={() => go("National Club Directory", { contact: "has_phone" })} />
        <Metric icon={<Users />} label="Named role contacts" value={stats.named_contacts} note="President, secretary, coordinators" />
      </div>
      <ConflictQueue rows={d?.conflicts.rows} api={api} openClub={openClub} onError={onError} onDone={() => { load(); onChange(); }} />
      <article className="panel">
        <div className="panel-head"><div><h2>Clubs with no contact details</h2><p className="muted">{fmtN(stats.no_contact)} organisations have no website, email or phone on file.</p></div>
          <button className="outline" onClick={() => go("National Club Directory", { contact: "none" })}>Open list</button></div>
        <p className="muted small">Collection rules: only public organisational channels and people published in an official club role. No player, member or parent information.
          Emails are labelled as role-based, club-domain, club-named mailbox or personal-domain so outreach can treat them appropriately.</p>
      </article>
    </>
  );
}
function ConflictQueue({ rows, api, openClub, onError, onDone }: { rows?: any[]; api: Api; openClub: (id: string) => void; onError: (m: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(id: string, accept: boolean) {
    setBusy(id);
    try { await api("/api/discovery", { method: "POST", body: JSON.stringify({ action: "resolve_contact", log_id: id, accept }) }); onDone(); }
    catch (e: any) { onError(e.message); } finally { setBusy(null); }
  }
  return (
    <article className="panel">
      <h2>Contact conflicts awaiting review</h2>
      <p className="muted">A source shows a different value from one that is already evidenced. Nothing changes until you decide.</p>
      {!rows ? <Skeleton rows={3} /> : rows.length ? (
        <div className="table history">
          <div className="thead"><span>CLUB</span><span>FIELD</span><span>CURRENT</span><span>PROPOSED</span><span>ACTION</span></div>
          {rows.map((r) => (
            <div className="tr static" key={r.id}>
              <span className="cell-main"><button className="link strong" onClick={() => openClub(r.clubs.id)}>{r.clubs.club_name}</button><small>{r.clubs.state}</small></span>
              <span>{FIELD_LABELS[r.field_name]}</span><span>{r.old_value}</span>
              <span className="cell-main"><b>{r.new_value}</b><small>{r.source_registry?.source_name} · {fmtDate(r.created_at)}</small></span>
              <span className="actions tight"><button className="primary sm" disabled={busy === r.id} onClick={() => decide(r.id, true)}>Use new</button><button className="outline sm" disabled={busy === r.id} onClick={() => decide(r.id, false)}>Keep current</button></span>
            </div>
          ))}
        </div>
      ) : <Empty title="No conflicts to review" />}
    </article>
  );
}

/* ---------------------------------------------------------------- verification */
function Verification({ api, stats, openClub, onError, onChange, go }: { api: Api; stats: any; openClub: (id: string) => void; onError: (m: string) => void; onChange: () => void; go: (t: string, p?: Record<string, string>) => void }) {
  const [d, setD] = useState<any>(null), [nr, setNr] = useState<any>(null), [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    api("/api/discovery?limit=1").then(setD).catch((e) => onError(e.message));
    api("/api/clubs?record_status=needs_review&limit=100&sort=recent").then(setNr).catch((e) => onError(e.message));
  }, [api, onError]);
  useEffect(() => { load(); }, [load]);
  async function decide(id: string, approve: boolean) {
    setBusy(id);
    try { await api("/api/discovery", { method: "POST", body: JSON.stringify({ action: approve ? "approve_club" : "reject_club", club_id: id }) }); load(); onChange(); }
    catch (e: any) { onError(e.message); } finally { setBusy(null); }
  }
  return (
    <>
      <Heading eyebrow="REVIEW QUEUE" title="Data Verification" sub="Decisions the system won't make on its own: uncertain matches, conflicting contacts and new organisations from lower-trust sources." />
      <div className="metrics">
        <Metric icon={<AlertTriangle />} label="Possible duplicates" value={(stats.possible_duplicates || 0) + (stats.duplicate_pairs || 0)} note={`${fmtN(stats.possible_duplicates)} from sources · ${fmtN(stats.duplicate_pairs)} within the database`} />
        <Metric icon={<Mail />} label="Contact conflicts" value={stats.contact_conflicts} />
        <Metric icon={<Compass />} label="New clubs needing review" value={stats.needs_review_clubs} />
        <Metric icon={<CircleAlert />} label="Never verified by a source" value={stats.needs_verification} onClick={() => go("National Club Directory", { verified: "never" })} />
      </div>
      <h2 className="section-title">Possible duplicates from sources</h2>
      {!d ? <Skeleton rows={3} /> : <PossibleQueue rows={d.possible.rows} api={api} onDone={() => { load(); onChange(); }} onError={onError} openClub={openClub} />}
      <DuplicatePairs rows={d?.dupes?.rows} api={api} openClub={openClub} onError={onError} onDone={() => { load(); onChange(); }} />
      <ConflictQueue rows={d?.conflicts.rows} api={api} openClub={openClub} onError={onError} onDone={() => { load(); onChange(); }} />
      <article className="panel">
        <h2>New organisations from lower-trust sources</h2>
        <p className="muted">Found in community data (e.g. OpenStreetMap). Approve to add to the active directory.</p>
        {!nr ? <Skeleton rows={3} /> : nr.rows.length ? (
          <div className="table history">
            <div className="thead"><span>ORGANISATION</span><span>SPORT</span><span>CONTACT</span><span>DECISION</span></div>
            {nr.rows.map((c: Club) => (
              <div className="tr static" key={c.id}>
                <span className="cell-main"><button className="link strong" onClick={() => openClub(c.id)}>{c.club_name}</button><small>{place(c)}</small></span>
                <span>{c.sport || "—"}</span><span><ContactDots c={c} /></span>
                <span className="actions tight"><button className="primary sm" disabled={busy === c.id} onClick={() => decide(c.id, true)}>Approve</button><button className="outline sm" disabled={busy === c.id} onClick={() => decide(c.id, false)}>Reject</button></span>
              </div>
            ))}
          </div>
        ) : <Empty title="Nothing waiting" />}
      </article>
    </>
  );
}

function DuplicatePairs({ rows, api, openClub, onError, onDone }: { rows?: any[]; api: Api; openClub: (id: string) => void; onError: (m: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function decide(id: string, decision: string, keep?: string) {
    setBusy(id);
    try { await api("/api/discovery", { method: "POST", body: JSON.stringify({ action: "resolve_duplicate", pair_id: id, decision, keep_id: keep }) }); onDone(); }
    catch (e: any) { onError(e.message); } finally { setBusy(null); }
  }
  const side = (c: Club) => (
    <div><button className="link strong" onClick={() => openClub(c.id)}>{c.club_name}</button>
      <small>{[c.sport, c.suburb, c.postcode, c.state].filter(Boolean).join(" · ")}</small>
      <small>{[c.website_url, c.contact_email, c.phone].filter(Boolean).join(" · ") || "No contact details on file"}</small>
      <small className="muted">{c.origin === "discovered" ? "Newly discovered" : "Original database"} · {c.good_sports_status || "Not in Good Sports"}{c.abn ? ` · ABN ${c.abn}` : ""}</small></div>
  );
  return (
    <article className="panel">
      <h2>Duplicate records in the database</h2>
      <p className="muted">Pairs of existing records that look like the same organisation. Merging keeps one record, fills its blanks from the other and marks the other as merged. Nothing is deleted.</p>
      {!rows ? <Skeleton rows={3} /> : rows.length ? (
        <div className="review-list">
          {rows.map((r) => (
            <div className="panel review" key={r.id}>
              <div className="pair">{side(r.a)}<div className="score-chip">{Math.round(r.similarity * 100)}<small>similar</small></div>{side(r.b)}</div>
              <div className="actions">
                <button className="primary" disabled={busy === r.id} onClick={() => decide(r.id, "merge", r.a.origin === "legacy_import" || r.b.origin !== "legacy_import" ? r.a.id : r.b.id)}>Same organisation – merge</button>
                <button className="outline" disabled={busy === r.id} onClick={() => decide(r.id, "distinct")}>Different organisations</button>
              </div>
            </div>
          ))}
        </div>
      ) : <Empty title="No duplicate records waiting" />}
    </article>
  );
}

/* ---------------------------------------------------------------- sources */
function Sources({ api, onError, onChange }: { api: Api; onError: (m: string) => void; onChange: () => void }) {
  const [d, setD] = useState<any>(null), [running, setRunning] = useState<string | null>(null), [result, setResult] = useState<any>(null);
  const load = useCallback(() => { api("/api/sources").then(setD).catch((e) => onError(e.message)); }, [api, onError]);
  useEffect(() => { load(); }, [load]);
  async function scan(s: any) {
    setRunning(s.id); setResult(null);
    try { const r = await api("/api/scan", { method: "POST", body: JSON.stringify({ source_id: s.id }) }); setResult({ name: s.source_name, ...r }); load(); onChange(); }
    catch (e: any) { onError(e.message); } finally { setRunning(null); }
  }
  const order = ["integrated", "untested", "accessible_not_integrated", "requires_permission", "blocked", "not_club_level", "retired"];
  const groups = order.map((k) => [k, (d?.sources || []).filter((s: any) => s.access_status === k)] as const).filter(([, v]) => v.length);
  return (
    <>
      <Heading eyebrow="DISCOVERY & PROVENANCE" title="Sources" sub="Which sources genuinely work, how they're accessed, and what each scan found. A source counts as integrated only after a successful scan." />
      {result && <div className={"notice " + (result.status === "succeeded" ? "ok" : "")}>{result.name}: {result.status === "succeeded" ? `${fmtN(result.seen)} records · ${fmtN(result.result?.new)} new · ${fmtN((result.result?.exact || 0) + (result.result?.high || 0))} matched · ${fmtN(result.result?.possible)} possible duplicates · ${fmtN(result.result?.contact_updates)} contact updates` : result.error}</div>}
      {!d ? <Skeleton /> : groups.map(([k, list]) => (
        <article className="panel" key={k}>
          <h2>{ACCESS_LABELS[k]} <span className="muted">({list.length})</span></h2>
          {list.map((s: any) => (
            <div className="source-row" key={s.id}>
              <div className="cell-main">
                <b>{s.source_name}</b>
                <small>{[s.source_type, s.region, s.trust_level?.replace(/_/g, " ")].filter(Boolean).join(" · ")}</small>
                {s.access_method && <small><b>Access:</b> {s.access_method}</small>}
                {(s.licence || s.robots_status) && <small><b>Terms:</b> {[s.licence, s.robots_status && `robots: ${s.robots_status}`].filter(Boolean).join(" · ")}</small>}
                {s.audit_notes && <small className="muted">{s.audit_notes}</small>}
              </div>
              <div className="source-stats">
                <span><b>{fmtN(s.record_yield ?? 0)}</b><small>last yield</small></span>
                <span><b>{fmtN(s.linked_clubs)}</b><small>linked clubs</small></span>
                <span><small>{s.last_scanned_at ? `Scanned ${fmtDate(s.last_scanned_at)}` : "Never scanned"}</small></span>
              </div>
              <div className="actions tight">
                <a className="outline sm" href={s.base_url} target="_blank" rel="noreferrer">Open <ExternalLink size={12} /></a>
                {s.connector_key && <button className="primary sm" disabled={!!running} onClick={() => scan(s)}>{running === s.id ? <><RefreshCw size={12} className="spin" /> Scanning…</> : <><Play size={12} /> Run scan</>}</button>}
              </div>
            </div>
          ))}
        </article>
      ))}
      <article className="panel">
        <h2>Scan history</h2><p className="muted">{d?.cron ? "Scheduled scans run daily from Vercel Cron." : "Scheduled scans are configured but need a CRON_SECRET environment variable in Vercel to run. Manual scans work now."}</p>
        <RunsTable runs={d?.runs || []} />
      </article>
    </>
  );
}

/* ---------------------------------------------------------------- opportunities */
function Opportunities({ stats, go }: { stats: any; go: (t: string, p?: Record<string, string>) => void }) {
  const notGs = (stats.by_good_sports || []).find((r: any) => r.status === "Not in Good Sports")?.n || 0;
  const old = (stats.by_good_sports || []).find((r: any) => r.status === "Old Accredited")?.n || 0;
  const reg = (stats.by_good_sports || []).find((r: any) => r.status === "Registered")?.n || 0;
  return (
    <>
      <Heading eyebrow="ENGAGEMENT PRIORITIES" title="Opportunities" sub="Where the data points to recruitment, re-engagement and development work." />
      <div className="metrics">
        <Metric icon={<Target />} label="Not in Good Sports" value={notGs} note="Newly discovered organisations: recruitment prospects" tone="gold" onClick={() => go("National Club Directory", { good_sports: "none", class: "grassroots" })} />
        <Metric icon={<RefreshCw />} label="Re-engagement prospects" value={old} note="Old Accredited status" onClick={() => go("National Club Directory", { good_sports: "Old Accredited" })} />
        <Metric icon={<Trophy />} label="Progression prospects" value={reg} note="Registered, not yet accredited" onClick={() => go("National Club Directory", { good_sports: "Registered" })} />
        <Metric icon={<FileText />} label="Recorded opportunities" value={stats.opportunities} note="Grants, facilities, programs" />
      </div>
      <div className="two">
        <article className="panel"><h2>Development lenses</h2>
          {["Good Sports recruitment and accreditation", "Volunteer recruitment and retention", "Junior participation", "Inclusion and accessibility", "Grants, funding and sponsorship", "Facilities and infrastructure", "Regional and rural club development"].map((x) => <p className="lens" key={x}><Sparkles size={15} />{x}</p>)}
        </article>
        <article className="panel"><h2>Licensed venues</h2>
          <p className="muted">ClubsNSW and ClubsACT member clubs are flagged as licensed venues on their profiles. Bowls, golf and sailing clubs count as grassroots clubs; RSL, leagues and community clubs are classed as community / licensed venues. Both matter for Good Sports alcohol-management work.</p>
          <button className="outline" onClick={() => go("National Club Directory", { class: "community_organisation" })}>View community / licensed venues</button>
        </article>
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- reports */
function Reports({ api, stats, options, onError }: { api: Api; stats: any; options: any; onError: (m: string) => void }) {
  const [f, setF] = useState({ state: "", origin: "", good_sports: "", class: "" }); const [busy, setBusy] = useState(false); const cancel = useRef(false);
  async function exportCsv() {
    setBusy(true); cancel.current = false;
    try {
      const rows: Club[] = []; let total = Infinity;
      for (let off = 0; off < total && !cancel.current; off += 200) {
        const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), limit: "200", offset: String(off) });
        const j = await api(`/api/clubs?${qs}`); total = j.total; rows.push(...j.rows);
      }
      const cols = ["club_name", "sport", "state", "lga", "suburb", "postcode", "organisation_class", "good_sports_status", "website_url", "contact_email", "phone", "origin", "record_status", "last_verified_at", "total_score"];
      const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `clubs-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    } catch (e: any) { onError(e.message); } finally { setBusy(false); }
  }
  return (
    <>
      <Heading eyebrow="REPORTING" title="Reports" sub="Coverage by state and an export of any slice of the directory for your team." />
      <article className="panel">
        <h2>Coverage by state and territory</h2>
        <div className="table history">
          <div className="thead"><span>STATE</span><span>ORGANISATIONS</span><span>NEWLY DISCOVERED</span><span>WITH CONTACT DETAILS</span><span>CONTACT COVERAGE</span></div>
          {(stats.by_state || []).map((r: any) => <div className="tr static" key={r.state}><b>{r.state}</b><span>{fmtN(r.n)}</span><span>{fmtN(r.discovered)}</span><span>{fmtN(r.contact)}</span><span>{r.n ? Math.round((r.contact / r.n) * 100) : 0}%</span></div>)}
        </div>
      </article>
      <article className="panel">
        <h2>Export organisations (CSV)</h2>
        <div className="filters inline">
          <Select label="State" value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} options={(options?.states || []).map((s: string) => [s, s])} />
          <Select label="Origin" value={f.origin} onChange={(e) => setF({ ...f, origin: e.target.value })} options={[["legacy_import", "Original database"], ["discovered", "Newly discovered"], ["workbook_import", "Workbook import"]]} />
          <Select label="Good Sports" value={f.good_sports} onChange={(e) => setF({ ...f, good_sports: e.target.value })} options={[["none", "Not in Good Sports"], ...(options?.good_sports || []).map((s: string) => [s, s])]} />
          <Select label="Type" value={f.class} onChange={(e) => setF({ ...f, class: e.target.value })} options={[["grassroots", "All grassroots clubs"], ...Object.entries(CLASS_LABELS).filter(([k]) => k !== "unclassified")]} />
          <button className="primary" disabled={busy} onClick={exportCsv}><Download size={14} /> {busy ? "Preparing…" : "Download CSV"}</button>
        </div>
      </article>
    </>
  );
}

/* ---------------------------------------------------------------- workbook import */
const IMPORT_FIELD_OPTIONS: Array<[string, string]> = [
  ["name", "Club name"], ["sport", "Sport"], ["state", "State"], ["address", "Suburb / address"],
  ["suburb", "Suburb (separate column)"], ["postcode", "Postcode (separate column)"], ["website", "Website"],
  ["email", "Email"], ["phone", "Phone"], ["contact_page", "Contact page"], ["notes", "Notes"],
  ["lga", "LGA"], ["good_sports_status", "Good Sports status"],
];
const DIFF_CATEGORIES: Array<[string, string, string]> = [
  ["add", "New clubs", "Will be added to the directory"],
  ["update", "Updates", "Existing clubs gaining details from the workbook"],
  ["review", "Needs your decision", "Possible matches: nothing is linked until you decide in Data Verification"],
  ["unchanged", "Already up to date", "In the directory with the same details"],
  ["duplicate", "Duplicates in the file", "Same club listed twice in the workbook: imported once"],
  ["reject", "Not imported", "Out of scope or missing a name"],
];

function WorkbookImport({ api, openClub, onError, onChange, go }: { api: Api; openClub: (id: string) => void; onError: (m: string) => void; onChange: () => void; go: (t: string, p?: Record<string, string>) => void }) {
  const [stage, setStage] = useState<"upload" | "mapping" | "preview" | "done">("upload");
  const [imp, setImp] = useState<any>(null);
  const [mapping, setMapping] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const [history, setHistory] = useState<any[]>([]);
  const [category, setCategory] = useState("add");
  const [diffRows, setDiffRows] = useState<any[]>([]);
  const [diffTotal, setDiffTotal] = useState(0);

  const loadHistory = useCallback(() => { api("/api/import").then((j) => setHistory(j.imports || [])).catch(() => {}); }, [api]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  async function upload(file: File) {
    setBusy("Reading the file…");
    try {
      const form = new FormData(); form.append("file", file);
      const j = await api("/api/import", { method: "POST", body: form });
      setImp(j); setMapping(j.mapping); setStage("mapping");
    } catch (e: any) { onError(e.message); } finally { setBusy(""); }
  }
  async function preview() {
    setBusy("Checking every row against the directory…");
    try {
      const j = await api(`/api/import/${imp.id}`, { method: "POST", body: JSON.stringify({ action: "preview", mapping }) });
      setImp(j); setCategory("add"); setStage("preview"); loadCategory(j.id, "add", 0);
    } catch (e: any) { onError(e.message); } finally { setBusy(""); }
  }
  async function loadCategory(id: string, cat: string, offset: number) {
    try {
      const j = await api(`/api/import/${id}?category=${cat}&offset=${offset}&limit=50`);
      setDiffTotal(j.diff?.total || 0);
      setDiffRows((prev) => (offset === 0 ? j.diff.rows : [...prev, ...j.diff.rows]));
    } catch (e: any) { onError(e.message); }
  }
  async function apply() {
    setBusy("Importing… this can take a minute for a full workbook.");
    try {
      const j = await api(`/api/import/${imp.id}`, { method: "POST", body: JSON.stringify({ action: "apply" }) });
      setImp(j); setStage("done"); onChange(); loadHistory();
    } catch (e: any) { onError(e.message); } finally { setBusy(""); }
  }
  async function cancel() {
    setBusy("Cancelling…");
    try {
      await api(`/api/import/${imp.id}`, { method: "POST", body: JSON.stringify({ action: "cancel" }) });
      setImp(null); setMapping(null); setStage("upload"); loadHistory();
    } catch (e: any) { onError(e.message); } finally { setBusy(""); }
  }
  const setSheet = (sheet: string, patch: any) => setMapping((m: any) => ({ ...m, [sheet]: { ...m[sheet], ...patch } }));
  const setColumn = (sheet: string, field: string, header: string) =>
    setMapping((m: any) => ({ ...m, [sheet]: { ...m[sheet], columns: { ...m[sheet].columns, [field]: header || undefined } } }));

  const steps: Array<[string, string]> = [["upload", "1 · Upload file"], ["mapping", "2 · Check columns"], ["preview", "3 · Review changes"], ["done", "4 · Done"]];
  const counts = imp?.diff?.counts;
  const result = imp?.result || {};

  return (
    <>
      <Heading eyebrow="TEAM WORKBOOK" title="Workbook Import" sub="Load the clubs workbook into the directory. You see every change first: nothing is written until you confirm." />
      <div className="import-steps" aria-label="Import progress">
        {steps.map(([k, label]) => <span key={k} className={"import-step" + (stage === k ? " active" : "")}>{label}</span>)}
      </div>
      {busy && <div className="notice" role="status"><RefreshCw size={14} className="spin" /> {busy}</div>}

      {stage === "upload" && (
        <>
          <article className="panel import-upload">
            <h2>Upload the clubs workbook</h2>
            <p className="muted">The ACT/NSW sporting clubs workbook (.xlsx) or a CSV export. The file is read on the server and checked against the directory before anything changes.</p>
            <label className="primary import-file">
              <Upload size={15} /> Choose workbook file
              <input type="file" accept=".xlsx,.csv" hidden disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
            </label>
          </article>
          {history.length > 0 && (
            <article className="panel">
              <h2>Recent imports</h2>
              {history.map((h) => (
                <div className="source-row" key={h.id}>
                  <div className="cell-main"><b>{h.file_name}</b><small>{fmtDate(h.created_at)} · {h.uploaded_by}</small></div>
                  <div><Pill tone={h.status === "applied" ? "green" : h.status === "failed" ? "red" : h.status === "cancelled" ? "" : "amber"}>{h.status}</Pill></div>
                  <div><small>{h.result ? `${fmtN(h.result.new)} new · ${fmtN((h.result.exact || 0) + (h.result.high || 0))} matched · ${fmtN(h.result.possible)} to review` : h.error_message || ""}</small></div>
                </div>
              ))}
            </article>
          )}
        </>
      )}

      {stage === "mapping" && imp && mapping && (
        <>
          <article className="panel">
            <h2>{imp.file_name}</h2>
            <p className="muted">Check each sheet: include it or not, and confirm which column holds what. The defaults match the team workbook.</p>
          </article>
          {imp.sheets.map((s: any) => {
            const m = mapping[s.name] || { include: false, kind: "clubs", columns: {} };
            return (
              <article className="panel" key={s.name}>
                <div className="panel-head">
                  <div><h2>{s.name}</h2><p className="muted">{fmtN(s.rowCount)} rows</p></div>
                  <div className="actions tight">
                    <label className="check"><input type="checkbox" checked={!!m.include} onChange={(e) => setSheet(s.name, { include: e.target.checked })} /> Include this sheet</label>
                    <Select label="Sheet type" value={m.kind} onChange={(e) => setSheet(s.name, { kind: e.target.value })} options={[["clubs", "Clubs"], ["peak_bodies", "Peak bodies"]]} blank={false} />
                  </div>
                </div>
                {m.include && (
                  <>
                    <div className="edit-grid">
                      {IMPORT_FIELD_OPTIONS.map(([field, label]) => (
                        <label className="field" key={field}><span>{label}{field === "name" ? " *" : ""}</span>
                          <select value={m.columns[field] || ""} onChange={(e) => setColumn(s.name, field, e.target.value)}>
                            <option value="">Not in this sheet</option>
                            {s.headers.map((h: string) => <option key={h} value={h}>{h}</option>)}
                          </select></label>
                      ))}
                    </div>
                    {!m.columns.name && <p className="notice">Choose the club name column to include this sheet.</p>}
                    {s.sample.length > 0 && (
                      <details className="import-sample"><summary>First rows in this sheet</summary>
                        <div className="table history"><div className="thead">{s.headers.slice(0, 5).map((h: string) => <span key={h}>{h}</span>)}</div>
                          {s.sample.map((r: string[], i: number) => <div className="tr static" key={i}>{r.slice(0, 5).map((c, j) => <span key={j}>{c || "—"}</span>)}</div>)}
                        </div>
                      </details>
                    )}
                  </>
                )}
              </article>
            );
          })}
          <div className="actions">
            <button className="primary" disabled={!!busy} onClick={preview}>Check the file (no changes yet)</button>
            <button className="outline" disabled={!!busy} onClick={() => { setImp(null); setStage("upload"); }}>Choose a different file</button>
          </div>
        </>
      )}

      {stage === "preview" && imp && counts && (
        <>
          <div className="metrics">
            <Metric icon={<Building2 />} label="New clubs" value={counts.add} note="Will be added" tone="green" />
            <Metric icon={<RefreshCw />} label="Updates" value={counts.update} note={`${fmtN(counts.contactFills)} contact details filled in`} />
            <Metric icon={<AlertTriangle />} label="Needs your decision" value={counts.review} note="Possible matches, decided after import" tone="gold" />
            <Metric icon={<CheckCircle2 />} label="No change needed" value={(counts.unchanged || 0) + (counts.duplicate || 0) + (counts.reject || 0)} note={`${fmtN(counts.unchanged)} up to date · ${fmtN(counts.duplicate)} duplicates · ${fmtN(counts.reject)} not imported`} />
          </div>
          {counts.contactReviews > 0 && <div className="notice">{fmtN(counts.contactReviews)} contact details differ from values already evidenced in the directory. Those go to the conflict queue in Data Verification; nothing is overwritten silently.</div>}
          <div className="tabs" role="tablist">
            {DIFF_CATEGORIES.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={category === k} className={category === k ? "active" : ""} onClick={() => { setCategory(k); loadCategory(imp.id, k, 0); }}>
                {label}<em>{fmtN(counts[k])}</em>
              </button>
            ))}
          </div>
          <article className="panel flush">
            <p className="muted import-cat-note">{DIFF_CATEGORIES.find(([k]) => k === category)?.[2]}</p>
            {diffRows.length ? diffRows.map((r, i) => (
              <div className="import-row" key={i}>
                <div className="cell-main">
                  <b>{r.name}</b>
                  <small>{[r.sport, r.suburb, r.postcode, r.state].filter(Boolean).join(" · ")} · {r.sheet} row {r.rowIndex}</small>
                  {r.clubName && <small>Directory club: {r.clubId ? <button className="link" onClick={() => openClub(r.clubId)}>{r.clubName}</button> : r.clubName}{r.score !== null && r.score !== undefined ? ` · match ${Math.round(r.score)}` : ""}</small>}
                  <small className="muted">{r.reason}</small>
                  {(r.changes || []).filter((c: any) => c.action !== "confirm").map((c: any, j: number) => (
                    <small key={j} className="import-change">
                      {c.action === "fill" ? <><b>{c.label}:</b> add {c.incoming}</> : <><b>{c.label}:</b> directory has {c.current}, workbook has {c.incoming} (goes to review)</>}
                    </small>
                  ))}
                </div>
              </div>
            )) : <Empty title="Nothing in this group" />}
            {diffRows.length < diffTotal && (
              <div className="pager"><span>Showing {fmtN(diffRows.length)} of {fmtN(diffTotal)}</span>
                <button className="outline" onClick={() => loadCategory(imp.id, category, diffRows.length)}>Show more</button></div>
            )}
          </article>
          <div className="actions">
            <button className="primary" disabled={!!busy} onClick={apply}>Import {fmtN(counts.add + counts.update)} changes</button>
            <button className="outline" disabled={!!busy} onClick={() => setStage("mapping")}>Back to columns</button>
            <button className="link" disabled={!!busy} onClick={cancel}>Cancel this import</button>
          </div>
          <p className="muted small">Importing adds the new clubs and applies the updates above. Possible matches wait in Data Verification for your decision, and re-importing the same file later changes nothing.</p>
        </>
      )}

      {stage === "done" && imp && (
        <>
          <div className="metrics">
            <Metric icon={<Building2 />} label="New clubs added" value={result.new} tone="green" />
            <Metric icon={<CheckCircle2 />} label="Matched to existing clubs" value={(result.exact || 0) + (result.high || 0)} note={`${fmtN(result.contact_updates)} contact details updated`} />
            <Metric icon={<AlertTriangle />} label="Possible matches to decide" value={result.possible} tone="gold" onClick={() => go("Data Verification")} />
            <Metric icon={<X />} label="Rejected" value={result.rejected} />
          </div>
          <article className="panel">
            <h2>Import complete</h2>
            <p className="muted">{imp.file_name} is in. New clubs carry workbook provenance, contact conflicts are queued for review, and the website finder will start filling missing websites on its next runs.</p>
            <div className="actions">
              <button className="primary" onClick={() => go("Data Verification")}>Review possible matches</button>
              <button className="outline" onClick={() => go("National Club Directory", { origin: "workbook_import" })}>See workbook clubs</button>
              <button className="outline" onClick={() => { setImp(null); setMapping(null); setStage("upload"); }}>Import another file</button>
            </div>
          </article>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- account */
function Account({ onMessage, theme, onTheme }: { onMessage: (m: string) => void; theme: ThemeId; onTheme: (t: ThemeId) => void }) {
  const [a, setA] = useState(""), [b, setB] = useState(""), [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); if (!supabase) return;
    if (a.length < 8) { onMessage("Use at least 8 characters."); return; }
    if (a !== b) { onMessage("The two passwords don't match."); return; }
    setBusy(true); const { error } = await supabase.auth.updateUser({ password: a }); setBusy(false);
    if (error) onMessage(error.message); else { setA(""); setB(""); onMessage("Password saved. Next time, sign in with your email and this password."); }
  }
  return (
    <>
      <Heading eyebrow="YOUR ACCOUNT" title="Account Management" sub="Access is limited to approved email addresses. Set a password so you can sign in without waiting for an email." />
      <article className="panel account">
        <form onSubmit={save}>
          <label htmlFor="newpw">New password</label><input id="newpw" type="password" autoComplete="new-password" minLength={8} value={a} onChange={(e) => setA(e.target.value)} required />
          <label htmlFor="newpw2">Type it again</label><input id="newpw2" type="password" autoComplete="new-password" minLength={8} value={b} onChange={(e) => setB(e.target.value)} required />
          <button className="primary" disabled={busy}>Save password</button>
        </form>
      </article>
      <article className="panel account">
        <fieldset className="theme-pick">
          <legend>Sidebar colour</legend>
          {THEMES.map((t) => (
            <label key={t.id} className="check"><input type="radio" name="theme" value={t.id} checked={theme === t.id} onChange={() => onTheme(t.id)} />
              <i className={"swatch " + t.id} aria-hidden="true" />{t.label}</label>
          ))}
          <small className="muted block">Saved on this device only.</small>
        </fieldset>
      </article>
    </>
  );
}
