import type { Metadata } from "next";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { CreationFeature, BrandFeature, PublishingFeature, AnalyticsFeature, ReviewFeature } from "@/components/landing/ExperienceSections";
import { WeeklyPlannerDemo } from "@/components/landing/WeeklyPlannerDemo";
import { PlatformGrid } from "@/components/landing/Sections";
import { FinalCTA } from "@/components/landing/Closing";

export const metadata: Metadata = { title: "Features", description: "Explore brand-guided content, AI images, planning and publishing in EarnedVoice.", alternates: { canonical: "/features" }, openGraph: { url: "/features" } };

export default function FeaturesPage() {
  return <MarketingPage><section className="product-page-heading container-page"><p className="eyebrow">The EarnedVoice toolkit</p><h1>One place for your<br /><span>next good post.</span></h1><p>Create with context. Plan with intention. Publish on your terms.</p></section><div className="container-page feature-details-grid"><CreationFeature /><BrandFeature /></div><WeeklyPlannerDemo /><div className="container-page feature-details-grid"><PublishingFeature /><AnalyticsFeature /><ReviewFeature /></div><PlatformGrid /><div className="container-page platform-support-note"><p>Publish to Instagram, Facebook and LinkedIn. Other channels shown are planned integrations. Supported formats and metrics vary by platform.</p></div><FinalCTA /></MarketingPage>;
}