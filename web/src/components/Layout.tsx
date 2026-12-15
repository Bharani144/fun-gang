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
} from "lucide-react";
import { useAuth } from "../lib/auth";

const links = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/pay", label: "Pay", icon: CreditCard },
  { to: "/families", label: "Families", icon: Users },
  { to: "/bachelors", label: "Bachelors", icon: User },
  { to: "/contributions", label: "Contributions", icon: CalendarCheck },
  { to: "/trips", label: "Trips", icon: Plane },
  { to: "/fund", label: "Fund", icon: Wallet },
  { to: "/notifications", label: "Alerts", icon: Bell },
  { to: "/reports", label: "Reports", icon: FileText },
  { to: "/settings", label: "Settings", icon: Settings },
];

// These show in the mobile bottom bar
const mobileLinks = links.filter((l) =>
  ["/pay", "/dashboard", "/families", "/contributions", "/trips", "/settings"].includes(l.to)
);

export default function Layout() {
  const { signOut } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden md:flex fixed inset-y-0 left-0 w-64 flex-col bg-white border-r border-slate-200">
        <div className="flex items-center gap-3 px-6 py-5">
          <div className="w-10 h-10 rounded-xl bg-teal-500 flex items-center justify-center">
            <Plane className="text-white" size={22} />
          </div>
          <span className="text-xl font-extrabold text-sky-700">FUN GANG</span>
        </div>
        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-4 py-3 font-medium ${
                  isActive
                    ? "bg-teal-50 text-teal-700"
                    : "text-slate-600 hover:bg-slate-100"
                }`
              }
            >
              <Icon size={20} />
              {label}
            </NavLink>
          ))}
        </nav>
        <button
          onClick={signOut}
          className="m-3 flex items-center gap-3 rounded-xl px-4 py-3 font-medium text-slate-600 hover:bg-slate-100"
        >
          <LogOut size={20} /> Logout
        </button>
      </aside>

      {/* Page content */}
      <main className="md:ml-64 p-4 md:p-8 pb-24 md:pb-8">
        <button
          onClick={signOut}
          className="md:hidden fixed top-3 right-3 z-40 bg-white shadow rounded-full p-3 text-slate-600"
          aria-label="Logout"
        >
          <LogOut size={20} />
        </button>
        <Outlet />
      </main>

      {/* Mobile bottom navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-slate-200 flex justify-around py-2">
        {mobileLinks.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex flex-col items-center text-[11px] px-1 py-1 ${
                isActive ? "text-teal-600" : "text-slate-500"
              }`
            }
          >
            <Icon size={22} />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}