import { AudioLines, CalendarDays, ChartNoAxesCombined, FilePenLine, UsersRound } from "lucide-react";

export function ProductJourney() {
  return <section id="how-it-works" className="section-y journey-section" aria-labelledby="journey-heading"><div className="container-page"><p className="eyebrow">How it works</p><h2 id="journey-heading" className="section-heading mt-4">One brief. A clearer content workflow.</h2><ol className="journey-grid">{[
    { step: "01", label: "Add your context", body: "Your business, audience and brand voice." },
    { step: "02", label: "Create your content", body: "Editable copy and optional AI images." },
    { step: "03", label: "Review and publish", body: "Choose your channels and publishing time." },
  ].map(item => <li key={item.step} className="journey-item"><div className="journey-step"><span>{item.step}</span>{item.label}</div><p>{item.body}</p></li>)}</ol></div></section>;
}

const features = [
  { id: "ai-content-studio", Icon: FilePenLine, label: "AI Studio", title: "A brief becomes a starting point.", body: "Create editable captions, hashtags and optional AI images. Review the wording and visual before taking the next step.", tags: ["Editable copy", "AI images", "Channel previews"] },
  { id: "brand-voice", Icon: AudioLines, label: "Brand voice", title: "Your context, ready for the next draft.", body: "Import a starting brand profile from your website. Review it, add your audience, tone and visual preferences, then save.", tags: ["Website import", "Writing preferences", "Colors and logos"] },
  { id: "publishing-calendar", Icon: CalendarDays, label: "Publishing & calendar", title: "Your content. Your timing.", body: "Keep drafts and scheduled posts together. Choose a connected account, check the preview and deliberately schedule or publish.", tags: ["Content calendar", "Channel previews", "Explicit publishing"] },
  { id: "analytics", Icon: ChartNoAxesCombined, label: "Analytics", title: "Bring the useful details forward.", body: "Compare available post metrics, filter by supported channel and export a CSV report. Metrics vary by platform.", tags: ["Post performance", "Channel filters", "CSV export"] },
  { id: "teams-approvals", Icon: UsersRound, label: "Teams & approvals", title: "A second look before the final call.", body: "Keep review and approval states visible in your workspace. Team approvals are included on Pro, Growth and Scale.", tags: ["Workspaces", "Review states", "Team approvals"] },
];

function FeatureCard({ index }: { index: number }) {
  const feature = features[index]!;
  return <article id={feature.id} className="feature-detail"><feature.Icon className="size-6 text-primary" aria-hidden="true" /><p className="eyebrow mt-6">{feature.label}</p><h2>{feature.title}</h2><p>{feature.body}</p><ul>{feature.tags.map(tag => <li key={tag}>{tag}</li>)}</ul></article>;
}

export function CreationFeature() { return <FeatureCard index={0} />; }
export function BrandFeature() { return <FeatureCard index={1} />; }
export function PublishingFeature() { return <FeatureCard index={2} />; }
export function AnalyticsFeature() { return <FeatureCard index={3} />; }
export function ReviewFeature() { return <FeatureCard index={4} />; }