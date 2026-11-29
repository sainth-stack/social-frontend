import { AudioLines, CalendarDays, ChartNoAxesCombined, FilePenLine, UsersRound } from "lucide-react";
import { StudioDemo } from "./StudioDemo";

const capabilities = [
  { id: "brand-voice", Icon: AudioLines, title: "Keep your brand voice", body: "Save your audience, tone, colors and logos to guide each draft." },
  { id: "publishing-calendar", Icon: CalendarDays, title: "Publish on your terms", body: "Preview each channel, then choose the account and publishing time." },
  { id: "analytics", Icon: ChartNoAxesCombined, title: "See what connects", body: "Compare available post metrics and export a CSV report. Metrics vary by platform." },
  { id: "teams-approvals", Icon: UsersRound, title: "Review with your team", body: "Keep review and approval states clear. Included on Pro, Growth and Scale." },
];

export function ProductOverview() {
  return <section id="why" className="section-y product-overview" aria-labelledby="overview-heading"><div className="container-page">
    <div className="section-lead"><p className="eyebrow">Why EarnedVoice</p><h2 id="overview-heading" className="section-heading mt-4">From a rough idea to a ready draft.</h2><p className="section-intro mt-4">Your expertise is the starting point. Everything else stays in one workflow.</p></div>
    <div id="ai-content-studio" className="overview-studio"><div><FilePenLine className="size-6 text-primary" aria-hidden="true" /><h3>Content Studio</h3><p>Turn a brief into editable captions, hashtags and optional AI images. Adjust the wording before you share it.</p><details className="studio-disclosure"><summary>Explore an interactive sample <span aria-hidden="true">+</span></summary><div className="studio-disclosure-body"><StudioDemo /></div></details></div><blockquote><span>Example brief</span><p>“Share one lesson from our latest project.”</p><span>Brand-guided draft</span><p>A good handoff starts with three things: a clear decision, an owner and a next step.</p><small>Illustrative example, not live AI generation.</small></blockquote></div>
    <div className="overview-grid">{capabilities.map(({ id, Icon, title, body }) => <article id={id} key={id}><Icon aria-hidden="true" /><h3>{title}</h3><p>{body}</p></article>)}</div>
    <p id="trust" className="overview-trust">AI helps you draft. You check the facts and decide what goes live. Generating a plan does not publish it. Keep confidential information out of prompts.</p>
  </div></section>;
}