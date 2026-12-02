import type { Metadata } from "next";
import { MarketingPage } from "@/components/landing/MarketingPage";
import { ContactForm } from "@/components/landing/ContactForm";
import { ContactUsDetails } from "@/components/landing/ContactUsDetails";

export const metadata: Metadata = { title: "Contact us", description: "Contact EarnedVoice — business details, support email, and enquiry form for Scale and product questions.", alternates: { canonical: "/contact" }, openGraph: { url: "/contact" } };

export default function ContactPage() {
  return (
    <MarketingPage>
      <header className="product-page-heading container-page">
        <p className="eyebrow">Contact us</p>
        <h1>A plan that fits<br /><span>your team.</span></h1>
        <p>Questions about EarnedVoice, billing, or a tailored Scale plan? Use the details below or send a message.</p>
      </header>
      <ContactUsDetails />
      <ContactForm />
    </MarketingPage>
  );
}