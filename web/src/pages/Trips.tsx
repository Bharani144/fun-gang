import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, X, Pencil, MapPin, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";

type Trip = {
  id: string;
  trip_name: string;
  destination: string;
  start_date: string;
  end_date: string;
  estimated_budget: number;
  description: string;
};

const rs = (n: number) => "₹" + n.toLocaleString("en-IN");

const emptyForm = {
  tripName: "",
  destination: "",
  startDate: "",
  endDate: "",
  estimatedBudget: "",
  description: "",
};

export default function Trips() {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [spent, setSpent] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [announce, setAnnounce] = useState(true);
  const [by, setBy] = useState(localStorage.getItem("fg_actor") || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Trip | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    const [t, x] = await Promise.all([
      supabase.from("trips").select("*").order("start_date", { ascending: false }),
      supabase.from("trip_expenses").select("trip_id, amount"),
    ]);
    if (t.error) setError("Could not load trips: " + t.error.message);
    else setTrips(((t.data as Trip[]) || []).map((r) => ({ ...r, estimated_budget: Number(r.estimated_budget) })));

    // Actual expenses are always calculated from the expense entries
    const totals: Record<string, number> = {};
    (x.data || []).forEach((r) => {
      totals[r.trip_id] = (totals[r.trip_id] || 0) + Number(r.amount);
    });
    setSpent(totals);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openAdd() {
    setForm(emptyForm);
    setEditingId(null);
    setAnnounce(true);
    setError("");
    setShowForm(true);
  }

  function openEdit(t: Trip) {
    setForm({
      tripName: t.trip_name,
      destination: t.destination,
      startDate: t.start_date,
      endDate: t.end_date,
      estimatedBudget: String(t.estimated_budget),
      description: t.description || "",
    });
    setEditingId(t.id);
    setAnnounce(false);
    setError("");
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const budget = Number(form.estimatedBudget);
    if (!form.tripName.trim()) return setError("Trip name is required.");
    if (!form.destination.trim()) return setError("Destination is required.");
    if (!form.startDate || !form.endDate) return setError("Pick start and end dates.");
    if (form.endDate < form.startDate) return setError("End date cannot be before start date.");
    if (!budget || budget <= 0) return setError("Enter an estimated budget above 0.");
    if (!by.trim()) return setError("Please enter your name.");

    const data = {
      trip_name: form.tripName.trim(),
      destination: form.destination.trim(),
      start_date: form.startDate,
      end_date: form.endDate,
      estimated_budget: budget,
      description: form.description.trim(),
    };

    setSaving(true);
    localStorage.setItem("fg_actor", by.trim());

    if (editingId) {
      const { error } = await supabase
        .from("trips")
        .update({ ...data, updated_at: new Date().toISOString() })
        .eq("id", editingId);
      if (error) {
        setSaving(false);
        return setError("Save failed: " + error.message);
      }
      await supabase.from("audit_logs").insert({
        actor_id: by.trim(),
        action: "trip_updated",
        target_table: "trips",
        target_id: editingId,
        details: data.trip_name,
      });
    } else {
      const { data: created, error } = await supabase
        .from("trips")
        .insert(data)
        .select("id")
        .single();
      if (error) {
        setSaving(false);
        return setError("Save failed: " + error.message);
      }
      await supabase.from("audit_logs").insert({
        actor_id: by.trim(),
        action: "trip_created",
        target_table: "trips",
        target_id: created.id,
        details: data.trip_name,
      });
      if (announce) {
        await supabase.from("notifications").insert({
          title: "New trip: " + data.trip_name,
          message: `${data.destination}, ${data.start_date} to ${data.end_date}. ${data.description}`.trim(),
          created_by: by.trim(),
          target_audience: "all",
        });
      }
    }

    setSaving(false);
    setShowForm(false);
    load();
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError("");
    const actor = by.trim() || localStorage.getItem("fg_actor") || "unknown";

    // Related rows (expenses etc.) are removed by the ON DELETE CASCADE foreign keys
    const { error } = await supabase.from("trips").delete().eq("id", deleteTarget.id);
    if (error) {
      setDeleting(false);
      setDeleteTarget(null);
      return setError("Delete failed: " + error.message);
    }

    await supabase.from("audit_logs").insert({
      actor_id: actor,
      action: "trip_deleted",
      target_table: "trips",
      target_id: deleteTarget.id,
      details: deleteTarget.trip_name,
    });

    setDeleting(false);
    setDeleteTarget(null);
    load();
  }

  const inputClass =
    "w-full rounded-xl border border-slate-300 px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-teal-400";

  const today = new Date().toISOString().slice(0, 10);
  const upcoming = trips.filter((t) => t.end_date >= today);
  const previous = trips.filter((t) => t.end_date < today);

  function TripCard({ t }: { t: Trip }) {
    const actual = spent[t.id] || 0;
    const remaining = t.estimated_budget - actual;
    return (
      <div className="bg-white rounded-2xl shadow-sm p-5">
        <div className="flex justify-between items-start">
          <Link to={`/trips/${t.id}`} className="flex-1">
            <h3 className="text-lg font-bold text-slate-800">{t.trip_name}</h3>
            <p className="text-sm text-slate-500 flex items-center gap-1">
              <MapPin size={14} /> {t.destination}
            </p>
            <p className="text-sm text-slate-500">
              {t.start_date} to {t.end_date}
            </p>
          </Link>
          <div className="flex gap-2">
            <button
              onClick={() => openEdit(t)}
              className="p-2 rounded-lg bg-slate-100 text-slate-600"
              aria-label="Edit"
            >
              <Pencil size={18} />
            </button>
            <button
              onClick={() => setDeleteTarget(t)}
              className="p-2 rounded-lg bg-red-50 text-red-600"
              aria-label="Delete"
            >
              <Trash2 size={18} />
            </button>
          </div>
        </div>
        <Link to={`/trips/${t.id}`}>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="bg-slate-50 rounded-xl p-2">
              <p className="text-xs text-slate-500">Budget</p>
              <p className="font-semibold text-slate-800">{rs(t.estimated_budget)}</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-2">
              <p className="text-xs text-slate-500">Spent</p>
              <p className="font-semibold text-orange-600">{rs(actual)}</p>
            </div>
            <div className="bg-slate-50 rounded-xl p-2">
              <p className="text-xs text-slate-500">Remaining</p>
              <p className={`font-semibold ${remaining < 0 ? "text-red-600" : "text-teal-600"}`}>
                {rs(remaining)}
              </p>
            </div>
          </div>
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Trips & Events</h1>
        <button
          onClick={openAdd}
          className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl px-4 py-3"
        >
          <Plus size={20} /> New Trip
        </button>
      </div>

      {error && !showForm && (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>
      )}

      {loading ? (
        <p className="text-slate-500">Loading...</p>
      ) : trips.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center text-slate-500">
          No trips yet. Click New Trip to plan one.
        </div>
      ) : (
        <>
          <h2 className="font-semibold text-slate-700 mb-3">Upcoming</h2>
          {upcoming.length === 0 ? (
            <p className="text-slate-500 mb-6">No upcoming trips.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
              {upcoming.map((t) => <TripCard key={t.id} t={t} />)}
            </div>
          )}
          <h2 className="font-semibold text-slate-700 mb-3">Previous trips</h2>
          {previous.length === 0 ? (
            <p className="text-slate-500">No previous trips.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {previous.map((t) => <TripCard key={t.id} t={t} />)}
            </div>
          )}
        </>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={save}
            className="bg-white w-full md:max-w-lg rounded-t-3xl md:rounded-3xl p-6 max-h-[92vh] overflow-y-auto space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">
                {editingId ? "Edit Trip" : "New Trip"}
              </h2>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close">
                <X size={24} />
              </button>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Trip Name</label>
              <input className={inputClass} value={form.tripName}
                onChange={(e) => setForm({ ...form, tripName: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Destination</label>
              <input className={inputClass} value={form.destination}
                onChange={(e) => setForm({ ...form, destination: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Start Date</label>
                <input type="date" className={inputClass} value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">End Date</label>
                <input type="date" className={inputClass} value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Estimated Budget (₹)</label>
              <input className={inputClass} inputMode="numeric" value={form.estimatedBudget}
                onChange={(e) => setForm({ ...form, estimatedBudget: e.target.value.replace(/\D/g, "") })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
              <textarea className={inputClass} rows={3} value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Your name</label>
              <input className={inputClass} value={by} onChange={(e) => setBy(e.target.value)} />
            </div>

            {!editingId && (
              <label className="flex items-center gap-2 text-slate-700">
                <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)}
                  className="w-5 h-5" />
                Publish an announcement to the group
              </label>
            )}

            {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Trip"}
            </button>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md space-y-4">
            <h2 className="text-xl font-bold text-slate-800">Delete this trip?</h2>
            <p className="text-slate-600">
              <b>{deleteTarget.trip_name}</b> and all its expenses and related data will be
              permanently removed. This cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="flex-1 rounded-xl bg-slate-100 text-slate-700 font-semibold py-3"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="flex-1 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold py-3 disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Yes, delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}