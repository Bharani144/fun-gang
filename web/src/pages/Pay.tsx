import { useCallback, useEffect, useMemo, useState } from "react";
import { format, parse } from "date-fns";
import { jsPDF } from "jspdf";
import { CheckCircle2, Download } from "lucide-react";
import { supabase } from "../lib/supabase";

type Unit = { key: string; type: "family" | "bachelor"; id: string; name: string };

type Due = {
  id: string;
  unit_name: string;
  billing_month: string;
  amount_due: number;
  amount_paid: number;
  due_date: string;
};

type Payment = {
  id: string;
  payer_name: string;
  billing_month: string;
  amount: number;
  gateway_order_id: string;
  gateway_payment_id: string;
  payment_method: string | null;
  verified_at: string;
};

const rs = (n: number) => "₹" + n.toLocaleString("en-IN");
const monthLabel = (m: string) => format(parse(m, "yyyy-MM", new Date()), "MMMM yyyy");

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

export default function Pay() {
  const [units, setUnits] = useState<Unit[]>([]);
  const [unpaidKeys, setUnpaidKeys] = useState<Set<string>>(new Set());
  const [unitKey, setUnitKey] = useState(localStorage.getItem("fg_unit") || "");
  const [dues, setDues] = useState<Due[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<{ payment: Payment; unitName: string } | null>(null);

  // Works out which families/bachelors still owe money
  const refreshUnpaid = useCallback(async () => {
    const { data, error: dueErr } = await supabase
      .from("monthly_dues")
      .select("unit_type, unit_id, amount_due, amount_paid");
    const set = new Set<string>();
    if (dueErr) return set;
    (data || []).forEach((r) => {
      if (Number(r.amount_due) - Number(r.amount_paid) > 0) {
        set.add(`${r.unit_type}:${r.unit_id}`);
      }
    });
    setUnpaidKeys(set);
    return set;
  }, []);

  // Load names (and make sure this month's dues exist)
  useEffect(() => {
    let active = true;
    (async () => {
      await supabase.rpc("ensure_current_month_dues");
      const [f, b] = await Promise.all([
        supabase.from("families").select("id, family_name").order("family_name"),
        supabase.from("bachelors").select("id, bachelor_name").order("bachelor_name"),
      ]);
      if (!active) return;
      if (f.error || b.error) {
        setError("Could not load names: " + (f.error?.message || b.error?.message));
        setLoading(false);
        return;
      }
      const list: Unit[] = [
        ...(f.data || []).map((x) => ({
          key: `family:${x.id}`, type: "family" as const, id: x.id as string, name: x.family_name as string,
        })),
        ...(b.data || []).map((x) => ({
          key: `bachelor:${x.id}`, type: "bachelor" as const, id: x.id as string, name: x.bachelor_name as string,
        })),
      ];
      setUnits(list);

      const unpaid = await refreshUnpaid();
      if (!active) return;

      // A saved selection that has already paid is cleared
      const saved = localStorage.getItem("fg_unit");
      if (saved && !unpaid.has(saved)) {
        setUnitKey("");
        localStorage.removeItem("fg_unit");
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshUnpaid]);

  const unit = useMemo(() => units.find((u) => u.key === unitKey) || null, [units, unitKey]);

  // Only unpaid units are listed. The current selection stays so the
  // dropdown doesn't go blank while the payment popup is still open.
  const visibleUnits = useMemo(
    () => units.filter((u) => unpaidKeys.has(u.key) || u.key === unitKey),
    [units, unpaidKeys, unitKey]
  );

  const loadUnit = useCallback(async () => {
    if (!unit) {
      setDues([]);
      setPayments([]);
      return;
    }
    const [d, p] = await Promise.all([
      supabase
        .from("monthly_dues")
        .select("*")
        .eq("unit_type", unit.type)
        .eq("unit_id", unit.id)
        .order("billing_month"),
      supabase
        .from("payments")
        .select("*")
        .eq("unit_type", unit.type)
        .eq("unit_id", unit.id)
        .eq("payment_status", "verified")
        .order("verified_at", { ascending: false })
        .limit(5),
    ]);
    if (d.error) setError("Could not load your dues: " + d.error.message);
    else
      setDues(
        ((d.data as Due[]) || [])
          .map((x) => ({ ...x, amount_due: Number(x.amount_due), amount_paid: Number(x.amount_paid) }))
          .filter((x) => x.amount_due - x.amount_paid > 0)
      );
    setPayments(((p.data as Payment[]) || []).map((x) => ({ ...x, amount: Number(x.amount) })));
  }, [unit]);

  useEffect(() => {
    loadUnit();
  }, [loadUnit]);

  function choose(key: string) {
    setUnitKey(key);
    setError("");
    if (key) localStorage.setItem("fg_unit", key);
    else localStorage.removeItem("fg_unit");
  }

  async function pay() {
    if (!unit || dues.length === 0) return;
    const due = dues[0];
    setError("");
    if (typeof Razorpay === "undefined") {
      return setError("Payment window could not load. Check your internet and refresh.");
    }
    setPaying(true);

    const { data: order, error: orderErr } = await supabase.functions.invoke("clever-handler", {
      body: { dueId: due.id, payerName: unit.name },
    });
    if (orderErr || !order?.orderId) {
      setPaying(false);
      return setError(await errorText(orderErr, "Could not start the payment. Try again."));
    }

    const rzp = new Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      order_id: order.orderId,
      name: "FUN GANG",
      description: `${unit.name} - ${due.billing_month}`,
      prefill: { name: unit.name },
      theme: { color: "#14b8a6" },
      modal: {
        ondismiss: () => {
          setPaying(false);
          setError("Payment was not completed. You can try again.");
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
          setError(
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
        if (row) setConfirm({ payment: { ...row, amount: Number(row.amount) } as Payment, unitName: unit.name });
        loadUnit();
        refreshUnpaid();
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rzp.on("payment.failed", (r: any) => {
      setPaying(false);
      setError((r?.error?.description || "Payment failed.") + " You can try again.");
    });
    rzp.open();
  }

  const today = format(new Date(), "yyyy-MM-dd");
  const totalOwed = dues.reduce((s, d) => s + (d.amount_due - d.amount_paid), 0);
  const first = dues[0];
  const firstOutstanding = first ? first.amount_due - first.amount_paid : 0;

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">Pay my contribution</h1>
      <p className="text-slate-500 mb-5">Choose your name, then tap Pay.</p>

      {loading ? (
        <p className="text-slate-500">Loading...</p>
      ) : units.length === 0 ? (
        <div className="bg-white rounded-2xl p-8 text-center text-slate-500">
          No families or bachelors have been added yet.
        </div>
      ) : (
        <>
          {visibleUnits.length === 0 ? (
            <div className="bg-emerald-50 rounded-2xl p-4 mb-5 text-center text-emerald-700 font-medium">
              Everyone is paid up 🎉
            </div>
          ) : (
            <>
              <label className="block text-sm font-medium text-slate-700 mb-1">I am paying for</label>
              <select
                value={unitKey}
                onChange={(e) => choose(e.target.value)}
                className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-4 text-lg mb-5 focus:outline-none focus:ring-2 focus:ring-teal-400"
              >
                <option value="">Select your name</option>
                <optgroup label="Families">
                  {visibleUnits.filter((u) => u.type === "family").map((u) => (
                    <option key={u.key} value={u.key}>{u.name}</option>
                  ))}
                </optgroup>
                <optgroup label="Bachelors">
                  {visibleUnits.filter((u) => u.type === "bachelor").map((u) => (
                    <option key={u.key} value={u.key}>{u.name}</option>
                  ))}
                </optgroup>
              </select>
            </>
          )}

          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}

          {unit && dues.length > 0 && first && (
            <div className="bg-white rounded-3xl shadow-sm p-6 mb-5">
              <p className="text-slate-500 text-sm">{unit.name} owes</p>
              <p className="text-4xl font-extrabold text-slate-800 mb-3">{rs(totalOwed)}</p>
              <div className="space-y-2 mb-5">
                {dues.map((d) => (
                  <div key={d.id} className="flex justify-between text-sm">
                    <span className="text-slate-700">{monthLabel(d.billing_month)}</span>
                    <span className={d.due_date < today ? "text-red-600 font-medium" : "text-slate-500"}>
                      {rs(d.amount_due - d.amount_paid)} · {d.due_date < today ? "overdue" : "due " + d.due_date}
                    </span>
                  </div>
                ))}
              </div>
              <button
                onClick={pay}
                disabled={paying}
                className="w-full rounded-2xl bg-teal-500 hover:bg-teal-600 text-white font-bold text-xl py-5 disabled:opacity-60"
              >
                {paying ? "Please wait..." : `Pay ${rs(firstOutstanding)} for ${monthLabel(first.billing_month)}`}
              </button>
              {dues.length > 1 && (
                <p className="text-xs text-slate-400 mt-3 text-center">
                  Pay the oldest month first. The next month appears after this payment.
                </p>
              )}
            </div>
          )}

          {unit && dues.length === 0 && (
            <div className="bg-emerald-50 rounded-3xl p-6 mb-5 text-center">
              <CheckCircle2 className="mx-auto text-emerald-500 mb-2" size={48} />
              <p className="text-lg font-bold text-emerald-700">All paid up</p>
              <p className="text-sm text-emerald-700">{unit.name} has nothing pending right now.</p>
            </div>
          )}

          {unit && payments.length > 0 && (
            <>
              <h2 className="font-semibold text-slate-700 mb-2">My recent payments</h2>
              <div className="space-y-2">
                {payments.map((p) => (
                  <div key={p.id} className="bg-white rounded-2xl shadow-sm p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-800">{monthLabel(p.billing_month)}</p>
                      <p className="text-sm text-slate-500">
                        {rs(p.amount)} · {new Date(p.verified_at).toLocaleDateString("en-IN")}
                      </p>
                    </div>
                    <button
                      onClick={() => downloadReceipt(p, unit.name)}
                      className="flex items-center gap-1 bg-slate-100 text-slate-700 font-medium rounded-xl px-4 py-3"
                    >
                      <Download size={18} /> Receipt
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {confirm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-8 text-center space-y-3">
            <CheckCircle2 className="mx-auto text-emerald-500" size={64} />
            <h2 className="text-2xl font-bold text-slate-800">Payment successful</h2>
            <p className="text-slate-600">
              {rs(confirm.payment.amount)} received for {confirm.unitName} ({monthLabel(confirm.payment.billing_month)}).
            </p>
            <p className="text-xs text-slate-400 break-all">Payment ID: {confirm.payment.gateway_payment_id}</p>
            <button
              onClick={() => downloadReceipt(confirm.payment, confirm.unitName)}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-teal-500 hover:bg-teal-600 text-white font-semibold py-3"
            >
              <Download size={20} /> Download receipt
            </button>
            <button
              onClick={() => {
                setConfirm(null);
                // If this person is now fully paid, clear the selection so they leave the list
                if (!unpaidKeys.has(unitKey)) choose("");
              }}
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