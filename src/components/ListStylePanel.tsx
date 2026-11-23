"use client";

// Owner only: pick a list's background colour and font. Everyone the list is
// shared with sees the same look. The background shows on screen only (the
// list's page and its home card); the font is used in the PDF too.

import { Check, Palette, Type, X } from "lucide-react";
import { LIST_BACKGROUNDS, LIST_FONTS, type ListBackground, type ListFont } from "@/lib/constants";

export interface ListStyle {
  background: ListBackground;
  font: ListFont;
}

interface ListStylePanelProps {
  value: ListStyle;
  onChange: (changes: Partial<ListStyle>) => void;
  onClose: () => void;
  /** Saving needs the server. */
  disabled?: boolean;
}

export default function ListStylePanel({ value, onChange, onClose, disabled = false }: ListStylePanelProps) {
  return (
    <section className="card mb-6 animate-fade-up" aria-label="List style">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Palette className="size-5 text-primary" aria-hidden />
          List style
        </h2>
        <button onClick={onClose} className="btn-ghost" title="Close">
          <X className="icon-nudge" aria-hidden />
          <span className="sr-only">Close</span>
        </button>
      </div>
      <p className="mb-3 text-sm text-muted">
        Everyone you share this list with sees it this way. The PDF keeps the font but not the background.
      </p>
      {disabled && <p className="mb-3 text-sm text-danger">Connect to the internet to change the style.</p>}

      <h3 className="mb-2 text-sm text-muted">Background</h3>
      <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Background">
        {LIST_BACKGROUNDS.map((bg) => {
          const selected = value.background === bg.value;
          return (
            <button
              key={bg.value}
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange({ background: bg.value })}
              title={bg.label}
              className={`flex size-11 items-center justify-center rounded-full border-2 disabled:opacity-50 ${
                bg.className || "bg-bg"
              } ${selected ? "border-primary" : "border-border hover:border-muted"}`}
            >
              {selected && <Check className="size-4 animate-pop text-primary" strokeWidth={3} aria-hidden />}
              <span className="sr-only">{bg.label}</span>
            </button>
          );
        })}
      </div>

      <h3 className="mb-2 flex items-center gap-1 text-sm text-muted">
        <Type className="size-3.5" aria-hidden />
        Font
      </h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Font">
        {LIST_FONTS.map((font) => {
          const selected = value.font === font.value;
          return (
            <button
              key={font.value}
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange({ font: font.value })}
              className={`rounded-md border px-3 py-2 text-left disabled:opacity-50 ${font.className} ${
                selected ? "border-primary text-primary" : "border-border hover:bg-surface-2"
              }`}
            >
              <span className="block text-lg leading-tight">{font.label}</span>
              <span className="block text-xs text-muted">Milk, Bread ₹40</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
