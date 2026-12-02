import { redirect } from "next/navigation";
import { legalUrls } from "@/lib/brand";

/** Contact us (form and business details) lives on the marketing site. */
export default function ContactRedirectPage() {
  redirect(legalUrls.contact);
}