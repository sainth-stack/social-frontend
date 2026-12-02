"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ImageIcon, CalendarDays, Send } from "lucide-react";

const views = [
  { id: "create", label: "Create", Icon: ImageIcon, title: "A starting point. Not the final word.", body: "Turn your brief into editable copy and optional AI images.", heading: "From a useful idea", detail: "Share one lesson from our latest project.", result: "A good handoff starts with a clear decision, an owner and a next step.", status: "Ready for your edits" },
  { id: "plan", label: "Plan", Icon: CalendarDays, title: "Give your next week some direction.", body: "Bring your topics, drafts and content dates into one place.", heading: "A balanced content week", detail: "One lesson. A useful tip. A business update.", result: "Make room for what you know, what you are building and what your audience needs.", status: "Your dates. Your pace." },
  { id: "publish", label: "Publish", Icon: Send, title: "Nothing goes live without your say.", body: "Check the preview, choose your account and set a publishing time.", heading: "One last look", detail: "Review the wording, image and channel.", result: "Your post is ready when you are. Publish now or choose a time that suits your plan.", status: "Review before publishing" },
] as const;

export function ProductShowcase() {
  const [active, setActive] = useState(0);
  const view = views[active]!;
  return <section className="section-y product-showcase" aria-labelledby="showcase-heading">
    <div className="container-page">
      <div className="product-section-heading"><p className="eyebrow">Less switching. More creating.</p><h2 id="showcase-heading" className="section-heading">Your content, from idea to next step.</h2></div>
      <div role="tablist" aria-label="Explore the workflow" className="showcase-tabs">
        {views.map(({ id, label, Icon }, index) => <button key={id} id={`showcase-tab-${id}`} role="tab" type="button" aria-selected={active === index} aria-controls={`showcase-panel-${id}`} tabIndex={active === index ? 0 : -1} onClick={() => setActive(index)} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? 2 : (index + (event.key === "ArrowRight" ? 1 : 2)) % 3;
          setActive(next);
          event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
        }}><Icon className="size-4" aria-hidden="true" />{label}</button>)}
      </div>
      <div key={view.id} id={`showcase-panel-${view.id}`} role="tabpanel" aria-labelledby={`showcase-tab-${view.id}`} className="showcase-panel" tabIndex={0}>
        <div className="showcase-copy"><span className="showcase-number">0{active + 1}</span><h3>{view.title}</h3><p>{view.body}</p><Link href={`/features#${view.id === "create" ? "ai-content-studio" : view.id === "plan" ? "weekly-planner" : "publishing-calendar"}`} className="feature-link">Explore {view.label.toLowerCase()}<ArrowRight className="size-4" aria-hidden="true" /></Link></div>
        <figure className={`product-story product-story-${view.id}`}>
          <div className="story-topline"><span className="story-dot" />Your content workspace<span>0{active + 1} / 03</span></div>
          <div className="story-brief"><span>{view.heading}</span><p>{view.detail}</p></div>
          {view.id === "plan" ? <div className="story-week">{["Mon", "Tue", "Wed", "Thu", "Fri"].map((day, i) => <div key={day}><span>{day}</span><i className={i === 2 ? "story-week-selected" : ""} /><small>{["Lesson", "Tip", "Update", "Story", "Question"][i]}</small></div>)}</div> : <div className="story-draft"><span>{view.id === "create" ? "Your editable draft" : "Post preview"}</span><p>{view.result}</p>{view.id === "create" && <div className="story-image"><ImageIcon aria-hidden="true" /><span>Space for your next visual</span></div>}</div>}
          <div className="story-status"><Check className="size-4" aria-hidden="true" />{view.status}</div><figcaption>Product illustration · Sample content</figcaption>
        </figure>
      </div>
    </div>
  </section>;
}

export function BrandContext() {
  return <section className="section-y brand-context" aria-labelledby="brand-context-heading"><div className="container-page brand-context-layout"><div><p className="eyebrow">Built around your brand</p><h2 id="brand-context-heading" className="section-heading">Your voice.<br />Less explaining it again.</h2><p className="section-intro">Add your website and save your audience, voice and visual preferences to guide future drafts.</p><Link href="/features#brand-voice" className="feature-link">Explore brand context<ArrowRight className="size-4" aria-hidden="true" /></Link></div><div className="context-flow" aria-label="Website context guides your brand profile and drafts"><div><span>01</span><strong>Your website</strong><p>A starting point for your brand profile.</p></div><div><span>02</span><strong>Your preferences</strong><p>Review the audience, tone and visual style.</p></div><div><span>03</span><strong>A shared direction</strong><p>Saved context to guide your next draft.</p></div></div></div></section>;
}