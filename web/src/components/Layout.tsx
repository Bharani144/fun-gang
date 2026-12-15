import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  User,
  CalendarCheck,
  CreditCard,
  Wallet,
  Plane,
  Bell,
  FileText,
  Settings,
  LogOut,
  MoreHorizontal,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "../lib/auth";

type NavItem = { to: string; label: string; icon: LucideIcon };
type NavGroup = { title: string; items: NavItem[] };

const groups: NavGroup[] = [
  {
    title: "Overview",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/pay", label: "Pay", icon: CreditCard },
    ],
  },
  {
    title: "People",
    items: [
      { to: "/families", label: "Families", icon: Users },
      { to: "/bachelors", label: "Bachelors", icon: User },
    ],
  },
  {
    title: "Money",
    items: [
      { to: "/contributions", label: "Contributions", icon: CalendarCheck },
      { to: "/fund", label: "Fund", icon: Wallet },
      { to: "/reports", label: "Reports", icon: FileText },
    ],
  },
  {
    title: "Trips & More",
    items: [
      { to: "/trips", label: "Trips", icon: Plane },
      { to: "/notifications", label: "Alerts", icon: Bell },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const allLinks = groups.flatMap((g) => g.items);

// Main tabs in the mobile bottom bar
const MOBILE_MAIN = ["/dashboard", "/pay", "/families", "/trips"];
const mobileLinks = allLinks.filter((l) => MOBILE_MAIN.includes(l.to));
// Everything else goes in the "More" menu
const moreLinks = allLinks.filter((l) => !MOBILE_MAIN.includes(l.to));

export default function Layout() {
  const { signOut } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 w-64 flex-col bg-gradient-to-b from-teal-800 to-teal-950 text-white shadow-xl">
        <div className="flex items-center gap-3 px-6 py-6 border-b border-white/10">
          <div className="w-11 h-11 rounded-2xl bg-white/15 ring-1 ring-white/20 flex items-center justify-center">
            <Plane className="text-white" size={22} />
          </div>
          <div className="leading-tight">
            <span className="block text-lg font-extrabold tracking-wide">FUN GANG</span>
            <span className="block text-xs text-teal-200">Trip & Fund Manager</span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="px-4 mb-2 text-[11px] font-semibold uppercase tracking-wider text-teal-300/80">
                {group.title}
              </p>
              <div className="space-y-1">
                {group.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      `relative flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? "bg-white/15 text-white"
                          : "text-teal-100/80 hover:bg-white/10 hover:text-white"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-teal-300" />
                        )}
                        <Icon size={19} />
                        {label}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 p-3">
          <button
            onClick={signOut}
            className="flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium text-teal-100/80 transition-colors hover:bg-red-500/20 hover:text-white"
          >
            <LogOut size={19} /> Logout
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between bg-gradient-to-r from-teal-800 to-teal-900 px-4 py-3 text-white shadow">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
            <Plane size={18} />
          </div>
          <span className="font-extrabold tracking-wide">FUN GANG</span>
        </div>
        <button
          onClick={signOut}
          className="rounded-full bg-white/15 p-2 hover:bg-white/25"
          aria-label="Logout"
        >
          <LogOut size={18} />
        </button>
      </header>

      {/* Page content */}
      <main className="md:ml-64 p-4 md:p-8 pb-24 md:pb-8">
        <Outlet />
      </main>

      {/* Mobile "More" menu */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setMoreOpen(false)}
          />
          <div className="absolute bottom-0 inset-x-0 rounded-t-3xl bg-white p-5 pb-8 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-800">More</h2>
              <button
                onClick={() => setMoreOpen(false)}
                className="rounded-full bg-slate-100 p-2 text-slate-600"
                aria-label="Close menu"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {moreLinks.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setMoreOpen(false)}
                  className={({ isActive }) =>
                    `flex flex-col items-center gap-2 rounded-2xl px-2 py-4 text-xs font-medium ${
                      isActive
                        ? "bg-teal-50 text-teal-700"
                        : "bg-slate-50 text-slate-600"
                    }`
                  }
                >
                  <Icon size={24} />
                  {label}
                </NavLink>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile bottom navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 flex justify-around border-t border-slate-200 bg-white/95 px-1 py-2 backdrop-blur">
        {mobileLinks.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[11px] font-medium ${
                isActive ? "bg-teal-50 text-teal-700" : "text-slate-500"
              }`
            }
          >
            <Icon size={21} />
            {label}
          </NavLink>
        ))}
        <button
          onClick={() => setMoreOpen(true)}
          className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-[11px] font-medium text-slate-500"
        >
          <MoreHorizontal size={21} />
          More
        </button>
      </nav>
    </div>
  );
}