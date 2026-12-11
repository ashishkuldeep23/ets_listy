// Bottom of every page: brand, links and copyright. Extra bottom padding below
// the lg width keeps it clear of a list's chat button, which sits bottom-right.

import Link from "next/link";
import { Coffee } from "lucide-react";
import CopyrightYear from "@/components/CopyrightYear";
import { buyMeACoffeeUrl } from "@/lib/support";

const LINKS = [
  { href: "/", label: "Lists" },
  { href: "/profile", label: "Profile" },
  { href: "/feedback", label: "Feedback" },
];

export default function Footer() {
  const coffeeUrl = buyMeACoffeeUrl();
  return (
    <footer className="mt-10 border-t border-border text-sm text-muted">
      <div className="mx-auto w-full max-w-3xl px-6 pt-6 pb-20 lg:pb-6">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:justify-between sm:text-left">
          <div>
            <p className="text-base font-semibold text-primary">Listy</p>
            <p className="mt-1">Make and manage simple lists.</p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-5 gap-y-2">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} className={`transition-colors hover:text-accent ${link.href === "/feedback" ? " font-bold text-accent " : ""}`}>
                {link.label}
              </Link>
            ))}
            {coffeeUrl && (
              <a
                href={coffeeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1.5 font-medium text-primary transition-colors hover:text-accent"
              >
                <Coffee className="size-4 transition-transform group-hover:-rotate-12" aria-hidden />
                Buy me a coffee
              </a>
            )}
          </nav>
        </div>
        <p className="mt-5 border-t border-border pt-4 text-center text-xs sm:text-left">
          &copy; <CopyrightYear /> Listy. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
