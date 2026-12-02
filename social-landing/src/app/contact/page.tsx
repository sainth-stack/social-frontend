import type { Metadata } from "next";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { ContactForm } from "@/components/landing/ContactForm";

export const metadata: Metadata = { title: "Contact", description: "Talk to the EarnedVoice team about your workflow or a tailored Scale plan.", alternates: { canonical: "/contact" }, openGraph: { url: "/contact" } };

export default function ContactPage() {
  return <MarketingPage><header className="product-page-heading container-page"><p className="eyebrow">Talk to our team</p><h1>A plan that fits<br /><span>your team.</span></h1><p>Questions about EarnedVoice or a tailored Scale plan? Let’s talk.</p></header><ContactForm /></MarketingPage>;
}