"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { BrandLockup } from "./Brand";
import { ThemeControl } from "./ThemeControl";
import { brand, LOGIN_URL, SIGNUP_URL, navLinks as links } from "@/content/site";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const close = () => setOpen(false);
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);

  return (
    <header className="site-header product-header">
      <div className="container-page flex h-20 items-center justify-between gap-4">
        <Link href="/" aria-label={`${brand.name} home`}><BrandLockup height={28} /></Link>
        <nav aria-label="Main" className="hidden items-center gap-2 lg:flex">
          {links.map(link => <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined} className="product-nav-link">{link.label}</Link>)}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <ThemeControl />
          <a href={LOGIN_URL} className="product-signin">Sign in</a>
          <a href={SIGNUP_URL} className="btn btn-primary hidden sm:inline-flex">Start free</a>
          <div className="lg:hidden">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger className="btn btn-outline px-3" aria-label="Open menu"><Menu className="size-5" aria-hidden="true" /></SheetTrigger>
              <SheetContent side="right" aria-describedby={undefined} className="landing-mobile-menu w-full max-w-sm overflow-y-auto p-0 [&>button]:hidden">
                <div className="flex h-20 items-center justify-between border-b px-5">
                  <SheetTitle><BrandLockup /></SheetTitle>
                  <button type="button" className="btn btn-outline px-3" onClick={() => setOpen(false)} aria-label="Close menu"><X className="size-5" aria-hidden="true" /></button>
                </div>
                <nav aria-label="Mobile" className="grid gap-2 p-5">
                  {links.map(link => <Link key={link.href} href={link.href} onClick={() => setOpen(false)} aria-current={pathname === link.href ? "page" : undefined} className="product-nav-link">{link.label}</Link>)}
                  <Link href="/contact" onClick={() => setOpen(false)} className="product-nav-link">Contact</Link>
                  <a href={SIGNUP_URL} className="btn btn-primary mt-5">Start free</a>
                </nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>
    </header>
  );
}