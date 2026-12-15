import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase } from "../lib/supabase";

const rs = (n: number) => "₹" + n.toLocaleString("en-IN");

type Family = { children_names: string[] | null };
type Due = { billing_month: string; amount_due: number; amount_paid: number; due_date: string };
type Tx = { id: string; transaction_type: string; description: string; amount: number };
type Trip = { id: string; trip_name: string; destination: string; start_date: string; end_date: string; estimated_budget: number };
type Note = { id: string; title: string; message: string };

export default function Dashboard() {
  const [families, setFamilies] = useState<Family[]>([]);
  const [bachelorCount, setBachelorCount] = useState(0);
  const [dues, setDues] = useState<Due[]>([]);
  const [allTx, setAllTx] = useState<Tx[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const [f, b, d, t, tr, n] = await Promise.all([
        supabase.from("families").select("children_names"),
        supabase.from("bachelors").select("id", { count: "exact", head: true }),
        supabase.from("monthly_dues").select("billing_month, amount_due, amount_paid, due_date"),
        supabase
          .from("fund_transactions")
          .select("id, transaction_type, description, amount")
          .order("transaction_date", { ascending: false })
          .order("created_at", { ascending: false }),
        supabase.from("trips").select("id, trip_name, destination, start_date, end_date, estimated_budget"),
        supabase.from("notifications").select("id, title, message").order("created_at", { ascending: false }).limit(3),
      ]);
      if (!active) return;
      const firstError = [f, b, d, t, tr, n].find((r) => r.error)?.error;
      setError(firstError ? "Could not load some data: " + firstError.message : "");
      setFamilies((f.data as Family[]) || []);
      setBachelorCount(b.count || 0);
      setDues(
        ((d.data as Due[]) || []).map((x) => ({
          ...x,
          amount_due: Number(x.amount_due),
          amount_paid: Number(x.amount_paid),
        }))
      );
      setAllTx(((t.data as Tx[]) || []).map((x) => ({ ...x, amount: Number(x.amount) })));
      setTrips(
        ((tr.data as Trip[]) || []).map((x) => ({ ...x, estimated_budget: Number(x.estimated_budget) }))
      );
      setNotes((n.data as Note[]) || []);
    }
    load();
    const timer = setInterval(load, 10000);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const today = format(new Date(), "yyyy-MM-dd");
  const thisMonth = format(new Date(), "yyyy-MM");

  const stats = useMemo(() => {
    const sum = (t: string) =>
      allTx.filter((x) => x.transaction_type === t).reduce((s, x) => s + x.amount, 0);
    const balance =
      sum("opening") + sum("contribution") + sum("income") - sum("trip_expense") - sum("expense") - sum("refund");

    const monthDues = dues.filter((d) => d.billing_month === thisMonth);
    const collectedThisMonth = monthDues.reduce((s, d) => s + d.amount_paid, 0);
    const pendingTotal = dues.reduce((s, d) => s + Math.max(d.amount_due - d.amount_paid, 0), 0);
    const unpaidThisMonth = monthDues.filter((d) => d.amount_paid < d.amount_due).length;
    const overdueCount = dues.filter((d) => d.amount_paid < d.amount_due && d.due_date < today).length;

    const familyMembers = families.reduce((s, f) => s + 2 + (f.children_names?.length || 0), 0);
    const upcomingTrips = trips
      .filter((t) => t.end_date >= today)
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
    const upcomingBudget = upcomingTrips.reduce((s, t) => s + t.estimated_budget, 0);

    const months: { month: string; label: string; collected: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const key = format(d, "yyyy-MM");
      months.push({
        month: key,
        label: format(d, "MMM"),
        collected: dues.filter((x) => x.billing_month === key).reduce((s, x) => s + x.amount_paid, 0),
      });
    }

    return {
      balance, collectedThisMonth, pendingTotal, unpaidThisMonth, overdueCount,
      familyMembers, upcomingTrips, upcomingBudget, months,
      totalMembers: familyMembers + bachelorCount,
    };
  }, [allTx, dues, families, trips, bachelorCount, thisMonth, today]);

  const cards = [
    { label: "Total Fund Balance", value: rs(stats.balance), color: "bg-teal-500" },
    { label: "Collected This Month", value: rs(stats.collectedThisMonth), color: "bg-sky-500" },
    { label: "Total Families", value: String(families.length), color: "bg-orange-500" },
    { label: "Total Bachelors", value: String(bachelorCount), color: "bg-indigo-500" },
    { label: "Total Members", value: String(stats.totalMembers), color: "bg-pink-500" },
    { label: "Pending Payments", value: rs(stats.pendingTotal), color: "bg-rose-500" },
    { label: "Upcoming Trip Budget", value: rs(stats.upcomingBudget), color: "bg-emerald-500" },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-800 mb-6">Dashboard</h1>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {cards.map((c) => (
          <div key={c.label} className="bg-white rounded-2xl shadow-sm p-5">
            <div className={`w-10 h-10 rounded-xl ${c.color} mb-3`} />
            <p className="text-slate-500 text-sm">{c.label}</p>
            <p className="text-2xl font-bold text-slate-800">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="font-semibold text-slate-700 mb-3">Monthly collection (last 6 months)</h2>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={stats.months}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" />
                <YAxis width={50} />
                <Tooltip formatter={(v) => rs(Number(v))} />
                <Bar dataKey="collected" fill="#14b8a6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="font-semibold text-slate-700 mb-3">Pending payment summary</h2>
          <div className="space-y-2 text-slate-700">
            <p>Total pending: <b className="text-orange-600">{rs(stats.pendingTotal)}</b></p>
            <p>Overdue dues: <b className="text-red-600">{stats.overdueCount}</b></p>
          </div>
          <h2 className="font-semibold text-slate-700 mt-5 mb-2">Contribution reminder</h2>
          {stats.unpaidThisMonth > 0 ? (
            <p className="text-amber-700 bg-amber-50 rounded-lg px-3 py-2 text-sm">
              {stats.unpaidThisMonth} contribution(s) for {thisMonth} are still unpaid.{" "}
              <Link to="/contributions" className="underline font-medium">View</Link>
            </p>
          ) : (
            <p className="text-slate-500 text-sm">
              Nothing unpaid for this month (or dues are not generated yet).
            </p>
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="font-semibold text-slate-700 mb-3">Recent transactions</h2>
          {allTx.length === 0 ? (
            <p className="text-slate-500 text-sm">No transactions yet.</p>
          ) : (
            <div className="space-y-2">
              {allTx.slice(0, 5).map((t) => {
                const inflow = ["opening", "income", "contribution"].includes(t.transaction_type);
                return (
                  <div key={t.id} className="flex justify-between text-sm">
                    <span className="text-slate-700">{t.description}</span>
                    <span className={inflow ? "text-emerald-600 font-semibold" : "text-red-600 font-semibold"}>
                      {inflow ? "+" : "-"}{rs(t.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-5">
          <h2 className="font-semibold text-slate-700 mb-3">Upcoming trips</h2>
          {stats.upcomingTrips.length === 0 ? (
            <p className="text-slate-500 text-sm">No upcoming trips.</p>
          ) : (
            <div className="space-y-2">
              {stats.upcomingTrips.slice(0, 4).map((t) => (
                <Link key={t.id} to={`/trips/${t.id}`} className="block text-sm">
                  <p className="font-medium text-slate-800">{t.trip_name} · {t.destination}</p>
                  <p className="text-slate-500">{t.start_date} to {t.end_date} · {rs(t.estimated_budget)}</p>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-sm p-5 lg:col-span-2">
          <h2 className="font-semibold text-slate-700 mb-3">Latest announcements</h2>
          {notes.length === 0 ? (
            <p className="text-slate-500 text-sm">No announcements yet.</p>
          ) : (
            <div className="space-y-3">
              {notes.map((n) => (
                <div key={n.id}>
                  <p className="font-medium text-slate-800">{n.title}</p>
                  <p className="text-sm text-slate-600">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}