import type { ReactNode } from "react";
import { SiteHeader } from "./SiteHeader";
import { SiteFooter } from "./Closing";
import { MarketingAnalytics } from "./MarketingAnalytics";

export function MarketingPage({ children }: { children: ReactNode }) {
  return <><a href="#main" className="skip-link">Skip to content</a><MarketingAnalytics /><SiteHeader /><main id="main" tabIndex={-1} className="product-site">{children}</main><SiteFooter /></>;
}