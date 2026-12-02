import { platforms } from "@/content/site";
import { PlatformIcon } from "./Brand";

export function PlatformGrid() {
  return <section id="platforms" aria-labelledby="platforms-heading" className="section-y border-y"><div className="container-page"><h2 id="platforms-heading" className="section-heading text-center">Your channels. One content workflow.</h2><ul className="platform-ribbon mt-8">{platforms.map(platform => <li key={platform.id} className="platform-ribbon-item"><PlatformIcon name={platform.name} color="var(--foreground)" size={40} /><span>{platform.name}</span></li>)}</ul></div></section>;
}