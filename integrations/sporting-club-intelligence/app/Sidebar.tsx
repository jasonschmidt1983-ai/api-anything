"use client";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  BarChart3, Building2, ChevronDown, Compass, Database, KeyRound, LayoutDashboard, LogOut, Mail, ShieldCheck, Target, Trophy, Upload, Users,
  type LucideIcon,
} from "lucide-react";
import { NAV_GROUPS, groupOf, nextIndex, type NavGroupId } from "../lib/nav";

const ICONS: Record<string, LucideIcon> = {
  Overview: LayoutDashboard, "National Club Directory": Building2, "Club Discovery": Compass, "My Portfolio": Users,
  "Contact Intelligence": Mail, "Data Verification": ShieldCheck, Sources: Database, "Workbook Import": Upload,
  Opportunities: Target, Reports: BarChart3,
};
const STORE = "sci-nav-collapsed";

type Props = {
  current: string;
  open: boolean;
  email: string;
  badge: (page: string) => { n: string; label: string } | null;
  go: (page: string) => void;
  onClose: () => void;
  onSignOut: () => void;
};

export default function Sidebar({ current, open, email, badge, go, onClose, onSignOut }: Props) {
  const [collapsed, setCollapsed] = useState<NavGroupId[]>([]);
  const navRef = useRef<HTMLElement>(null);
  const [mark, setMark] = useState<{ y: number; h: number } | null>(null);

  // The gold bar slides to the current page. Re-measured while groups open or close, since that moves the page's row.
  useLayoutEffect(() => {
    const nav = navRef.current; if (!nav) return;
    const measure = () => {
      const el = nav.querySelector<HTMLElement>('[aria-current=page]');
      if (!el || el.closest("[data-open=false]")) { setMark(null); return; }
      const y = el.getBoundingClientRect().top - nav.getBoundingClientRect().top;
      setMark({ y, h: el.offsetHeight });
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(nav);
    return () => ro.disconnect();
  }, [current, collapsed]);

  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(STORE) || "[]"); if (Array.isArray(v)) setCollapsed(v); } catch { /* storage unavailable */ }
  }, []);
  // Arriving at a page from elsewhere (a metric card, a link) opens its group so the current page is never hidden.
  useEffect(() => {
    const g = groupOf(current);
    if (g) setCollapsed((c) => (c.includes(g) ? c.filter((x) => x !== g) : c));
  }, [current]);
  useEffect(() => { if (open) navRef.current?.querySelector<HTMLElement>("[data-nav]")?.focus(); }, [open]);

  const toggle = (g: NavGroupId, expand?: boolean) => {
    const isOpen = !collapsed.includes(g), want = expand ?? !isOpen;
    const next = want ? collapsed.filter((x) => x !== g) : isOpen ? [...collapsed, g] : collapsed;
    setCollapsed(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === "Escape" && open) { e.preventDefault(); onClose(); return; }
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-nav]")).filter((x) => !x.closest("[data-open=false]"));
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const el = items[at], group = el.dataset.group as NavGroupId;
    const isHeader = el.dataset.nav === "group";
    if (e.key === "ArrowRight" && isHeader) { e.preventDefault(); toggle(group, true); return; }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (isHeader) toggle(group, false);
      else items.find((x) => x.dataset.nav === "group" && x.dataset.group === group)?.focus();
      return;
    }
    const to = nextIndex(e.key, at, items.length);
    if (to !== undefined) { e.preventDefault(); items[to].focus(); }
  }

  return (
    <>
      <div className={"scrim" + (open ? " open" : "")} onClick={onClose} aria-hidden="true" />
      <aside id="sidebar" className={"sidebar" + (open ? " open" : "")} aria-label="Sidebar">
        <div className="brand"><div className="logo" aria-hidden="true"><Trophy /></div><div><b>SPORTING CLUB</b><strong>INTELLIGENCE</strong></div></div>
        <nav aria-label="Main" className="nav-main" ref={navRef} onKeyDown={onKeyDown}>
          <span className="nav-mark" aria-hidden="true" style={mark ? { transform: `translateY(${mark.y}px)`, height: mark.h, opacity: 1 } : { opacity: 0 }} />
          {NAV_GROUPS.map((g) => {
            const expanded = !collapsed.includes(g.id);
            return (
              <div className="nav-group" key={g.id}>
                <button type="button" className="nav-group-head" data-nav="group" data-group={g.id}
                  aria-expanded={expanded} aria-controls={`nav-${g.id}`} onClick={() => toggle(g.id)}>
                  <span>{g.label}</span><ChevronDown size={15} aria-hidden="true" />
                </button>
                <div className="nav-collapse" data-open={expanded}><ul id={`nav-${g.id}`}>
                  {g.pages.map((p) => {
                    const Icon = ICONS[p], b = badge(p);
                    return (
                      <li key={p}>
                        <button type="button" className="nav" data-nav="item" data-group={g.id}
                          aria-current={current === p ? "page" : undefined} onClick={() => go(p)}>
                          <Icon size={17} aria-hidden="true" /><span>{p}</span>
                          {b && <em className="nav-badge">{b.n}<span className="sr-only"> {b.label}</span></em>}
                        </button>
                      </li>
                    );
                  })}
                </ul></div>
              </div>
            );
          })}
        </nav>
        <div className="side-bottom">
          <span>{email}</span>
          <nav aria-label="Account">
            <button type="button" className="nav" aria-current={current === "Account Management" ? "page" : undefined} onClick={() => go("Account Management")}>
              <KeyRound size={16} aria-hidden="true" /><span>Account management</span>
            </button>
            <button type="button" className="nav" onClick={onSignOut}><LogOut size={16} aria-hidden="true" /><span>Sign out</span></button>
          </nav>
        </div>
      </aside>
    </>
  );
}
