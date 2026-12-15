import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Pencil, X, Search } from "lucide-react";
import { supabase } from "../lib/supabase";

type Family = {
  id: string;
  family_name: string;
  husband_name: string;
  wife_name: string;
  children_names: string[];
  contact_mobile: string;
  monthly_contribution: number;
};

const emptyForm = {
  familyName: "",
  husbandName: "",
  wifeName: "",
  childrenNames: [] as string[],
  contactMobile: "",
};

export default function Families() {
  const [families, setFamilies] = useState<Family[]>([]);
  // Amount every family pays, set by the admin in Settings
  const [defaultAmount, setDefaultAmount] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [fam, set] = await Promise.all([
      supabase.from("families").select("*").order("family_name"),
      supabase
        .from("app_settings")
        .select("default_family_contribution")
        .eq("id", "main")
        .maybeSingle(),
    ]);
    if (fam.error) setError("Could not load families: " + fam.error.message);
    else setFamilies((fam.data as Family[]) || []);
    if (set.data?.default_family_contribution != null) {
      setDefaultAmount(Number(set.data.default_family_contribution));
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

  function openEdit(f: Family) {
    setForm({
      familyName: f.family_name,
      husbandName: f.husband_name,
      wifeName: f.wife_name,
      childrenNames: f.children_names || [],
      contactMobile: f.contact_mobile,
    });
    setEditingId(f.id);
    setError("");
    setShowForm(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.familyName.trim()) return setError("Family name is required.");
    if (!form.husbandName.trim()) return setError("Husband's name is required.");
    if (!form.wifeName.trim()) return setError("Wife's name is required.");
    if (!/^[6-9]\d{9}$/.test(form.contactMobile))
      return setError("Enter a valid 10-digit mobile number.");

    const data = {
      family_name: form.familyName.trim(),
      husband_name: form.husbandName.trim(),
      wife_name: form.wifeName.trim(),
      children_names: form.childrenNames.map((c) => c.trim()).filter(Boolean),
      contact_mobile: form.contactMobile,
    };

    setSaving(true);
    let result;
    if (editingId) {
      // Editing never changes the amount. It always follows Settings.
      result = await supabase
        .from("families")
        .update({ ...data, updated_at: new Date().toISOString() })
        .eq("id", editingId);
    } else {
      if (!defaultAmount || defaultAmount <= 0) {
        setSaving(false);
        return setError("Set the default family amount in Settings first.");
      }
      result = await supabase
        .from("families")
        .insert({ ...data, monthly_contribution: defaultAmount });
    }
    setSaving(false);

    if (result.error) return setError("Save failed: " + result.error.message);
    setShowForm(false);
    load();
  }

  async function remove(f: Family) {
    if (!window.confirm(`Delete the ${f.family_name} family?`)) return;
    const { error } = await supabase.from("families").delete().eq("id", f.id);
    if (error) setError("Delete failed: " + error.message);
    else load();
  }

  const filtered = families.filter(
    (f) =>
      f.family_name.toLowerCase().includes(search.toLowerCase()) ||
      f.contact_mobile.includes(search)
  );

  const inputClass =
    "w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-400";

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Families & Members</h1>
        <button
          onClick={openAdd}
          className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl px-4 py-3"
        >
          <Plus size={20} /> Add Family
        </button>
      </div>

      <div className="relative mb-4">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by family name or mobile number"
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
          {families.length === 0
            ? "No families yet. Click Add Family to start."
            : "No families match your search."}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((f) => (
            <div key={f.id} className="bg-white rounded-2xl shadow-sm p-5">
              <div className="flex justify-between items-start">
                <div>
                  <h2 className="text-lg font-bold text-slate-800">{f.family_name}</h2>
                  <p className="text-sm text-slate-500">{f.contact_mobile}</p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => openEdit(f)}
                    className="p-2 rounded-lg bg-slate-100 text-slate-600"
                    aria-label="Edit"
                  >
                    <Pencil size={18} />
                  </button>
                  <button
                    onClick={() => remove(f)}
                    className="p-2 rounded-lg bg-red-50 text-red-600"
                    aria-label="Delete"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
              <div className="mt-3 text-sm text-slate-700 space-y-1">
                <p><span className="text-slate-500">Husband:</span> {f.husband_name}</p>
                <p><span className="text-slate-500">Wife:</span> {f.wife_name}</p>
                <p>
                  <span className="text-slate-500">Children:</span>{" "}
                  {f.children_names?.length ? f.children_names.join(", ") : "None"}
                </p>
              </div>
              <p className="mt-3 inline-block bg-teal-50 text-teal-700 font-semibold rounded-lg px-3 py-1">
                ₹{defaultAmount ?? f.monthly_contribution} / month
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
                {editingId ? "Edit Family" : "Add Family"}
              </h2>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close">
                <X size={24} />
              </button>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Family Name</label>
              <input className={inputClass} value={form.familyName}
                onChange={(e) => setForm({ ...form, familyName: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Husband's Name</label>
              <input className={inputClass} value={form.husbandName}
                onChange={(e) => setForm({ ...form, husbandName: e.target.value })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Wife's Name</label>
              <input className={inputClass} value={form.wifeName}
                onChange={(e) => setForm({ ...form, wifeName: e.target.value })} />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Children's Names</label>
              <div className="space-y-2">
                {form.childrenNames.map((c, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      className={inputClass}
                      value={c}
                      placeholder={`Child ${i + 1}`}
                      onChange={(e) => {
                        const list = [...form.childrenNames];
                        list[i] = e.target.value;
                        setForm({ ...form, childrenNames: list });
                      }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          childrenNames: form.childrenNames.filter((_, idx) => idx !== i),
                        })
                      }
                      className="px-3 rounded-xl bg-red-50 text-red-600"
                      aria-label="Remove child"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setForm({ ...form, childrenNames: [...form.childrenNames, ""] })}
                className="mt-2 flex items-center gap-1 text-teal-700 font-medium"
              >
                <Plus size={18} /> Add Child
              </button>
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
              {saving ? "Saving..." : "Save Family"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}