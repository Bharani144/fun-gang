import { useCallback, useEffect, useMemo, useState } from "react";
import { format, parse } from "date-fns";
import { ChevronDown, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { supabase } from "../lib/supabase";

type TxType = "opening" | "income" | "expense" | "contribution" | "trip_expense" | "refund";

type Tx = {
  id: string;
  transaction_type: TxType;
  category: string;
  description: string;
  amount: number;
  transaction_date: string;
  created_by: string;
};

const rs = (n: number) => "₹" + n.toLocaleString("en-IN");

// Labels for every type (old records of any type still display correctly)
const typeLabel: Record<TxType, string> = {
  opening: "Opening Balance",
  income: "Treat",
  expense: "Other Expense",
  contribution: "Contribution",
  trip_expense: "Trip Expense",
  refund: "Refund",
};

const isMoneyIn = (t: TxType) => t === "opening" || t === "income" || t === "contribution";
const canDelete = (t: TxType) => t === "opening" || t === "income" || t === "expense";

export default function Fund() {
  const [txs, setTxs] = useState<Tx[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<"contributions" | "expenses">("contributions");
  const [openTrip, setOpenTrip] = useState<string | null>(null); // trip whose expenses are shown

  // Treat amount (money given by a family or bachelor)
  const [people, setPeople] = useState<{ key: string; name: string; type: "family" | "bachelor" }[]>([]);
  const [showTreat, setShowTreat] = useState(false);
  const [treatWho, setTreatWho] = useState("");
  const [treatAmount, setTreatAmount] = useState("");
  const [treatDate, setTreatDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [treatPin, setTreatPin] = useState("");
  const [treatError, setTreatError] = useState("");
  const [treatSaving, setTreatSaving] = useState(false);

  // edit an expense
  const [editTx, setEditTx] = useState<Tx | null>(null);
  const [editTrip, setEditTrip] = useState("");
  const [editName, setEditName] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editPin, setEditPin] = useState("");
  const [editError, setEditError] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  // Upcoming trips (shown in the Add Expense dropdown)
  const [trips, setTrips] = useState<{ id: string; name: string }[]>([]);
  const [category, setCategory] = useState(""); // holds the selected trip name
  // Several expense items entered together for one trip
  type Item = { id: number; name: string; amount: string };
  const newItem = (name = ""): Item => ({ id: Date.now() + Math.random(), name, amount: "" });
  const quickItems = ["Food", "Water", "Juice", "Medicine", "Hotel", "Travel", "Fuel", "Tickets"];
  const [items, setItems] = useState<Item[]>([newItem()]);

  const updateItem = (id: number, patch: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  // Tapping a quick button fills the first empty row, or adds a new one
  const addQuick = (name: string) =>
    setItems((list) => {
      const empty = list.find((i) => !i.name.trim() && !i.amount);
      if (empty) return list.map((i) => (i.id === empty.id ? { ...i, name } : i));
      return [...list, newItem(name)];
    });

  const itemsTotal = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  // Who is recording: taken from the name already saved in this browser
  const actor = localStorage.getItem("fg_actor") || "Admin";
  const [pin, setPin] = useState("");

  // delete
  const [delTx, setDelTx] = useState<Tx | null>(null);
  const [delPin, setDelPin] = useState("");
  const [delBy, setDelBy] = useState(localStorage.getItem("fg_actor") || "");
  const [delError, setDelError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("fund_transactions")
      .select("*")
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) setError("Could not load records: " + error.message);
    else setTxs(((data as Tx[]) || []).map((t) => ({ ...t, amount: Number(t.amount) })));
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Upcoming trips = trips that have not ended yet
  const loadTrips = useCallback(async () => {
    const today = format(new Date(), "yyyy-MM-dd");
    const { data, error: tripErr } = await supabase
      .from("trips")
      .select("*")
      .gte("end_date", today)
      .order("start_date");
    if (tripErr) {
      setError("Could not load trips: " + tripErr.message);
      return;
    }
    setTrips(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((data as any[]) || []).map((t) => ({
        id: t.id as string,
        name: (t.trip_name ?? t.name ?? t.title ?? "Trip") as string,
      }))
    );
  }, []);

  useEffect(() => {
    loadTrips();
  }, [loadTrips]);

  // Families and bachelors, for the "who gave the treat" dropdown
  useEffect(() => {
    (async () => {
      const [f, b] = await Promise.all([
        supabase.from("families").select("id, family_name").order("family_name"),
        supabase.from("bachelors").select("id, bachelor_name").order("bachelor_name"),
      ]);
      setPeople([
        ...(f.data || []).map((x) => ({
          key: `family:${x.id}`, name: x.family_name as string, type: "family" as const,
        })),
        ...(b.data || []).map((x) => ({
          key: `bachelor:${x.id}`, name: x.bachelor_name as string, type: "bachelor" as const,
        })),
      ]);
    })();
  }, []);

  const sum = (t: TxType) =>
    txs.filter((x) => x.transaction_type === t).reduce((s, x) => s + x.amount, 0);

  const contributions = sum("contribution");
  const tripExpenses = sum("trip_expense");
  const otherExpenses = sum("expense");
  const treats = sum("income");
  // Balance still counts every record type so it always stays correct,
  // even though the opening / income / refund cards are no longer shown.
  const balance =
    sum("opening") + contributions + sum("income") - tripExpenses - otherExpenses - sum("refund");

  // Contributions tab: everything except trip expenses (those have their own tab)
  const rows = useMemo(
    () =>
      txs
        .filter((t) => t.transaction_type !== "expense" && t.transaction_type !== "trip_expense")
        .filter((t) =>
          (t.description + " " + t.category).toLowerCase().includes(search.toLowerCase())
        ),
    [txs, search]
  );

  // Group by month (newest month first), then A to Z inside each month.
  // Contributions use the month in their description (e.g. "Kannan - 2026-12"),
  // so a November contribution paid in December still shows under November.
  const grouped = useMemo(() => {
    const monthOf = (t: Tx) => {
      const m = t.description.match(/(\d{4}-\d{2})\s*$/);
      return m ? m[1] : t.transaction_date.slice(0, 7);
    };
    const map = new Map<string, Tx[]>();
    rows.forEach((t) => {
      const key = monthOf(t);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, items]) => ({
        month,
        label: format(parse(month, "yyyy-MM", new Date()), "MMMM yyyy"),
        items: [...items].sort((a, b) =>
          a.description.localeCompare(b.description, undefined, { sensitivity: "base" })
        ),
      }));
  }, [rows]);

  function openForm() {
    setCategory(trips[0]?.name ?? "");
    setItems([newItem()]);
    setPin("");
    setDate(format(new Date(), "yyyy-MM-dd"));
    setError("");
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!category) return setError("Select a trip for these expenses.");
    // Ignore rows left completely empty
    const filled = items.filter((i) => i.name.trim() || i.amount);
    if (filled.length === 0) return setError("Add at least one item with an amount.");
    for (const it of filled) {
      if (!it.name.trim()) return setError("Every amount needs an item name.");
      if (!Number(it.amount) || Number(it.amount) <= 0)
        return setError(`Enter an amount above 0 for "${it.name.trim()}".`);
    }
    if (!date) return setError("Pick a date.");
    if (!pin) return setError("Enter the admin PIN.");

    setSaving(true);
    let saved = 0;
    for (const it of filled) {
      const { data, error: rpcErr } = await supabase.rpc("add_fund_record", {
        p_pin: pin,
        p_type: "expense",
        p_category: category,
        p_description: it.name.trim(),
        p_amount: Number(it.amount),
        p_date: date,
        p_by: actor,
      });
      const failMsg = rpcErr ? rpcErr.message : !data?.ok ? data?.error || "Save failed." : "";
      if (failMsg) {
        setSaving(false);
        setPin("");
        if (saved > 0) {
          // keep only the unsaved rows so nothing is saved twice
          setItems(filled.slice(saved));
          load();
        }
        return setError(
          `${saved} of ${filled.length} saved. Stopped at "${it.name.trim()}": ${failMsg}`
        );
      }
      saved++;
    }
    setSaving(false);
    setPin("");
    setShowForm(false);
    setMsg(`${saved} expense${saved === 1 ? "" : "s"} added for ${category}.`);
    setView("expenses");
    setOpenTrip(category);
    load();
  }

  // Saved expenses grouped by trip: newest trip first, items by date then A to Z
  const expenseGroups = useMemo(() => {
    const q = search.toLowerCase();
    const list = txs.filter(
      (t) =>
        (t.transaction_type === "expense" || t.transaction_type === "trip_expense") &&
        (t.description + " " + t.category).toLowerCase().includes(q)
    );
    const map = new Map<string, Tx[]>();
    list.forEach((t) => {
      if (!map.has(t.category)) map.set(t.category, []);
      map.get(t.category)!.push(t);
    });
    return Array.from(map.entries())
      .map(([trip, items]) => ({
        trip,
        items: [...items].sort(
          (a, b) =>
            b.transaction_date.localeCompare(a.transaction_date) ||
            a.description.localeCompare(b.description, undefined, { sensitivity: "base" })
        ),
        total: items.reduce((s, t) => s + t.amount, 0),
        latest: items.reduce((m, t) => (t.transaction_date > m ? t.transaction_date : m), ""),
      }))
      .sort((a, b) => b.latest.localeCompare(a.latest));
  }, [txs, search]);

  function openTreat() {
    setTreatWho("");
    setTreatAmount("");
    setTreatPin("");
    setTreatError("");
    setTreatDate(format(new Date(), "yyyy-MM-dd"));
    setShowTreat(true);
  }

  // A treat is saved as income, so it is added to the available fund balance
  async function saveTreat(e: React.FormEvent) {
    e.preventDefault();
    setTreatError("");
    const amt = Number(treatAmount);
    const who = people.find((p) => p.key === treatWho);
    if (!who) return setTreatError("Select who gave the treat.");
    if (!amt || amt <= 0) return setTreatError("Enter an amount above 0.");
    if (!treatDate) return setTreatError("Pick a date.");
    if (!treatPin) return setTreatError("Enter the admin PIN.");

    setTreatSaving(true);
    const { data, error: rpcErr } = await supabase.rpc("add_fund_record", {
      p_pin: treatPin,
      p_type: "income",
      p_category: "Other",
      p_description: `Treat from ${who.name}`,
      p_amount: amt,
      p_date: treatDate,
      p_by: actor,
    });
    setTreatSaving(false);
    setTreatPin("");
    if (rpcErr) return setTreatError("Save failed: " + rpcErr.message);
    if (!data?.ok) return setTreatError(data?.error || "Save failed.");
    setShowTreat(false);
    setView("contributions");
    setMsg(`Treat of ${rs(amt)} from ${who.name} added to the fund.`);
    load();
  }

  function openEdit(t: Tx) {
    setEditTx(t);
    setEditTrip(t.category);
    setEditName(t.description);
    setEditAmount(String(t.amount));
    setEditDate(t.transaction_date);
    setEditPin("");
    setEditError("");
  }

  // The database has no "update" action, so an edit adds the corrected
  // entry first and then removes the old one (the old one stays in the audit log).
  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTx) return;
    setEditError("");
    const amt = Number(editAmount);
    if (!editTrip) return setEditError("Select a trip.");
    if (!editName.trim()) return setEditError("Enter the item name.");
    if (!amt || amt <= 0) return setEditError("Enter an amount above 0.");
    if (!editDate) return setEditError("Pick a date.");
    if (!editPin) return setEditError("Enter the admin PIN.");

    setEditSaving(true);
    const add = await supabase.rpc("add_fund_record", {
      p_pin: editPin,
      p_type: "expense",
      p_category: editTrip,
      p_description: editName.trim(),
      p_amount: amt,
      p_date: editDate,
      p_by: actor,
    });
    if (add.error || !add.data?.ok) {
      setEditSaving(false);
      setEditPin("");
      return setEditError(add.error?.message || add.data?.error || "Could not save the change.");
    }
    const del = await supabase.rpc("delete_fund_record", {
      p_pin: editPin,
      p_id: editTx.id,
      p_by: actor,
    });
    setEditSaving(false);
    setEditPin("");
    load();
    if (del.error || !del.data?.ok) {
      return setEditError(
        "The corrected entry was saved, but the old one could not be removed. Please delete the old entry manually. (" +
          (del.error?.message || del.data?.error || "unknown error") +
          ")"
      );
    }
    setEditTx(null);
    setMsg("Expense updated.");
  }

  function openDelete(t: Tx) {
    setDelTx(t);
    setDelPin("");
    setDelError("");
  }

  async function confirmDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!delTx) return;
    setDelError("");
    if (!delBy.trim()) return setDelError("Please enter your name.");
    if (!delPin) return setDelError("Enter the admin PIN.");
    setDeleting(true);
    localStorage.setItem("fg_actor", delBy.trim());
    const { data, error: rpcErr } = await supabase.rpc("delete_fund_record", {
      p_pin: delPin,
      p_id: delTx.id,
      p_by: delBy.trim(),
    });
    setDeleting(false);
    setDelPin("");
    if (rpcErr) return setDelError("Delete failed: " + rpcErr.message);
    if (!data?.ok) return setDelError(data?.error || "Delete failed.");
    setDelTx(null);
    setMsg("Record deleted. It is saved in the audit log.");
    load();
  }

  const inputClass =
    "w-full rounded-xl border border-slate-300 px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-teal-400";

  const summary = [
    { label: "Verified Contributions", value: contributions },
    { label: "Treat Amount", value: treats },
    { label: "Trip Expenses", value: tripExpenses },
    { label: "Other Expenses", value: otherExpenses },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Fund Management</h1>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={openTreat}
            className="flex items-center gap-2 bg-teal-500 hover:bg-teal-600 text-white font-semibold rounded-xl px-4 py-3"
          >
            <Plus size={20} /> Add Treat
          </button>
          <button
            onClick={openForm}
            className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl px-4 py-3"
          >
            <Plus size={20} /> Add Expense
          </button>
        </div>
      </div>

      <div className="bg-gradient-to-r from-teal-500 to-sky-600 rounded-3xl p-6 text-white mb-4">
        <p className="text-sm opacity-90">Available Fund Balance</p>
        <p className="text-4xl font-extrabold">{rs(balance)}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {summary.map((s) => (
          <div key={s.label} className="bg-white rounded-2xl shadow-sm p-4">
            <p className="text-slate-500 text-sm">{s.label}</p>
            <p className="text-xl font-bold text-slate-800">{rs(s.value)}</p>
          </div>
        ))}
      </div>

      <div className="flex gap-2 mb-4">
        {([
          ["contributions", "Contributions"],
          ["expenses", "Trip expenses"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setView(key)}
            className={
              "rounded-xl px-4 py-2 font-semibold " +
              (view === key ? "bg-teal-500 text-white" : "bg-white text-slate-600 border border-slate-200")
            }
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search description or category"
            className={inputClass + " pl-12"}
          />
        </div>
      </div>

      {error && !showForm && (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>
      )}
      {msg && <p className="text-sm text-teal-700 bg-teal-50 rounded-lg px-3 py-2 mb-4">{msg}</p>}

      {loading ? (
        <p className="text-slate-500">Loading...</p>
      ) : view === "expenses" ? (
        expenseGroups.length === 0 ? (
          <div className="bg-white rounded-2xl p-10 text-center text-slate-500">
            No trip expenses yet. Click Add Record to enter some.
          </div>
        ) : (
          <div className="space-y-6">
            {expenseGroups.map((g) => (
              <section key={g.trip} className="bg-white rounded-2xl shadow-sm p-5">
                <button
                  type="button"
                  onClick={() => setOpenTrip(openTrip === g.trip ? null : g.trip)}
                  className="w-full flex items-center justify-between gap-3 text-left"
                >
                  <div>
                    <h2 className="text-lg font-bold text-slate-800">{g.trip}</h2>
                    <p className="text-xs text-slate-400">
                      {g.items.length} {g.items.length === 1 ? "item" : "items"} · tap to{" "}
                      {openTrip === g.trip ? "hide" : "view all expenses"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className="text-lg font-bold text-red-600">{rs(g.total)}</p>
                    <ChevronDown
                      size={20}
                      className={"text-slate-400 transition-transform " + (openTrip === g.trip ? "rotate-180" : "")}
                    />
                  </div>
                </button>
                {openTrip === g.trip && (
                <div className="mt-3 divide-y divide-slate-100">
                  {g.items.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-3 py-3">
                      <div>
                        <p className="font-semibold text-slate-800">{t.description}</p>
                        <p className="text-xs text-slate-400">
                          {t.transaction_date} · Recorded by {t.created_by}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-red-600">{rs(t.amount)}</p>
                        {t.transaction_type === "expense" && (
                          <>
                            <button
                              onClick={() => openEdit(t)}
                              className="p-2 rounded-lg bg-slate-100 text-slate-600"
                              aria-label="Edit expense"
                            >
                              <Pencil size={18} />
                            </button>
                            <button
                              onClick={() => openDelete(t)}
                              className="p-2 rounded-lg bg-red-50 text-red-600"
                              aria-label="Delete expense"
                            >
                              <Trash2 size={18} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                )}
              </section>
            ))}
          </div>
        )
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center text-slate-500">
          No contributions yet.
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map((g) => (
            <section key={g.month}>
              <div className="flex items-baseline justify-between mb-2">
                <h2 className="text-lg font-bold text-slate-800">{g.label}</h2>
                <p className="text-sm text-slate-500">
                  {g.items.length} {g.items.length === 1 ? "record" : "records"}
                </p>
              </div>
              <div className="space-y-3">
                {g.items.map((t) => (
                  <div key={t.id} className="bg-white rounded-2xl shadow-sm p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-bold text-slate-800">{t.description}</p>
                      <p className="text-sm text-slate-500">
                        {typeLabel[t.transaction_type]} · {t.category} · {t.transaction_date}
                      </p>
                      <p className="text-xs text-slate-400">Recorded by {t.created_by}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <p className={`text-lg font-bold ${isMoneyIn(t.transaction_type) ? "text-emerald-600" : "text-red-600"}`}>
                        {isMoneyIn(t.transaction_type) ? "+" : "-"}{rs(t.amount)}
                      </p>
                      {canDelete(t.transaction_type) && (
                        <button
                          onClick={() => openDelete(t)}
                          className="p-2 rounded-lg bg-red-50 text-red-600"
                          aria-label="Delete record"
                        >
                          <Trash2 size={18} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Add record (expenses only) */}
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
              <label className="block text-sm font-medium text-slate-700 mb-1">Trip</label>
              {trips.length === 0 ? (
                <p className="text-sm text-slate-500 bg-slate-50 rounded-xl px-4 py-3">
                  No upcoming trips. Add a trip on the Trips page first.
                </p>
              ) : (
                <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                  {trips.map((t) => (
                    <option key={t.id} value={t.name}>{t.name}</option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">What did you spend on?</label>
              <div className="flex flex-wrap gap-2 mb-3">
                {quickItems.map((q) => (
                  <button
                    type="button"
                    key={q}
                    onClick={() => addQuick(q)}
                    className="px-3 py-1.5 rounded-full bg-teal-50 text-teal-700 text-sm font-medium"
                  >
                    + {q}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                {items.map((it) => (
                  <div key={it.id} className="flex gap-2">
                    <input
                      className={inputClass + " min-w-0"}
                      placeholder="Item (e.g. Food)"
                      value={it.name}
                      onChange={(e) => updateItem(it.id, { name: e.target.value })}
                    />
                    <input
                      className={inputClass.replace("w-full", "w-28 shrink-0")}
                      inputMode="numeric"
                      placeholder="₹"
                      value={it.amount}
                      onChange={(e) => updateItem(it.id, { amount: e.target.value.replace(/\D/g, "") })}
                    />
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems((list) => list.filter((i) => i.id !== it.id))}
                        className="px-3 rounded-xl bg-red-50 text-red-600"
                        aria-label="Remove item"
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setItems((list) => [...list, newItem()])}
                className="mt-2 flex items-center gap-1 text-teal-700 font-medium"
              >
                <Plus size={18} /> Add another item
              </button>

              <div className="mt-3 flex justify-between items-center bg-slate-50 rounded-xl px-4 py-3">
                <span className="text-slate-600 font-medium">Total</span>
                <span className="text-xl font-bold text-slate-800">{rs(itemsTotal)}</span>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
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
              {saving ? "Saving..." : "Save Expenses"}
            </button>
          </form>
        </div>
      )}

      {/* Add treat */}
      {showTreat && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={saveTreat}
            className="bg-white w-full md:max-w-lg rounded-t-3xl md:rounded-3xl p-6 max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">Add Treat Amount</h2>
              <button type="button" onClick={() => setShowTreat(false)} aria-label="Close">
                <X size={24} />
              </button>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Who gave the treat?</label>
              <select className={inputClass} value={treatWho} onChange={(e) => setTreatWho(e.target.value)}>
                <option value="">Select family or bachelor</option>
                <optgroup label="Families">
                  {people.filter((p) => p.type === "family").map((p) => (
                    <option key={p.key} value={p.key}>{p.name}</option>
                  ))}
                </optgroup>
                <optgroup label="Bachelors">
                  {people.filter((p) => p.type === "bachelor").map((p) => (
                    <option key={p.key} value={p.key}>{p.name}</option>
                  ))}
                </optgroup>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Treat amount (₹)</label>
              <input className={inputClass} inputMode="numeric" value={treatAmount}
                onChange={(e) => setTreatAmount(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input type="date" className={inputClass} value={treatDate} onChange={(e) => setTreatDate(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
              <input
                type="password"
                className={inputClass}
                inputMode="numeric"
                autoComplete="off"
                value={treatPin}
                onChange={(e) => setTreatPin(e.target.value.replace(/\D/g, ""))}
              />
            </div>

            {treatError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{treatError}</p>}

            <button
              type="submit"
              disabled={treatSaving}
              className="w-full rounded-xl bg-teal-500 hover:bg-teal-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {treatSaving ? "Saving..." : "Save Treat"}
            </button>
          </form>
        </div>
      )}

      {/* Edit expense */}
      {editTx && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={saveEdit}
            className="bg-white w-full md:max-w-lg rounded-t-3xl md:rounded-3xl p-6 max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">Edit Expense</h2>
              <button type="button" onClick={() => setEditTx(null)} aria-label="Close">
                <X size={24} />
              </button>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Trip</label>
              <select className={inputClass} value={editTrip} onChange={(e) => setEditTrip(e.target.value)}>
                {Array.from(new Set([...trips.map((t) => t.name), editTx.category])).map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Item</label>
              <input className={inputClass} value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Amount (₹)</label>
              <input className={inputClass} inputMode="numeric" value={editAmount}
                onChange={(e) => setEditAmount(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <input type="date" className={inputClass} value={editDate} onChange={(e) => setEditDate(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
              <input
                type="password"
                className={inputClass}
                inputMode="numeric"
                autoComplete="off"
                value={editPin}
                onChange={(e) => setEditPin(e.target.value.replace(/\D/g, ""))}
              />
            </div>

            {editError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{editError}</p>}

            <button
              type="submit"
              disabled={editSaving}
              className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {editSaving ? "Saving..." : "Save Changes"}
            </button>
          </form>
        </div>
      )}

      {/* Delete record */}
      {delTx && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={confirmDelete}
            className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-6 space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">Delete this record?</h2>
              <button type="button" onClick={() => setDelTx(null)} aria-label="Close">
                <X size={24} />
              </button>
            </div>
            <div className="bg-red-50 rounded-xl p-4">
              <p className="font-semibold text-slate-800">{delTx.description}</p>
              <p className="text-sm text-slate-600">
                {typeLabel[delTx.transaction_type]} · {delTx.transaction_date}
              </p>
              <p className="text-xl font-bold text-red-600 mt-1">{rs(delTx.amount)}</p>
              <p className="text-xs text-slate-500 mt-2">
                The fund balance will change. A copy of this record is kept in the audit log.
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Your name</label>
              <input className={inputClass} value={delBy} onChange={(e) => setDelBy(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
              <input
                type="password"
                className={inputClass}
                inputMode="numeric"
                autoComplete="off"
                value={delPin}
                onChange={(e) => setDelPin(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            {delError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{delError}</p>}
            <button
              type="submit"
              disabled={deleting}
              className="w-full rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {deleting ? "Deleting..." : "Delete record"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}