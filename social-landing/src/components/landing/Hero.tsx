import { ArrowDown, ArrowRight, Check, CheckCheck, Circle, ImageIcon } from "lucide-react";
import { SIGNUP_URL } from "@/content/site";
import { SocialOrbit } from "./SocialOrbit";

export function StatusBadge({ s }: { s: string }) {
  const scheduled = s === "Scheduled";
  const review = s === "Review" || s === "Needs review";
  const Icon = scheduled ? CheckCheck : review ? Circle : ImageIcon;
  return <span className={`status-badge inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold ${scheduled ? "bg-mint-soft text-mint-foreground" : review ? "bg-amber-soft text-amber-foreground" : "bg-muted text-muted-foreground"}`}><Icon className="size-3" />{s}</span>;
}

export function Hero() {
  return <section id="top" className="hero-section">
    <div className="container-page hero-layout">
      <div className="hero-copy">
        <p className="eyebrow hero-audience">For founders, consultants and teams</p>
        <h1><span className="hero-title-line">Your ideas.</span><span className="hero-title-line hero-title-accent">A week of content.</span></h1>
        <p className="hero-description">Plan posts, create brand-guided AI drafts and publish to Instagram, Facebook and LinkedIn. One workspace. Your final say.</p>
        <div className="hero-actions"><a href={SIGNUP_URL} className="btn btn-primary">Start free <ArrowRight className="size-4" aria-hidden="true" /></a><a href="#how-it-works" className="btn btn-outline">See how it works <ArrowDown className="size-4" aria-hidden="true" /></a></div>
        <p className="hero-microcopy"><Check className="size-3.5 text-mint-foreground" />Free to start <span aria-hidden="true">·</span>No credit card <span aria-hidden="true">·</span>You choose what goes live</p>
      </div>
      <SocialOrbit />
    </div>
  </section>;
}