import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { jsPDF } from "jspdf";
import { Search, RefreshCw, X, CheckCircle2, Download, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";

type Due = {
  id: string;
  unit_type: "family" | "bachelor";
  unit_id: string;
  unit_name: string;
  billing_month: string;
  amount_due: number;
  amount_paid: number;
  payment_status: "pending" | "partial" | "paid";
  due_date: string;
};

type Payment = {
  id: string;
  due_id: string;
  payer_name: string;
  billing_month: string;
  amount: number;
  gateway_order_id: string;
  gateway_payment_id: string;
  payment_method: string | null;
  verified_at: string;
  unit_type: string;
};

type Status = "Paid" | "Pending" | "Partially Paid" | "Overdue";

function getStatus(d: Due): Status {
  if (d.payment_status === "paid" || Number(d.amount_paid) >= Number(d.amount_due)) return "Paid";
  const today = format(new Date(), "yyyy-MM-dd");
  if (d.due_date < today) return "Overdue";
  if (Number(d.amount_paid) > 0) return "Partially Paid";
  return "Pending";
}

const badge: Record<Status, string> = {
  Paid: "bg-emerald-50 text-emerald-700",
  Pending: "bg-amber-50 text-amber-700",
  "Partially Paid": "bg-sky-50 text-sky-700",
  Overdue: "bg-red-50 text-red-700",
};

const rs = (n: number) => "₹" + n.toLocaleString("en-IN");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const Razorpay: any;

async function errorText(error: unknown, fallback: string): Promise<string> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = (error as any)?.context;
    if (ctx && typeof ctx.json === "function") {
      const body = await ctx.json();
      if (body?.error) return body.error;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

function downloadReceipt(p: Payment, unitName: string) {
  const pdf = new jsPDF();
  pdf.setFontSize(20);
  pdf.text("FUN GANG - Payment Receipt", 20, 25);
  pdf.setFontSize(12);
  const lines = [
    ["Receipt for", unitName],
    ["Paid by", p.payer_name],
    ["Contribution month", p.billing_month],
    ["Amount paid", "Rs. " + Number(p.amount).toLocaleString("en-IN")],
    ["Payment method", p.payment_method || "-"],
    ["Payment date", new Date(p.verified_at).toLocaleString("en-IN")],
    ["Payment ID", p.gateway_payment_id],
    ["Order ID", p.gateway_order_id],
    ["Status", "Verified"],
  ];
  let y = 45;
  lines.forEach(([k, v]) => {
    pdf.text(k + ":", 20, y);
    pdf.text(String(v), 75, y);
    y += 10;
  });
  pdf.setFontSize(10);
  pdf.text("This receipt was generated after server-side payment verification.", 20, y + 10);
  pdf.save(`receipt-${p.billing_month}-${p.gateway_payment_id}.pdf`);
}

type DeleteTarget = { kind: "one"; due: Due } | { kind: "month" };

export default function Contributions() {
  const [month, setMonth] = useState(format(new Date(), "yyyy-MM"));
  const [dues, setDues] = useState<Due[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [statusFilter, setStatusFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // generate dues
  const [showForm, setShowForm] = useState(false);
  const [pin, setPin] = useState("");
  const [by, setBy] = useState(localStorage.getItem("fg_actor") || "");
  const [formError, setFormError] = useState("");
  const [generating, setGenerating] = useState(false);

  // delete
  const [delTarget, setDelTarget] = useState<DeleteTarget | null>(null);
  const [delPin, setDelPin] = useState("");
  const [delBy, setDelBy] = useState(localStorage.getItem("fg_actor") || "");
  const [delError, setDelError] = useState("");
  const [deleting, setDeleting] = useState(false);

  // pay now
  const [payDue, setPayDue] = useState<Due | null>(null);
  const [payer, setPayer] = useState(localStorage.getItem("fg_payer") || "");
  const [payError, setPayError] = useState("");
  const [paying, setPaying] = useState(false);
  const [confirm, setConfirm] = useState<{ payment: Payment; unitName: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [d, p] = await Promise.all([
      supabase.from("monthly_dues").select("*").eq("billing_month", month),
      supabase
        .from("payments")
        .select("*")
        .eq("billing_month", month)
        .eq("payment_status", "verified")
        .order("verified_at", { ascending: false }),
    ]);
    if (d.error) setError("Could not load dues: " + d.error.message);
    else setDues((d.data as Due[]) || []);
    setPayments((p.data as Payment[]) || []);
    setLoading(false);
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    if (!month) return setFormError("Pick a month first.");
    if (!by.trim()) return setFormError("Please enter your name.");
    if (!pin) return setFormError("Enter the admin PIN.");
    setGenerating(true);
    localStorage.setItem("fg_actor", by.trim());
    const { data, error } = await supabase.rpc("generate_dues", {
      p_pin: pin, p_month: month, p_by: by.trim(),
    });
    setGenerating(false);
    setPin("");
    if (error) return setFormError("Generate failed: " + error.message);
    if (!data?.ok) return setFormError(data?.error || "Generate failed.");
    setShowForm(false);
    setMsg(
      data.created === 0
        ? "All dues for this month already exist (or there are no families/bachelors). Nothing new created."
        : `Created ${data.created} new due(s) for ${month}.`
    );
    load();
  }

  function openDelete(t: DeleteTarget) {
    setDelTarget(t);
    setDelPin("");
    setDelError("");
  }

  async function confirmDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!delTarget) return;
    setDelError("");
    if (!delBy.trim()) return setDelError("Please enter your name.");
    if (!delPin) return setDelError("Enter the admin PIN.");
    setDeleting(true);
    localStorage.setItem("fg_actor", delBy.trim());
    const { data, error } =
      delTarget.kind === "one"
        ? await supabase.rpc("delete_due", { p_pin: delPin, p_id: delTarget.due.id, p_by: delBy.trim() })
        : await supabase.rpc("delete_unpaid_dues", { p_pin: delPin, p_month: month, p_by: delBy.trim() });
    setDeleting(false);
    setDelPin("");
    if (error) return setDelError("Delete failed: " + error.message);
    if (!data?.ok) return setDelError(data?.error || "Delete failed.");
    setDelTarget(null);
    setMsg(
      delTarget.kind === "one"
        ? "Due deleted. It is saved in the audit log."
        : `Deleted ${data.deleted} unpaid due(s) for ${month}. Saved in the audit log.`
    );
    load();
  }

  function openPay(d: Due) {
    setPayError("");
    setPayDue(d);
  }

  async function startPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payDue) return;
    setPayError("");
    if (!payer.trim()) return setPayError("Please enter your name.");
    if (typeof Razorpay === "undefined")
      return setPayError("Payment window could not load. Check your internet and refresh.");

    setPaying(true);
    localStorage.setItem("fg_payer", payer.trim());

    const { data: order, error: orderErr } = await supabase.functions.invoke("clever-handler", {
      body: { dueId: payDue.id, payerName: payer.trim() },
    });
    if (orderErr || !order?.orderId) {
      setPaying(false);
      return setPayError(await errorText(orderErr, "Could not start the payment. Try again."));
    }

    const unitName = payDue.unit_name;
    const rzp = new Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      order_id: order.orderId,
      name: "FUN GANG",
      description: `${unitName} - ${payDue.billing_month}`,
      prefill: { name: payer.trim() },
      theme: { color: "#14b8a6" },
      modal: {
        ondismiss: () => {
          setPaying(false);
          setPayError("Payment was not completed. You can try again.");
        },
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      handler: async (resp: any) => {
        const { error: verErr } = await supabase.functions.invoke("smooth-function", {
          body: {
            orderId: resp.razorpay_order_id,
            paymentId: resp.razorpay_payment_id,
            signature: resp.razorpay_signature,
          },
        });
        setPaying(false);
        if (verErr) {
          setPayError(
            (await errorText(verErr, "We could not verify the payment.")) +
              " If money was deducted, do not pay again. Tell the treasurer."
          );
          return;
        }
        const { data: row } = await supabase
          .from("payments")
          .select("*")
          .eq("gateway_payment_id", resp.razorpay_payment_id)
          .maybeSingle();
        setPayDue(null);
        if (row) setConfirm({ payment: row as Payment, unitName });
        setMsg("Payment verified and recorded.");
        load();
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rzp.on("payment.failed", (r: any) => {
      setPaying(false);
      setPayError((r?.error?.description || "Payment failed.") + " You can try again.");
    });
    rzp.open();
  }

  const rows = useMemo(
    () =>
      dues
        .map((d) => ({ ...d, status: getStatus(d) }))
        .filter((d) => statusFilter === "All" || d.status === statusFilter)
        .filter((d) => d.unit_name?.toLowerCase().includes(search.toLowerCase()))
        .sort((a, b) => a.unit_name.localeCompare(b.unit_name)),
    [dues, statusFilter, search]
  );

  const totalCollected = dues.reduce((s, d) => s + Number(d.amount_paid || 0), 0);
  const totalPending = dues.reduce(
    (s, d) => s + Math.max(Number(d.amount_due) - Number(d.amount_paid || 0), 0),
    0
  );
  const unpaidCount = dues.filter((d) => Number(d.amount_paid) === 0).length;

  const inputClass =
    "rounded-xl border border-slate-300 px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-teal-400";

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Monthly Contributions</h1>
        <div className="flex flex-wrap gap-3">
          {unpaidCount > 0 && (
            <button
              onClick={() => openDelete({ kind: "month" })}
              className="flex items-center gap-2 bg-red-50 hover:bg-red-100 text-red-600 font-semibold rounded-xl px-4 py-3"
            >
              <Trash2 size={20} /> Delete unpaid dues
            </button>
          )}
          <button
            onClick={() => { setFormError(""); setShowForm(true); }}
            className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-xl px-4 py-3"
          >
            <RefreshCw size={20} /> Generate Dues
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-6">
        <div className="bg-white rounded-2xl shadow-sm p-5">
          <p className="text-slate-500 text-sm">Total Collected</p>
          <p className="text-2xl font-bold text-teal-600">{rs(totalCollected)}</p>
        </div>
        <div className="bg-white rounded-2xl shadow-sm p-5">
          <p className="text-slate-500 text-sm">Total Pending</p>
          <p className="text-2xl font-bold text-orange-600">{rs(totalPending)}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputClass} />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
          {["All", "Paid", "Pending", "Partially Paid", "Overdue"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search family or bachelor"
            className={inputClass + " w-full pl-12"}
          />
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}
      {msg && <p className="text-sm text-teal-700 bg-teal-50 rounded-lg px-3 py-2 mb-4">{msg}</p>}

      {loading ? (
        <p className="text-slate-500">Loading...</p>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-2xl p-10 text-center text-slate-500">
          {dues.length === 0
            ? "No dues for this month. Click Generate Dues."
            : "No dues match your filter."}
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((d) => {
            const outstanding = Number(d.amount_due) - Number(d.amount_paid);
            const receipt = payments.find((p) => p.due_id === d.id);
            return (
              <div key={d.id} className="bg-white rounded-2xl shadow-sm p-4 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="font-bold text-slate-800">{d.unit_name}</p>
                  <p className="text-sm text-slate-500 capitalize">
                    {d.unit_type} · due {d.due_date}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="font-semibold text-slate-800">
                      {rs(Number(d.amount_paid))} / {rs(Number(d.amount_due))}
                    </p>
                    <span className={`inline-block text-xs font-semibold rounded-lg px-2 py-1 ${badge[d.status]}`}>
                      {d.status}
                    </span>
                  </div>
                  {outstanding > 0 ? (
                    <button
                      onClick={() => openPay(d)}
                      className="bg-teal-500 hover:bg-teal-600 text-white font-semibold rounded-xl px-5 py-3"
                    >
                      Pay {rs(outstanding)}
                    </button>
                  ) : (
                    receipt && (
                      <button
                        onClick={() => downloadReceipt(receipt, d.unit_name)}
                        className="flex items-center gap-1 bg-slate-100 text-slate-700 font-medium rounded-xl px-4 py-3"
                      >
                        <Download size={18} /> Receipt
                      </button>
                    )
                  )}
                  {Number(d.amount_paid) === 0 && (
                    <button
                      onClick={() => openDelete({ kind: "one", due: d })}
                      className="p-3 rounded-xl bg-red-50 text-red-600"
                      aria-label="Delete due"
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Generate dues */}
      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={generate}
            className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-6 space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">Generate dues for {month}</h2>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close">
                <X size={24} />
              </button>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Your name</label>
              <input className={inputClass + " w-full"} value={by} onChange={(e) => setBy(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
              <input
                type="password"
                className={inputClass + " w-full"}
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            {formError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{formError}</p>}
            <button
              type="submit"
              disabled={generating}
              className="w-full rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {generating ? "Generating..." : "Generate"}
            </button>
          </form>
        </div>
      )}

      {/* Delete */}
      {delTarget && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={confirmDelete}
            className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-6 space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">
                {delTarget.kind === "one" ? "Delete this due?" : `Delete unpaid dues for ${month}?`}
              </h2>
              <button type="button" onClick={() => setDelTarget(null)} aria-label="Close">
                <X size={24} />
              </button>
            </div>
            <div className="bg-red-50 rounded-xl p-4">
              {delTarget.kind === "one" ? (
                <>
                  <p className="font-semibold text-slate-800">{delTarget.due.unit_name}</p>
                  <p className="text-sm text-slate-600">Month: {delTarget.due.billing_month}</p>
                  <p className="text-xl font-bold text-red-600 mt-1">{rs(Number(delTarget.due.amount_due))}</p>
                </>
              ) : (
                <p className="text-slate-700">
                  This deletes <b>{unpaidCount}</b> unpaid due(s) for {month}. Dues that already have a payment are kept.
                </p>
              )}
              <p className="text-xs text-slate-500 mt-2">This cannot be undone. A note is kept in the audit log.</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Your name</label>
              <input className={inputClass + " w-full"} value={delBy} onChange={(e) => setDelBy(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Admin PIN</label>
              <input
                type="password"
                className={inputClass + " w-full"}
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
              {deleting ? "Deleting..." : "Delete"}
            </button>
          </form>
        </div>
      )}

      {/* Pay now */}
      {payDue && (
        <div className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50">
          <form
            onSubmit={startPayment}
            className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-6 space-y-4"
          >
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-800">Pay contribution</h2>
              <button type="button" onClick={() => setPayDue(null)} aria-label="Close">
                <X size={24} />
              </button>
            </div>
            <div className="bg-slate-50 rounded-xl p-4">
              <p className="font-semibold text-slate-800">{payDue.unit_name}</p>
              <p className="text-sm text-slate-500">Month: {payDue.billing_month}</p>
              <p className="text-2xl font-bold text-teal-600 mt-1">
                {rs(Number(payDue.amount_due) - Number(payDue.amount_paid))}
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Your name (who is paying)</label>
              <input className={inputClass + " w-full"} value={payer} onChange={(e) => setPayer(e.target.value)} />
            </div>
            {payError && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{payError}</p>}
            <button
              type="submit"
              disabled={paying}
              className="w-full rounded-xl bg-teal-500 hover:bg-teal-600 text-white font-semibold py-3 text-lg disabled:opacity-60"
            >
              {paying ? "Processing..." : "Pay Now"}
            </button>
          </form>
        </div>
      )}

      {/* Confirmation */}
      {confirm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-8 text-center space-y-3">
            <CheckCircle2 className="mx-auto text-emerald-500" size={64} />
            <h2 className="text-2xl font-bold text-slate-800">Payment successful</h2>
            <p className="text-slate-600">
              {rs(Number(confirm.payment.amount))} received for {confirm.unitName} ({confirm.payment.billing_month}).
            </p>
            <p className="text-xs text-slate-400 break-all">Payment ID: {confirm.payment.gateway_payment_id}</p>
            <button
              onClick={() => downloadReceipt(confirm.payment, confirm.unitName)}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-teal-500 hover:bg-teal-600 text-white font-semibold py-3"
            >
              <Download size={20} /> Download receipt
            </button>
            <button
              onClick={() => setConfirm(null)}
              className="w-full rounded-xl bg-slate-100 text-slate-700 font-semibold py-3"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}