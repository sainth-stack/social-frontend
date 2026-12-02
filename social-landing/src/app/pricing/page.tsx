import type { Metadata } from "next";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { Pricing, FAQ, FinalCTA } from "@/components/landing/Closing";

export const metadata: Metadata = { title: "Pricing", description: "Start free or choose the content and AI allowances your team needs. Contact sales for Scale.", alternates: { canonical: "/pricing" }, openGraph: { url: "/pricing" } };

export default function PricingPage() {
  return <MarketingPage><header className="product-page-heading container-page"><p className="eyebrow">Simple plans. Room to grow.</p><h1>Your next chapter.<br /><span>Your choice of plan.</span></h1><p>Unlimited social accounts on every plan. Choose the monthly content allowance that fits.</p></header><Pricing /><FAQ expanded /><FinalCTA /></MarketingPage>;
}