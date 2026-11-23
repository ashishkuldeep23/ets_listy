"use client";

// "PDF" button on a list: lays the whole list out as a printable page (a
// table per group, every item detail, totals) and opens the browser's print
// dialog, where "Save as PDF" downloads it. No PDF library: the browser makes
// the file, so the list's font (and ₹, and any language) comes out exactly as
// on screen. The background colour is left out on purpose: the page is white.
// The layout is only in the page while printing; globals.css (@media print)
// hides everything else.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileDown } from "lucide-react";
import { getListFont, getStatus, type ListFont, type FolderStatus } from "@/lib/constants";
import { formatPrice, formatQuantity, formatRupees } from "@/lib/format";
import { computeTotals, groupItems, lineTotal } from "@/lib/totals";
import type { ItemDTO } from "@/types";

interface ListPdfButtonProps {
  name: string;
  status: FolderStatus;
  font?: ListFont;
  items: ItemDTO[];
}

export default function ListPdfButton({ name, status, font, items }: ListPdfButtonProps) {
  const [printing, setPrinting] = useState(false);

  // Runs once the layout is in the page. The PDF's file name comes from the page title.
  useEffect(() => {
    if (!printing) return;
    const title = document.title;
    document.title = `${name} - Listy`;
    const done = () => setPrinting(false);
    // Mobile browsers return from print() before the dialog closes, so wait for "afterprint".
    window.addEventListener("afterprint", done, { once: true });
    // Let the fonts arrive first, or the PDF can come out in a fallback font.
    void document.fonts.ready.then(() => window.print());
    return () => {
      window.removeEventListener("afterprint", done);
      document.title = title;
    };
  }, [printing, name]);

  return (
    <>
      <button
        onClick={() => setPrinting(true)}
        disabled={printing || items.length === 0}
        className="btn-secondary text-sm"
        title={items.length === 0 ? "Add items first" : "Download as PDF"}
      >
        <FileDown className="icon-nudge" aria-hidden />
        <span className="sr-only">Download as PDF</span>
      </button>
      {printing && createPortal(<PrintLayout name={name} status={status} font={font} items={items} />, document.body)}
    </>
  );
}

function stateOf(item: ItemDTO): string {
  if (item.notFound) return "Not found";
  return item.done ? "Done" : "";
}

function PrintLayout({ name, status, font, items }: ListPdfButtonProps) {
  const sections = groupItems(items);
  const totals = computeTotals(items);
  const done = items.filter((i) => i.done).length;
  const hasPrices = items.some((i) => i.price !== null);

  return (
    <div className={`print-area ${getListFont(font).className}`}>
      <header className="mb-4 border-b-2 border-print-border pb-2">
        <h1 className="text-2xl font-bold">{name}</h1>
        <p className="text-sm text-print-muted">
          {getStatus(status).label} · {done} / {items.length} done · {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
        </p>
      </header>

      {sections.map(([group, sectionItems]) => (
        <section key={group || "__ungrouped"} className="mb-5 break-inside-avoid-page">
          {sections.length > 1 && <h2 className="mb-1 text-base font-semibold">{group || "Ungrouped"}</h2>}
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-print-border text-left">
                <th className="w-8 py-1 pr-2 font-semibold">#</th>
                <th className="py-1 pr-2 font-semibold">Item</th>
                <th className="py-1 pr-2 font-semibold">Category</th>
                <th className="py-1 pr-2 text-right font-semibold">Qty</th>
                {hasPrices && <th className="py-1 pr-2 text-right font-semibold">Price</th>}
                {hasPrices && <th className="py-1 pr-2 text-right font-semibold">Total</th>}
                <th className="py-1 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {sectionItems.map((item, i) => {
                const total = lineTotal(item);
                return (
                  <tr key={item.id} className="break-inside-avoid border-b border-print-border align-top">
                    <td className="py-1.5 pr-2 text-print-muted">{i + 1}</td>
                    <td className="py-1.5 pr-2">
                      <span className={item.done ? "line-through" : ""}>{item.name}</span>
                      {item.description && <span className="block text-xs text-print-muted">{item.description}</span>}
                      {/* The full address, written out: a printed page can't be clicked (in the PDF it still can). */}
                      {item.url && (
                        <a href={item.url} className="block text-xs break-all text-print-muted underline">
                          {item.url}
                        </a>
                      )}
                    </td>
                    <td className="py-1.5 pr-2">{item.category ?? ""}</td>
                    <td className="py-1.5 pr-2 text-right">{item.quantity !== null ? formatQuantity(item.quantity) : ""}</td>
                    {hasPrices && (
                      <td className="py-1.5 pr-2 text-right whitespace-nowrap">
                        {item.price !== null ? formatPrice(item.price, item.priceUnit) : ""}
                      </td>
                    )}
                    {hasPrices && (
                      <td className="py-1.5 pr-2 text-right whitespace-nowrap">{total !== null ? formatRupees(total) : ""}</td>
                    )}
                    <td className="py-1.5 whitespace-nowrap">{stateOf(item)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}

      {hasPrices && (
        <footer className="mt-2 flex justify-end gap-8 border-t-2 border-print-border pt-2 text-sm break-inside-avoid">
          <span>
            Total: <strong>{formatRupees(totals.total)}</strong>
          </span>
          <span>
            Remaining: <strong>{formatRupees(totals.remaining)}</strong>
          </span>
        </footer>
      )}
      {totals.unpriced > 0 && hasPrices && (
        <p className="mt-1 text-right text-xs text-print-muted">
          {totals.unpriced} {totals.unpriced === 1 ? "item has" : "items have"} no price and {totals.unpriced === 1 ? "is" : "are"} not counted.
        </p>
      )}
    </div>
  );
}
