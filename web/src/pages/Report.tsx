import { useCallback, useEffect, useMemo, useState } from "react";
import { differenceInCalendarDays, format, parse, parseISO } from "date-fns";
import { jsPDF } from "jspdf";
import * as AutoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import { FileSpreadsheet, FileText, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";

// ---------- types ----------
type Family = { id: string; family_name: string; contact_mobile: string; children_names: string[] | null; monthly_contribution: number };
type Bachelor = { id: string; bachelor_name: string; contact_mobile: string; monthly_contribution: number };
type Due = {
  id: string; unit_type: "family" | "bachelor"; unit_id: string; unit_name: string; billing_month: string;
  amount_due: number; amount_paid: number; payment_status: string; due_date: string;
};
type Payment = {
  id: string; due_id: string | null; payer_name: string; unit_type: string; unit_id: string; billing_month: string;
  amount: number; gateway_payment_id: string | null; payment_method: string | null; verified_at: string | null;
};
type Tx = {
  id: string; transaction_type: string; category: string; description: string; amount: number;
  transaction_date: string; created_by: string; created_at: string;
};
type Trip = { id: string; trip_name: string; destination: string; start_date: string; end_date: string; estimated_budget: number };
type TripExp = { id: string; trip_id: string; category: string; description: string; amount: number; expense_date: string; created_by: string };
type Data = { families: Family[]; bachelors: Bachelor[]; dues: Due[]; payments: Payment[]; txs: Tx[]; trips: Trip[]; exps: TripExp[] };

type Cell = string | number;
type Col = { h: string; money?: boolean };
type Section = { heading?: string; cols: Col[]; rows: Cell[][]; totals?: Cell[] };
type Report = { id: string; title: string; subtitle: string; sections: Section[] };

// ---------- helpers ----------
const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
const rs = (x: number) => (x < 0 ? "-" : "") + "₹" + Math.abs(x).toLocaleString("en-IN");
const pdfRs = (x: number) => (x < 0 ? "-" : "") + "Rs. " + Math.abs(x).toLocaleString("en-IN");
const monthName = (m: string) => format(parse(m, "yyyy-MM", new Date()), "MMMM yyyy");
const pending = (d: { amount_due: number; amount_paid: number }) => Math.max(d.amount_due - d.amount_paid, 0);

const typeLabel: Record<string, string> = {
  opening: "Opening balance", income: "Other income", expense: "Other expense",
  contribution: "Contribution", trip_expense: "Trip expense", refund: "Refund",
};
const isIn = (t: string) => t === "opening" || t === "income" || t === "contribution";

function statusOf(d: Due, today: string) {
  if (d.payment_status === "paid" || d.amount_paid >= d.amount_due) return "Paid";
  if (d.due_date < today) return "Overdue";
  if (d.amount_paid > 0) return "Partially paid";
  return "Pending";
}

// Reads every row (the database returns at most 1000 rows per request)
async function fetchAll<T>(table: string, verifiedOnly = false): Promise<T[]> {
  const out: T[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let base = supabase.from(table).select("*");
    if (verifiedOnly) base = base.eq("payment_status", "verified");
    const { data, error } = await base
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + size - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data as unknown as T[]) || [];
    out.push(...rows);
    if (rows.length < size) break;
  }
  return out;
}

// ---------- build all reports ----------
function build(data: Data, year: string, month: string): Report[] {
  const today = format(new Date(), "yyyy-MM-dd");
  const { families, bachelors, dues, payments, txs, trips, exps } = data;

  const sumTx = (t: string, list: Tx[] = txs) =>
    sum(list.filter((x) => x.transaction_type === t), (x) => x.amount);
  const opening = sumTx("opening");
  const contrib = sumTx("contribution");
  const income = sumTx("income");
  const tripExp = sumTx("trip_expense");
  const otherExp = sumTx("expense");
  const refunds = sumTx("refund");
  const balance = opening + contrib + income - tripExp - otherExp - refunds;

  // Summary
  const totalMembers = sum(families, (f) => 2 + (f.children_names?.length || 0)) + bachelors.length;
  const summary: Report = {
    id: "summary",
    title: "Summary",
    subtitle: `Key figures as on ${format(new Date(), "dd MMM yyyy")} (collected figure is for ${year})`,
    sections: [
      {
        heading: "Money",
        cols: [{ h: "Item" }, { h: "Amount", money: true }],
        rows: [
          ["Available fund balance", balance],
          ["Total verified contributions (all time)", contrib],
          [`Collected in ${year}`, sum(dues.filter((d) => d.billing_month.startsWith(year)), (d) => d.amount_paid)],
          ["Total pending (all time)", sum(dues, pending)],
          ["Total trip expenses (all time)", tripExp],
          ["Upcoming trip budget", sum(trips.filter((t) => t.end_date >= today), (t) => t.estimated_budget)],
        ],
      },
      {
        heading: "Group",
        cols: [{ h: "Item" }, { h: "Count" }],
        rows: [
          ["Families", families.length],
          ["Bachelors", bachelors.length],
          ["Total members", totalMembers],
          ["Overdue dues", dues.filter((d) => d.amount_paid < d.amount_due && d.due_date < today).length],
          ["Trips planned", trips.length],
        ],
      },
    ],
  };

  // Monthly collection
  const md = dues
    .filter((d) => d.billing_month === month)
    .sort((a, b) => b.unit_type.localeCompare(a.unit_type) || a.unit_name.localeCompare(b.unit_name));
  const monthly: Report = {
    id: "monthly",
    title: "Monthly Collection",
    subtitle: `Month: ${monthName(month)}`,
    sections: [
      {
        cols: [{ h: "#" }, { h: "Name" }, { h: "Type" }, { h: "Due date" }, { h: "Amount due", money: true }, { h: "Paid", money: true }, { h: "Pending", money: true }, { h: "Status" }],
        rows: md.map((d, i) => [i + 1, d.unit_name, d.unit_type === "family" ? "Family" : "Bachelor", d.due_date, d.amount_due, d.amount_paid, pending(d), statusOf(d, today)]),
        totals: ["", "Total", "", "", sum(md, (d) => d.amount_due), sum(md, (d) => d.amount_paid), sum(md, pending), ""],
      },
    ],
  };

  // Family-wise / Bachelor-wise
  const unitReport = (kind: "family" | "bachelor"): Report => {
    const label = kind === "family" ? "Family" : "Bachelor";
    const yd = dues.filter((d) => d.unit_type === kind && d.billing_month.startsWith(year));
    const people = new Map<string, { name: string; mobile: string }>();
    (kind === "family"
      ? families.map((f) => ({ id: f.id, name: f.family_name, mobile: f.contact_mobile }))
      : bachelors.map((b) => ({ id: b.id, name: b.bachelor_name, mobile: b.contact_mobile }))
    ).forEach((p) => people.set(p.id, { name: p.name, mobile: p.mobile }));
    yd.forEach((d) => {
      if (!people.has(d.unit_id)) people.set(d.unit_id, { name: d.unit_name + " (removed)", mobile: "-" });
    });
    const rows = [...people.entries()]
      .sort((a, b) => a[1].name.localeCompare(b[1].name))
      .map(([id, p], i) => {
        const mine = yd.filter((d) => d.unit_id === id);
        const paidMonths = mine.filter((d) => d.amount_paid >= d.amount_due).length;
        return [i + 1, p.name, p.mobile, `${paidMonths} / ${mine.length}`, sum(mine, (d) => d.amount_due), sum(mine, (d) => d.amount_paid), sum(mine, pending)] as Cell[];
      });
    return {
      id: kind,
      title: `${label}-wise Contributions`,
      subtitle: `Year: ${year}`,
      sections: [
        {
          cols: [{ h: "#" }, { h: label }, { h: "Mobile" }, { h: "Months paid" }, { h: "Total due", money: true }, { h: "Total paid", money: true }, { h: "Pending", money: true }],
          rows,
          totals: ["", "Total", "", "", sum(yd, (d) => d.amount_due), sum(yd, (d) => d.amount_paid), sum(yd, pending)],
        },
      ],
    };
  };

  // Pending payments (all months)
  const pd = dues
    .filter((d) => d.amount_due - d.amount_paid > 0)
    .sort((a, b) => a.billing_month.localeCompare(b.billing_month) || a.unit_name.localeCompare(b.unit_name));
  const pendingReport: Report = {
    id: "pending",
    title: "Pending Payments",
    subtitle: `All unpaid dues, as on ${format(new Date(), "dd MMM yyyy")}`,
    sections: [
      {
        cols: [{ h: "#" }, { h: "Name" }, { h: "Type" }, { h: "Month" }, { h: "Due date" }, { h: "Days overdue" }, { h: "Amount due", money: true }, { h: "Paid", money: true }, { h: "Pending", money: true }],
        rows: pd.map((d, i) => [
          i + 1, d.unit_name, d.unit_type === "family" ? "Family" : "Bachelor", monthName(d.billing_month), d.due_date,
          Math.max(0, differenceInCalendarDays(new Date(), parseISO(d.due_date))), d.amount_due, d.amount_paid, pending(d),
        ]),
        totals: ["", "Total", "", "", "", "", sum(pd, (d) => d.amount_due), sum(pd, (d) => d.amount_paid), sum(pd, pending)],
      },
    ],
  };

  // Annual collection
  const annualRows = Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, "0")}`;
    const m = dues.filter((d) => d.billing_month === key);
    const due = sum(m, (d) => d.amount_due);
    const paid = sum(m, (d) => d.amount_paid);
    return [format(new Date(Number(year), i, 1), "MMMM"), m.length, due, paid, sum(m, pending), due ? Math.round((paid / due) * 100) + "%" : "-"] as Cell[];
  });
  const yDues = dues.filter((d) => d.billing_month.startsWith(year));
  const yDue = sum(yDues, (d) => d.amount_due);
  const yPaid = sum(yDues, (d) => d.amount_paid);
  const annual: Report = {
    id: "annual",
    title: "Annual Collection",
    subtitle: `Year: ${year}`,
    sections: [
      {
        cols: [{ h: "Month" }, { h: "Dues raised" }, { h: "Amount due", money: true }, { h: "Collected", money: true }, { h: "Pending", money: true }, { h: "Collection rate" }],
        rows: annualRows,
        totals: ["Total", yDues.length, yDue, yPaid, sum(yDues, pending), yDue ? Math.round((yPaid / yDue) * 100) + "%" : "-"],
      },
    ],
  };

  // Trip expenses
  const tripName = new Map(trips.map((t) => [t.id, t.trip_name]));
  const spentBy = new Map<string, number>();
  exps.forEach((e) => spentBy.set(e.trip_id, (spentBy.get(e.trip_id) || 0) + e.amount));
  const sortedTrips = [...trips].sort((a, b) => b.start_date.localeCompare(a.start_date));
  const totalSpent = sum(exps, (e) => e.amount);
  const byCat = new Map<string, number>();
  exps.forEach((e) => byCat.set(e.category, (byCat.get(e.category) || 0) + e.amount));
  const tripReport: Report = {
    id: "trips",
    title: "Trip Expenses",
    subtitle: "All trips and events",
    sections: [
      {
        heading: "Trip summary",
        cols: [{ h: "#" }, { h: "Trip" }, { h: "Destination" }, { h: "Dates" }, { h: "Budget", money: true }, { h: "Spent", money: true }, { h: "Remaining", money: true }, { h: "Status" }],
        rows: sortedTrips.map((t, i) => {
          const spent = spentBy.get(t.id) || 0;
          const status = t.start_date > today ? "Upcoming" : t.end_date >= today ? "Ongoing" : "Completed";
          return [i + 1, t.trip_name, t.destination, `${t.start_date} to ${t.end_date}`, t.estimated_budget, spent, t.estimated_budget - spent, status];
        }),
        totals: ["", "Total", "", "", sum(trips, (t) => t.estimated_budget), totalSpent, sum(trips, (t) => t.estimated_budget) - totalSpent, ""],
      },
      {
        heading: "Spending by category",
        cols: [{ h: "Category" }, { h: "Amount", money: true }, { h: "Share" }],
        rows: [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => [c, v, totalSpent ? Math.round((v / totalSpent) * 100) + "%" : "-"]),
        totals: ["Total", totalSpent, ""],
      },
      {
        heading: "Expense details",
        cols: [{ h: "#" }, { h: "Date" }, { h: "Trip" }, { h: "Category" }, { h: "Description" }, { h: "Amount", money: true }, { h: "Recorded by" }],
        rows: [...exps]
          .sort((a, b) => b.expense_date.localeCompare(a.expense_date))
          .map((e, i) => [i + 1, e.expense_date, tripName.get(e.trip_id) || "-", e.category, e.description, e.amount, e.created_by]),
        totals: ["", "", "", "", "Total", totalSpent, ""],
      },
    ],
  };

  // Income & expenditure (year)
  const yt = txs.filter((t) => t.transaction_date.startsWith(year));
  const group = (type: string) => {
    const m = new Map<string, number>();
    yt.filter((t) => t.transaction_type === type).forEach((t) => m.set(t.category, (m.get(t.category) || 0) + t.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const yContrib = sumTx("contribution", yt);
  const incRows: Cell[][] = [["Monthly contributions (verified)", yContrib], ...group("income").map(([c, v]) => ["Other income - " + c, v] as Cell[])];
  const expRows: Cell[][] = [
    ...group("trip_expense").map(([c, v]) => ["Trip expenses - " + c, v] as Cell[]),
    ...group("expense").map(([c, v]) => ["Other expenses - " + c, v] as Cell[]),
  ];
  const yRefunds = sumTx("refund", yt);
  if (yRefunds > 0) expRows.push(["Refunds paid", yRefunds]);
  const totalInc = sum(incRows, (r) => Number(r[1]));
  const totalExp = sum(expRows, (r) => Number(r[1]));
  const ie: Report = {
    id: "ie",
    title: "Income & Expenditure",
    subtitle: `Year: ${year} (the opening balance is not counted as income)`,
    sections: [
      { heading: "Income", cols: [{ h: "Head" }, { h: "Amount", money: true }], rows: incRows, totals: ["Total income", totalInc] },
      { heading: "Expenditure", cols: [{ h: "Head" }, { h: "Amount", money: true }], rows: expRows, totals: ["Total expenditure", totalExp] },
      {
        heading: "Result",
        cols: [{ h: "Item" }, { h: "Amount", money: true }],
        rows: [["Total income", totalInc], ["Total expenditure", totalExp]],
        totals: ["Surplus / (Deficit)", totalInc - totalExp],
      },
    ],
  };

  // Fund balance (all time)
  let run = 0;
  const ledger = [...txs].sort(
    (a, b) => a.transaction_date.localeCompare(b.transaction_date) || a.created_at.localeCompare(b.created_at)
  );
  const ledgerRows: Cell[][] = ledger.map((t, i) => {
    const inn = isIn(t.transaction_type);
    run += inn ? t.amount : -t.amount;
    return [i + 1, t.transaction_date, typeLabel[t.transaction_type] ?? t.transaction_type, t.category, t.description, t.created_by, inn ? t.amount : "", inn ? "" : t.amount, run];
  });
  const fund: Report = {
    id: "fund",
    title: "Fund Balance",
    subtitle: `All time, as on ${format(new Date(), "dd MMM yyyy")}`,
    sections: [
      {
        heading: "Balance calculation",
        cols: [{ h: "Item" }, { h: "Amount", money: true }],
        rows: [
          ["Opening balance", opening],
          ["Add: Verified contributions", contrib],
          ["Add: Other income", income],
          ["Less: Trip expenses", tripExp],
          ["Less: Other expenses", otherExp],
          ["Less: Refunds paid", refunds],
        ],
        totals: ["Available fund balance", balance],
      },
      {
        heading: "Ledger (every record, oldest first)",
        cols: [{ h: "#" }, { h: "Date" }, { h: "Type" }, { h: "Category" }, { h: "Description" }, { h: "Recorded by" }, { h: "Money in", money: true }, { h: "Money out", money: true }, { h: "Balance", money: true }],
        rows: ledgerRows,
        totals: ["", "", "", "", "", "Total", opening + contrib + income, tripExp + otherExp + refunds, balance],
      },
    ],
  };

  // Payment transactions (year)
  const dueById = new Map(dues.map((d) => [d.id, d]));
  const yp = payments
    .filter((p) => p.verified_at && format(parseISO(p.verified_at), "yyyy") === year)
    .sort((a, b) => (b.verified_at || "").localeCompare(a.verified_at || ""));
  const payReport: Report = {
    id: "payments",
    title: "Payment Transactions",
    subtitle: `Verified online payments in ${year}`,
    sections: [
      {
        cols: [{ h: "#" }, { h: "Date & time" }, { h: "Paid by" }, { h: "For" }, { h: "Month" }, { h: "Amount", money: true }, { h: "Method" }, { h: "Payment ID" }],
        rows: yp.map((p, i) => [
          i + 1, format(parseISO(p.verified_at as string), "dd MMM yyyy, hh:mm a"), p.payer_name,
          dueById.get(p.due_id || "")?.unit_name || p.payer_name, monthName(p.billing_month), p.amount,
          p.payment_method || "-", p.gateway_payment_id || "-",
        ]),
        totals: ["", "", "", "", "Total", sum(yp, (p) => p.amount), "", ""],
      },
    ],
  };

  return [summary, monthly, unitReport("family"), unitReport("bachelor"), pendingReport, annual, tripReport, ie, fund, payReport];
}

// ---------- downloads ----------
const showCell = (v: Cell, col: Col, pdf: boolean) =>
  typeof v === "number" && col.money ? (pdf ? pdfRs(v) : rs(v)) : String(v);

function exportPdf(list: Report[], fileName: string) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const autoTable = ((AutoTable as any).autoTable ?? (AutoTable as any).default) as (d: jsPDF, o: object) => void;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const stamp = "Generated " + format(new Date(), "dd MMM yyyy, hh:mm a");

  list.forEach((r, idx) => {
    if (idx > 0) doc.addPage();
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(18);
    doc.text("FUN GANG - " + r.title, 40, 45);
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(r.subtitle, 40, 62);
    doc.text(stamp, pageW - 40, 45, { align: "right" });
    let y = 85;

    r.sections.forEach((s) => {
      if (y > pageH - 120) {
        doc.addPage();
        y = 45;
      }
      if (s.heading) {
        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);
        doc.text(s.heading, 40, y);
        y += 8;
      }
      if (s.rows.length === 0) {
        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        doc.text("No records.", 40, y + 14);
        y += 34;
        return;
      }
      const columnStyles: Record<number, { halign: string }> = {};
      s.cols.forEach((c, i) => {
        if (c.money) columnStyles[i] = { halign: "right" };
      });
      autoTable(doc, {
        startY: y,
        head: [s.cols.map((c) => c.h)],
        body: s.rows.map((row) => row.map((v, i) => showCell(v, s.cols[i], true))),
        foot: s.totals ? [s.totals.map((v, i) => showCell(v, s.cols[i], true))] : undefined,
        showFoot: "lastPage",
        theme: "striped",
        styles: { fontSize: 9, cellPadding: 4 },
        headStyles: { fillColor: [20, 184, 166], textColor: 255 },
        footStyles: { fillColor: [226, 232, 240], textColor: 15, fontStyle: "bold" },
        columnStyles,
        margin: { left: 40, right: 40, bottom: 40 },
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      y = ((doc as any).lastAutoTable?.finalY ?? y + 120) + 26;
    });
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(`Page ${i} of ${pages}`, pageW / 2, pageH - 18, { align: "center" });
  }
  doc.save(fileName + ".pdf");
}

function exportExcel(list: Report[], fileName: string) {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();

  list.forEach((r, idx) => {
    const aoa: Cell[][] = [["FUN GANG - " + r.title], [r.subtitle], []];
    const money: [number, number][] = [];
    const markMoney = (row: Cell[], cols: Col[], rowIndex: number) =>
      row.forEach((v, ci) => {
        if (cols[ci]?.money && typeof v === "number") money.push([rowIndex, ci]);
      });

    r.sections.forEach((s) => {
      if (s.heading) aoa.push([s.heading]);
      aoa.push(s.cols.map((c) => c.h));
      if (s.rows.length === 0) aoa.push(["No records"]);
      s.rows.forEach((row) => {
        markMoney(row, s.cols, aoa.length);
        aoa.push(row);
      });
      if (s.totals && s.rows.length > 0) {
        markMoney(s.totals, s.cols, aoa.length);
        aoa.push(s.totals);
      }
      aoa.push([]);
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    money.forEach(([rr, cc]) => {
      const cell = ws[XLSX.utils.encode_cell({ r: rr, c: cc })];
      if (cell) cell.z = "#,##0";
    });
    const widths: number[] = [];
    aoa.forEach((row, ri) => {
      if (ri < 3 || row.length < 2) return;
      row.forEach((v, ci) => {
        widths[ci] = Math.min(50, Math.max(widths[ci] || 8, String(v).length + 2));
      });
    });
    ws["!cols"] = widths.map((w) => ({ wch: w }));

    let name = r.title.replace(/[\\/?*[\]:]/g, "").slice(0, 31);
    if (used.has(name)) name = name.slice(0, 28) + "-" + (idx + 1);
    used.add(name);
    XLSX.utils.book_append_sheet(wb, ws, name);
  });

  XLSX.writeFile(wb, fileName + ".xlsx");
}

// ---------- page ----------
function SectionTable({ s }: { s: Section }) {
  return (
    <div className="mb-6">
      {s.heading && <h3 className="font-semibold text-slate-700 mb-2">{s.heading}</h3>}
      {s.rows.length === 0 ? (
        <p className="text-slate-500 text-sm bg-white rounded-2xl p-4">No records.</p>
      ) : (
        <div className="overflow-x-auto bg-white rounded-2xl shadow-sm">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-600">
                {s.cols.map((c, i) => (
                  <th key={i} className={`px-3 py-2 font-semibold whitespace-nowrap ${c.money ? "text-right" : "text-left"}`}>
                    {c.h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.rows.map((row, ri) => (
                <tr key={ri} className="border-t border-slate-100">
                  {row.map((v, ci) => (
                    <td key={ci} className={`px-3 py-2 whitespace-nowrap text-slate-700 ${s.cols[ci]?.money ? "text-right" : ""}`}>
                      {showCell(v, s.cols[ci], false)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {s.totals && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-800">
                  {s.totals.map((v, ci) => (
                    <td key={ci} className={`px-3 py-2 whitespace-nowrap ${s.cols[ci]?.money ? "text-right" : ""}`}>
                      {showCell(v, s.cols[ci], false)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

export default function Reports() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [year, setYear] = useState(() => format(new Date(), "yyyy"));
  const [month, setMonth] = useState(() => format(new Date(), "yyyy-MM"));
  const [selected, setSelected] = useState("summary");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [families, bachelors, dues, payments, txs, trips, exps] = await Promise.all([
        fetchAll<Family>("families"),
        fetchAll<Bachelor>("bachelors"),
        fetchAll<Due>("monthly_dues"),
        fetchAll<Payment>("payments", true),
        fetchAll<Tx>("fund_transactions"),
        fetchAll<Trip>("trips"),
        fetchAll<TripExp>("trip_expenses"),
      ]);
      setData({
        families: families.map((x) => ({ ...x, monthly_contribution: Number(x.monthly_contribution) })),
        bachelors: bachelors.map((x) => ({ ...x, monthly_contribution: Number(x.monthly_contribution) })),
        dues: dues.map((x) => ({ ...x, amount_due: Number(x.amount_due), amount_paid: Number(x.amount_paid) })),
        payments: payments.map((x) => ({ ...x, amount: Number(x.amount) })),
        txs: txs.map((x) => ({ ...x, amount: Number(x.amount) })),
        trips: trips.map((x) => ({ ...x, estimated_budget: Number(x.estimated_budget) })),
        exps: exps.map((x) => ({ ...x, amount: Number(x.amount) })),
      });
    } catch (e) {
      setError("Could not load report data: " + (e as Error).message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const years = useMemo(() => {
    const set = new Set<string>([format(new Date(), "yyyy")]);
    data?.dues.forEach((d) => set.add(d.billing_month.slice(0, 4)));
    data?.txs.forEach((t) => set.add(t.transaction_date.slice(0, 4)));
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [data]);

  const reports = useMemo(() => (data ? build(data, year, month || format(new Date(), "yyyy-MM")) : []), [data, year, month]);
  const current = reports.find((r) => r.id === selected) ?? reports[0];

  function run(fn: () => void) {
    setError("");
    try {
      fn();
    } catch (e) {
      setError("Download failed: " + (e as Error).message);
    }
  }

  const fullName = `FunGang-Full-Report-${year}`;
  const oneName = (r: Report) => `FunGang-${r.id}-${r.id === "monthly" ? month : year}`;

  const inputClass =
    "rounded-xl border border-slate-300 px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-teal-400";

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold text-slate-800">Reports</h1>
        <button onClick={load} className="flex items-center gap-2 bg-slate-100 text-slate-700 font-medium rounded-xl px-4 py-3">
          <RefreshCw size={18} /> Refresh data
        </button>
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Year</label>
          <select value={year} onChange={(e) => setYear(e.target.value)} className={inputClass}>
            {years.map((y) => <option key={y}>{y}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Month (for Monthly Collection)</label>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={inputClass} />
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-4">{error}</p>}

      {loading ? (
        <p className="text-slate-500">Loading...</p>
      ) : !current ? (
        <p className="text-slate-500">No data yet.</p>
      ) : (
        <>
          <div className="bg-gradient-to-r from-teal-500 to-sky-600 rounded-3xl p-6 text-white mb-6">
            <p className="font-bold text-lg">Download the complete report</p>
            <p className="text-sm opacity-90 mb-4">
              All {reports.length} reports in one file, using the year and month chosen above.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => run(() => exportPdf(reports, fullName))}
                className="flex items-center gap-2 bg-white text-teal-700 font-semibold rounded-xl px-5 py-3"
              >
                <FileText size={20} /> Full report (PDF)
              </button>
              <button
                onClick={() => run(() => exportExcel(reports, fullName))}
                className="flex items-center gap-2 bg-white text-teal-700 font-semibold rounded-xl px-5 py-3"
              >
                <FileSpreadsheet size={20} /> Full report (Excel)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-5">
            {reports.map((r) => (
              <button
                key={r.id}
                onClick={() => setSelected(r.id)}
                className={`rounded-full px-4 py-2 text-sm font-medium ${
                  r.id === current.id ? "bg-teal-500 text-white" : "bg-white text-slate-600 border border-slate-200"
                }`}
              >
                {r.title}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-800">{current.title}</h2>
              <p className="text-sm text-slate-500">{current.subtitle}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => run(() => exportPdf([current], oneName(current)))}
                className="flex items-center gap-2 bg-red-50 text-red-600 font-semibold rounded-xl px-4 py-2"
              >
                <FileText size={18} /> PDF
              </button>
              <button
                onClick={() => run(() => exportExcel([current], oneName(current)))}
                className="flex items-center gap-2 bg-emerald-50 text-emerald-700 font-semibold rounded-xl px-4 py-2"
              >
                <FileSpreadsheet size={18} /> Excel
              </button>
            </div>
          </div>

          {current.sections.map((s, i) => <SectionTable key={i} s={s} />)}
        </>
      )}
    </div>
  );
}