"use client";

import { useState } from "react";
import { Pause, Play } from "lucide-react";
import { platforms } from "@/content/site";
import { BrandMark, PlatformIcon } from "./Brand";

export function SocialOrbit() {
  const [paused, setPaused] = useState(false);

  return <figure className="social-orbit" aria-label="EarnedVoice social channels" data-paused={paused}>
    <div className="orbit-stage">
      <div className="orbit-halo" aria-hidden="true" />
      <div className="orbit-ring orbit-ring-outer" aria-hidden="true" />
      <div className="orbit-ring orbit-ring-inner" aria-hidden="true" />
      <div className="orbit-traveller" aria-hidden="true"><span /></div>
      <div className="orbit-traveller orbit-traveller-inner" aria-hidden="true"><span /></div>
      <div className="orbit-core"><BrandMark size={56} /><strong>EarnedVoice</strong><span>Plan. Create. Publish.</span><div className="orbit-wave" aria-hidden="true">{Array.from({ length: 9 }, (_, index) => <i key={index} />)}</div></div>
      <ul className="orbit-channels" aria-label="Social channels">{platforms.map(platform => <li key={platform.id} className={`orbit-channel orbit-channel-${platform.id}`}>
        <PlatformIcon name={platform.name} color={platform.color} size={32} /><span><strong>{platform.name}</strong></span>
      </li>)}</ul>
    </div>
    <figcaption><span>Your voice, across your channels.</span><button type="button" onClick={() => setPaused(value => !value)} aria-label={paused ? "Play social animation" : "Pause social animation"}>{paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}</button></figcaption>
  </figure>;
}