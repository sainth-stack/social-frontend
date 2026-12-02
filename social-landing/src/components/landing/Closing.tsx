import { ArrowRight, Check, ChevronDown } from "lucide-react";
import Link from "next/link";
import { legalLinks } from "@/content/legal";
import { brand, companySocialLinks, CONTACT_SALES_URL, faqs, formatINR, LOGIN_URL, plans, SIGNUP_URL } from "@/content/site";
import { BrandLockup, PlatformIcon } from "./Brand";
import { Reveal } from "./Reveal";

const comparisonRows = [
  ["Connected social accounts", "accounts"], ["Posts per month", "posts"],
  ["AI text generations per month", "textGen"], ["AI images per month", "images"],
  ["Brand voice", "brandVoice"], ["Team approvals", "approvals"],
] as const;

export function Pricing({ compact = false }: { compact?: boolean }) {
  return (
    <section id="pricing" className="section-y pricing-section">
      <div className="container-page">
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="eyebrow">Pricing</p>
          <h2 className="section-heading mt-4">Start free. Make room to grow.</h2>
          <p className="section-intro mt-4">Choose the posts and AI generations you need. Unlimited social accounts on every plan.</p>
        </Reveal>

        <div className="pricing-grid">
          {plans.map((plan, i) => (
            <Reveal
              key={plan.id}
              as="article"
              aria-labelledby={`plan-${plan.id}`}
              className={`pricing-card ${plan.recommended ? "pricing-card-featured" : ""}`}
              delay={(i * 100) as 0 | 100 | 200 | 300}
              direction="scale"
            >
              {plan.recommended && <span className="pricing-recommendation">Recommended</span>}
              <h3 id={`plan-${plan.id}`} className="pricing-plan-name">{plan.name}</h3>
              <p className="pricing-audience">{plan.audience}</p>
              <p className="pricing-price">
                <span className={plan.custom ? "pricing-custom" : undefined}>{plan.custom ? "Let’s talk" : formatINR(plan.price)}</span>
                {!plan.custom && <span className="pricing-period">{plan.price === 0 ? "/forever" : "/month"}</span>}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {plan.custom ? "A plan tailored to your team" : plan.price === 0 ? "No credit card required" : "Billed monthly"}
              </p>
              <a
                href={plan.custom ? CONTACT_SALES_URL : SIGNUP_URL}
                className={`btn mt-6 w-full ${plan.recommended ? "btn-primary" : "btn-outline"}`}
              >
                {plan.cta}
              </a>
              <ul className="pricing-benefits">
                {[
                  `${plan.accounts} social accounts`,
                  `${plan.posts} posts per month`,
                  `${plan.textGen} AI text generations`,
                  `${plan.images} AI images per month`,
                ].map((label, j) => (
                  <li key={j}>
                    <Check className="size-4 text-primary" aria-hidden="true" />
                    <span>
                      {plan.custom && j > 0
                        ? (["", "Custom monthly post allowance", "Custom AI text allowance", "Custom AI image allowance"][j])
                        : label}
                    </span>
                  </li>
                ))}
                {!compact && <li><Check className="size-4 text-primary" aria-hidden="true" />Brand voice</li>}
                {!compact && plan.approvals === "Included" && <li><Check className="size-4 text-primary" aria-hidden="true" />Team approvals</li>}
              </ul>
            </Reveal>
          ))}
        </div>

        <Reveal delay={200} className="mt-8 text-center">
          <p className="text-sm font-medium">Every plan includes content planning, brand voice and publishing tools.</p>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Separate monthly allowances apply to text and images. Prices in INR. Applicable taxes and terms are shown at checkout.
          </p>
        </Reveal>

        {compact ? <div className="mt-8 text-center"><Link href="/pricing" className="btn btn-outline">Compare plans <ArrowRight className="size-4" aria-hidden="true" /></Link></div> : <details className="comparison-disclosure" open>
          <summary className="btn btn-outline mx-auto w-fit">
            Compare the details <ChevronDown className="size-4" aria-hidden="true" />
          </summary>
          <div role="region" aria-label="Plan comparison" tabIndex={0} className="comparison-scroll">
            <table>
              <caption className="sr-only">EarnedVoice monthly plan comparison</caption>
              <thead>
                <tr>
                  <th scope="col">What&apos;s included</th>
                  {plans.map(plan => (
                    <th scope="col" key={plan.id}>
                      {plan.name}
                      <span className="mt-1 block font-normal text-muted-foreground">
                        {plan.custom ? "Contact sales" : `${formatINR(plan.price)} / ${plan.price === 0 ? "forever" : "month"}`}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map(([label, key]) => (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    {plans.map(plan => <td key={plan.id}>{plan[key]}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>}
      </div>
    </section>
  );
}

export function FAQ({ expanded = false }: { expanded?: boolean }) {
  const questions = [
    "Is there a free plan?",
    "Which platforms can I use?",
    "Can I edit AI-generated content?",
    "Does the planner publish posts automatically?",
    ...(expanded ? ["Do I need to connect a social account to start?", "How do AI allowances work?", "Can my team review posts?", "How do I get the Scale plan?"] : []),
  ];
  return (
    <section id="faq" className="section-y">
      <div className="container-page faq-layout">
        <Reveal>
          <p className="eyebrow">Frequently asked questions</p>
          <h2 className="section-heading mt-4">A few useful answers.</h2>
          <p className="section-intro mt-5">The essentials before you start.</p>
        </Reveal>
        <Reveal delay={150}>
          {faqs
            .filter(faq => questions.includes(faq.q))
            .map(faq => (
              <details key={faq.q} name="landing-faq" className="faq-item">
                <summary>{faq.q}<ChevronDown className="size-4 shrink-0 text-muted-foreground" /></summary>
                <p>{faq.a}</p>
              </details>
            ))}
        </Reveal>
      </div>
    </section>
  );
}

export function FinalCTA() {
  return (
    <section className="closing-section">
      <div className="container-page">
        <Reveal direction="scale" className="closing-panel">
          <h2>Make your next post happen.</h2>
          <p>Start with an idea. Keep the final say.</p>
          <a href={SIGNUP_URL} className="btn btn-primary mt-7">
            Start free <ArrowRight className="size-4" aria-hidden="true" />
          </a>
          <span className="mt-5 block text-sm text-ink-muted">No credit card required.</span>
        </Reveal>
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container-page">
        <div className="footer-grid">
          <div>
            <Link href="/" aria-label={`${brand.name} home`}>
              <BrandLockup />
            </Link>
            <p className="mt-5 max-w-xs text-sm leading-relaxed text-muted-foreground">{brand.tagline}</p>
            <p className="footer-publisher">EarnedVoice is a product of OpsBrain AI.</p>
            <nav className="footer-social-links" aria-label="OpsBrain AI social profiles">
              {companySocialLinks.map((link) => (
                <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label}>
                  <PlatformIcon name={link.name} color="var(--primary)" size={32} />
                  OpsBrain AI on {link.name}
                  <span aria-hidden="true">↗</span>
                </a>
              ))}
            </nav>
          </div>
          <div>
            <h2 className="text-sm font-semibold">Product</h2>
            <ul>
              <li><Link href="/features">Features</Link></li>
              <li><Link href="/features#weekly-planner">Weekly Planner</Link></li>
              <li><Link href="/pricing">Pricing</Link></li>
            </ul>
          </div>
          <div>
            <h2 className="text-sm font-semibold">Explore</h2>
            <ul>
              <li><Link href="/#how-it-works">How it works</Link></li>
              <li><Link href="/features#platforms">Social platforms</Link></li>
              <li><Link href="/#faq">Questions &amp; answers</Link></li>
              <li><a href={CONTACT_SALES_URL.startsWith("#") ? `/${CONTACT_SALES_URL}` : CONTACT_SALES_URL}>Contact</a></li>
            </ul>
          </div>
          <div>
            <h2 className="text-sm font-semibold">Your workspace</h2>
            <ul>
              <li><a href={LOGIN_URL}>Sign in</a></li>
              <li><a href={SIGNUP_URL}>Create a free account</a></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} {brand.name}. All rights reserved.</p>
          <nav className="footer-legal-links" aria-label="Legal">
            {legalLinks.map((link) => (
              <a key={link.href} href={link.href}>
                {link.label}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}
