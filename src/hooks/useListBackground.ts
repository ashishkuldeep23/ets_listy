"use client";

// Gives the whole page a list's background while that list is on screen, by
// setting data-list-bg on <body> (the colours are in globals.css). Put back
// when the list closes, so other pages keep the normal background.

import { useEffect } from "react";
import { getListBackground } from "@/lib/constants";

export function useListBackground(background: unknown): void {
  const value = getListBackground(background).value;
  useEffect(() => {
    if (value === "default") return;
    document.body.dataset.listBg = value;
    return () => {
      delete document.body.dataset.listBg;
    };
  }, [value]);
}
