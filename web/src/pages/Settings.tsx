import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

export default function Settings() {
  const [family, setFamily] = useState("");
  const [bachelor, setBachelor] = useState("");
  const [dueDay, setDueDay] = useState("10");
  const [by, setBy] = useState(localStorage.getItem("fg_actor") || "");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const [newPass, setNewPass] = useState("");
  const [newPass2, setNewPass2] = useState("");
  const [pin2, setPin2] = useState("");
  const [passSaving, setPassSaving] = useState(false);
  const [passMsg, setPassMsg] = useState("");
  const [passError, setPassError] = useState("");

  useEffect(() => {
    supabase
      .from("app_settings")
      .select("*")
      .eq("id", "main")
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) setError("Could not load settings: " + error.message);
        else if (data) {
          setFamily(data.default_family_contribution != null ? String(data.default_family_contribution) : "");
          setBachelor(data.default_bachelor_contribution != null ? String(data.default_bachelor_contribution) : "");
          setDueDay(String(data.monthly_due_day ?? 10));
        }
        setLoading(false);
      });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setError("");
    const f = Number(family);
    const b = Number(bachelor);
    const d = Number(dueDay);
    if (!f || f <= 0) return setError("Enter a valid default family amount.");
    if (!b || b <= 0) return setError("Enter a valid default bachelor amount.");
    if (!d || d < 1 || d > 28) return setError("Due day must be between 1 and 28.");
    if (!by.trim()) return setError("Please enter your name.");
    if (!pin) return setError("Enter the admin PIN.");
    setSaving(true);
    localStorage.setItem("fg_actor", by.trim());
    const { data, error } = await supabase.rpc("save_settings", {
      p_pin: pin, p_family: f, p_bachelor: b, p_day: d, p_by: by.trim(),
    });
    setSaving(false);
    setPin("");
    if (error) return setError("Save failed: " + error.message);
    if (!data?.ok) return setError(data?.error || "Save failed.");
    setMsg("Settings saved.");
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPassMsg("");
    setPassError("");
    if (newPass.length < 8) return setPassError("Password must be at least 8 characters.");
    if (newPass !== newPass2) return setPassError("The two passwords do not match.");
    if (!by.trim()) return setPassError("Please enter your name in the settings form above.");
    if (!pin2) return setPassError("Enter the admin PIN.");
    setPassSaving(true);
    const { data, error } = await supabase.rpc("change_common_password", {
      p_pin: pin2, p_new: newPass, p_by: by.trim(),
    });
    setPassSaving(false);
    setPin2("");
    if (error) return setPassError("Failed: " + error.message);
    if (!data?.ok) return setPassError(data?.error || "Failed.");
    setNewPass("");
    setNewPass2("");
    setPassMsg("Common password changed. Share the new one privately with the group.");
  }

  const inputClass =
    "w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-teal-400";

  if (loading) return <p className="text-slate-500">Loading...</p>;

  return (
    <div className="max-w-lg space-y-6">
      <h1 className="text-2xl font-bold text-slate-800">Settings</h1>

      <form onSubmit={save} className="bg-white rounded-2xl shadow-sm p-6 space-y-4">
        <h2 className="font-semibold text-slate-700">Monthly contributions</h2>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">
            Default monthly contribution per Family (₹)
          </label>
          <input className={inputClass} inputMode="numeric" value={family}
            onChange={(e) => setFamily(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">
            Default monthly contribution per Bachelor (₹)
          </label>
          <input className={inputClass} inputMode="numeric" value={bachelor}
            onChange={(e) => setBachelor(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Monthly due day (1 to 28)</label>
          <input className={inputClass} inputMode="numeric" value={dueDay}
            onChange={(e) => setDueDay(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Your name</label>
          <input className={inputClass} value={by} onChange={(e) => setBy(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
          <input type="password" className={inputClass} inputMode="numeric" autoComplete="off" value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        </div>

        {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
        {msg && <p className="text-sm text-teal-700 bg-teal-50 rounded-lg px-3 py-2">{msg}</p>}

        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
        >
          {saving ? "Saving..." : "Save Settings"}
        </button>
      </form>

      <form onSubmit={changePassword} className="bg-white rounded-2xl shadow-sm p-6 space-y-4">
        <h2 className="font-semibold text-slate-700">Change common password</h2>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">New password (8+ characters)</label>
          <input type="password" className={inputClass} autoComplete="new-password" value={newPass}
            onChange={(e) => setNewPass(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Repeat new password</label>
          <input type="password" className={inputClass} autoComplete="new-password" value={newPass2}
            onChange={(e) => setNewPass2(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
          <input type="password" className={inputClass} inputMode="numeric" autoComplete="off" value={pin2}
            onChange={(e) => setPin2(e.target.value.replace(/\D/g, ""))} />
        </div>

        {passError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{passError}</p>}
        {passMsg && <p className="text-sm text-teal-700 bg-teal-50 rounded-lg px-3 py-2">{passMsg}</p>}

        <button
          type="submit"
          disabled={passSaving}
          className="w-full rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold py-3 text-lg disabled:opacity-60"
        >
          {passSaving ? "Changing..." : "Change Password"}
        </button>
      </form>
    </div>
  );
}