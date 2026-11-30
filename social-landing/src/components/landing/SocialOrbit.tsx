"use client";

import { useState } from "react";
import { Pause, Play } from "lucide-react";
import { platforms } from "@/content/site";
import { BrandMark, PlatformIcon } from "./Brand";

export function SocialOrbit() {
  const [paused, setPaused] = useState(false);

  const available = platforms.filter((p) => p.status === "available");
  const comingSoon = platforms.filter((p) => p.status === "coming-soon");

  return (
    <figure
      className="social-orbit"
      aria-label="EarnedVoice social channels"
      data-paused={paused}
    >
      <div className="orbit-stage">
        {/* Background halo glow */}
        <div className="orbit-halo" aria-hidden="true" />

        {/* Rings – outer → middle → inner dashed */}
        <div className="orbit-ring orbit-ring-outer"  aria-hidden="true" />
        <div className="orbit-ring orbit-ring-middle" aria-hidden="true" />
        <div className="orbit-ring orbit-ring-inner"  aria-hidden="true" />

        {/* Traveller sparks that ride the rings */}
        <div className="orbit-traveller"               aria-hidden="true"><span /></div>
        <div className="orbit-traveller orbit-traveller-outer" aria-hidden="true"><span /></div>

        {/* Centre circle */}
        <div className="orbit-core">
          <BrandMark size={56} />
          <strong>EarnedVoice</strong>
          <span>Plan. Create. Publish.</span>
          <div className="orbit-wave" aria-hidden="true">
            {Array.from({ length: 9 }, (_, i) => <i key={i} />)}
          </div>
        </div>

        {/* Inner orbit – 3 available platforms (full pill cards, clockwise) */}
        <ul className="orbit-channels" aria-label="Connected channels">
          {available.map((platform) => (
            <li
              key={platform.id}
              className={`orbit-channel orbit-channel-inner orbit-channel-${platform.id}`}
            >
              <PlatformIcon name={platform.name} color={platform.color} size={32} />
              <span><strong>{platform.name}</strong></span>
            </li>
          ))}
        </ul>

        {/* Outer orbit – 5 coming-soon platforms (icon chips, counter-clockwise) */}
        <ul className="orbit-channels" aria-label="Coming soon channels">
          {comingSoon.map((platform) => (
            <li
              key={platform.id}
              className={`orbit-channel orbit-channel-outer orbit-channel-${platform.id}`}
              aria-label={`${platform.name} – coming soon`}
            >
              <PlatformIcon name={platform.name} color={platform.color} size={26} />
              <span><strong>{platform.name}</strong></span>
            </li>
          ))}
        </ul>
      </div>

      <figcaption>
        <span>Your voice, across your channels.</span>
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          aria-label={paused ? "Play social animation" : "Pause social animation"}
        >
          {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
        </button>
      </figcaption>
    </figure>
  );
}
