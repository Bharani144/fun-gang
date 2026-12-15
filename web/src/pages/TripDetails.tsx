import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { format } from "date-fns";
import { ArrowLeft, Plus, X } from "lucide-react";
import { supabase } from "../lib/supabase";

type Expense = {
  id: string;
  category: string;
  description: string;
  amount: number;
  expense_date: string;
  created_by: string;
};

type Trip = {
  trip_name: string;
  destination: string;
  start_date: string;
  end_date: string;
  estimated_budget: number;
  description: string;
};

const rs = (n: number) => "₹" + n.toLocaleString("en-IN");
const categories = ["Travel", "Stay", "Food", "Activities", "Fuel", "Tickets", "Shopping", "Other"];

export default function TripDetails() {
  const { id } = useParams();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState(categories[0]);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [by, setBy] = useState(localStorage.getItem("fg_actor") || "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const [t, x] = await Promise.all([
      supabase.from("trips").select("*").eq("id", id).maybeSingle(),
      supabase
        .from("trip_expenses")
        .select("*")
        .eq("trip_id", id)
        .order("expense_date", { ascending: false }),
    ]);
    if (t.error) setError("Could not load trip: " + t.error.message);
    else if (!t.data) setNotFound(true);
    else setTrip({ ...t.data, estimated_budget: Number(t.data.estimated_budget) } as Trip);
    if (x.error) setError("Could not load expenses: " + x.error.message);
    else setExpenses(((x.data as Expense[]) || []).map((r) => ({ ...r, amount: Number(r.amount) })));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const actual = expenses.reduce((s, x) => s + x.amount, 0);
  const breakdown = useMemo(() => {
    const m: Record<string, number> = {};
    expenses.forEach((x) => (m[x.category] = (m[x.category] || 0) + x.amount));
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [expenses]);

  function openForm() {
    setCategory(categories[0]);
    setDescription("");
    setAmount("");
    setPin("");
    setDate(format(new Date(), "yyyy-MM-dd"));
    setError("");
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const amt = Number(amount);
    if (!amt || amt <= 0) return setError("Enter an amount above 0.");
    if (!description.trim()) return setError("Please add a short description.");
    if (!by.trim()) return setError("Please enter your name.");
    if (!date || !id) return setError("Pick a date.");
    if (!pin) return setError("Enter the admin PIN.");

    setSaving(true);
    localStorage.setItem("fg_actor", by.trim());
    const { data, error: rpcErr } = await supabase.rpc("add_trip_expense", {
      p_pin: pin,
      p_trip_id: id,
      p_category: category,
      p_description: description.trim(),
      p_amount: amt,
      p_date: date,
      p_by: by.trim(),
    });
    setSaving(false);
    setPin("");
    if (rpcErr) return setError("Save failed: " + rpcErr.message);
    if (!data?.ok) return setError(data?.error || "Save failed.");
    setShowForm(false);
    load();
  }

  const inputClass =
    "w-full rounded-xl border border-slate-300 px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-teal-400";

  if (notFound) return <p className="text-slate-500">Trip not found.</p>;
  if (!trip) return <p className="text-slate-500">Loading...</p>;

  const remaining = trip.estimated_budget - actual;

  return (
    <div>
      <Link to="/trips" className="flex items-center gap-1 text-teal-700 font-medium mb-4">
        <ArrowLeft size={18} /> Back to trips
      </Link>

      <div className="flex items-start justify-between mb-4 gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">{trip.trip_name}</h1>
          <p className="text-slate-500">{trip.destination}</p>
          <p className="text-slate-500 text-sm">{trip.start_date} to {trip.end_date}</p>
        </div>
        <button
          onClick={openForm}
          className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl px-4 py-3 shrink-0"
        >
          <Plus size={20} /> Add Expense
        </button>
      </div>

      {trip.description && <p className="text-slate-700 mb-4">{trip.description}</p>}

      <div className="grid grid-cols-3 gap-3 mb-6">
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <p className="text-slate-500 text-sm">Estimated Budget</p>
          <p className="text-xl font-bold text-slate-800">{rs(trip.estimated_budget)}</p>
        </div>
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <p className="text-slate-500 text-sm">Actual Expenses</p>
          <p className="text-xl font-bold text-orange-600">{rs(actual)}</p>
        </div>
        <div className="bg-white rounded-2xl shadow-sm p-4">
          <p className="text-slate-500 text-sm">Amount Remaining</p>
          <p className={`text-xl font-bold ${remaining < 0 ? "text-red-600" : "text-teal-600"}`}>
            {rs(remaining)}
          </p>
        </div>
      </div>

      <h2 className="font-semibold text-slate-700 mb-2">Expense breakdown</h2>
      {breakdown.length === 0 ? (
        <p className="text-slate-500 mb-6">No expenses recorded yet.</p>
      ) : (
        <div className="bg-white rounded-2xl shadow-sm p-4 mb-6 space-y-3">
          {breakdown.map(([cat, total]) => (
            <div key={cat}>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-slate-700">{cat}</span>
                <span className="font-semibold text-slate-800">{rs(total)}</span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full">
                <div
                  className="h-2 bg-teal-500 rounded-full"
                  style={{ width: `${actual ? (total / actual) * 100 : 0}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <h2 className="font-semibold text-slate-700 mb-2">All expenses</h2>
      {error && !showForm && (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>
      )}
      {expenses.length === 0 ? (
        <div className="bg-white rounded-2xl p-8 text-center text-slate-500">
          No expenses yet. Click Add Expense.
        </div>
      ) : (
        <div className="space-y-3">
          {expenses.map((x) => (
            <div key={x.id} className="bg-white rounded-2xl shadow-sm p-4 flex justify-between gap-3">
              <div>
                <p className="font-bold text-slate-800">{x.description}</p>
                <p className="text-sm text-slate-500">{x.category} · {x.expense_date}</p>
                <p className="text-xs text-slate-400">Recorded by {x.created_by}</p>
              </div>
              <p className="text-lg font-bold text-red-600">-{rs(x.amount)}</p>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={save}
            className="bg-white w-full md:max-w-lg rounded-t-3xl md:rounded-3xl p-6 max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">Add Expense</h2>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close">
                <X size={24} />
              </button>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Category</label>
              <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
              <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Amount (₹)</label>
              <input className={inputClass} inputMode="numeric" value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Recorded by (your name)</label>
              <input className={inputClass} value={by} onChange={(e) => setBy(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
              <input
                type="password"
                className={inputClass}
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Expense"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}