import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Pencil, X, Search } from "lucide-react";
import { supabase } from "../lib/supabase";

type Bachelor = {
  id: string;
  bachelor_name: string;
  contact_mobile: string;
  monthly_contribution: number;
};

const emptyForm = {
  bachelorName: "",
  contactMobile: "",
};

export default function Bachelors() {
  const [bachelors, setBachelors] = useState<Bachelor[]>([]);
  // Amount every bachelor pays, set by the admin in Settings
  const [defaultAmount, setDefaultAmount] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [bach, set] = await Promise.all([
      supabase.from("bachelors").select("*").order("bachelor_name"),
      supabase
        .from("app_settings")
        .select("default_bachelor_contribution")
        .eq("id", "main")
        .maybeSingle(),
    ]);
    if (bach.error) setError("Could not load bachelors: " + bach.error.message);
    else setBachelors((bach.data as Bachelor[]) || []);
    if (set.data?.default_bachelor_contribution != null) {
      setDefaultAmount(Number(set.data.default_bachelor_contribution));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openAdd() {
    setForm(emptyForm);
    setEditingId(null);
    setError("");
    setShowForm(true);
  }

  function openEdit(b: Bachelor) {
    setForm({
      bachelorName: b.bachelor_name,
      contactMobile: b.contact_mobile,
    });
    setEditingId(b.id);
    setError("");
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.bachelorName.trim()) return setError("Bachelor name is required.");
    if (!/^[6-9]\d{9}$/.test(form.contactMobile))
      return setError("Enter a valid 10-digit mobile number.");

    const data = {
      bachelor_name: form.bachelorName.trim(),
      contact_mobile: form.contactMobile,
    };

    setSaving(true);
    let result;
    if (editingId) {
      // Editing never changes the amount. It always follows Settings.
      result = await supabase
        .from("bachelors")
        .update({ ...data, updated_at: new Date().toISOString() })
        .eq("id", editingId);
    } else {
      if (!defaultAmount || defaultAmount <= 0) {
        setSaving(false);
        return setError("Set the default bachelor amount in Settings first.");
      }
      result = await supabase
        .from("bachelors")
        .insert({ ...data, monthly_contribution: defaultAmount });
    }
    setSaving(false);

    if (result.error) return setError("Save failed: " + result.error.message);
    setShowForm(false);
    load();
  }

  async function remove(b: Bachelor) {
    if (!window.confirm(`Delete ${b.bachelor_name}?`)) return;
    const { error } = await supabase.from("bachelors").delete().eq("id", b.id);
    if (error) setError("Delete failed: " + error.message);
    else load();
  }

  const filtered = bachelors.filter(
    (b) =>
      b.bachelor_name.toLowerCase().includes(search.toLowerCase()) ||
      b.contact_mobile.includes(search)
  );

  const inputClass =
    "w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-400";

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Bachelors</h1>
        <button
          onClick={openAdd}
          className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl px-4 py-3"
        >
          <Plus size={20} /> Add Bachelor
        </button>
      </div>

      <div className="relative mb-4">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name or mobile number"
          className={inputClass + " pl-12 bg-white"}
        />
      </div>

      {error && !showForm && (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>
      )}

      {loading ? (
        <p className="text-slate-500">Loading...</p>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center text-slate-500">
          {bachelors.length === 0
            ? "No bachelors yet. Click Add Bachelor to start."
            : "No bachelors match your search."}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((b) => (
            <div key={b.id} className="bg-white rounded-2xl shadow-sm p-5">
              <div className="flex justify-between items-start">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">{b.bachelor_name}</h2>
                  <p className="text-sm text-slate-500">{b.contact_mobile}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => openEdit(b)}
                    className="p-2 rounded-lg bg-slate-100 text-slate-600"
                    aria-label="Edit"
                  >
                    <Pencil size={18} />
                  </button>
                  <button
                    onClick={() => remove(b)}
                    className="p-2 rounded-lg bg-red-50 text-red-600"
                    aria-label="Delete"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
              <p className="mt-3 inline-block bg-teal-50 text-teal-700 font-semibold rounded-lg px-3 py-1">
                ₹{defaultAmount ?? b.monthly_contribution} / month
              </p>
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
              <h2 className="text-xl font-bold text-slate-800">
                {editingId ? "Edit Bachelor" : "Add Bachelor"}
              </h2>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close">
                <X size={24} />
              </button>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Bachelor Name</label>
              <input className={inputClass} value={form.bachelorName}
                onChange={(e) => setForm({ ...form, bachelorName: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Contact Mobile Number</label>
              <input className={inputClass} inputMode="numeric" maxLength={10} value={form.contactMobile}
                onChange={(e) => setForm({ ...form, contactMobile: e.target.value.replace(/\D/g, "") })} />
            </div>

            {error && (
              <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Bachelor"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}