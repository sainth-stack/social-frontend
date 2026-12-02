import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import FeaturesPage from "@/app/features/page";
import PricingPage from "@/app/pricing/page";
import ContactPage from "@/app/contact/page";
import { WeeklyPlannerDemo } from "@/components/landing/WeeklyPlannerDemo";
import { plans, SIGNUP_URL, SITE_URL } from "@/content/site";
import sitemap from "@/app/sitemap";

vi.mock("@/components/landing/MarketingAnalytics", () => ({ MarketingAnalytics: () => null }));

describe("Product-led marketing pages", () => {
  it("keeps the homepage concise with working destinations and truthful pricing", () => {
    const { container } = render(<HomePage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Ready for your channels.");
    expect(container.querySelectorAll("main > section")).toHaveLength(7);
    expect(container.querySelectorAll(".journey-item")).toHaveLength(3);
    expect(container.querySelectorAll("#faq details")).toHaveLength(4);
    expect(container.querySelector("#contact, #weekly-planner, table")).toBeNull();
    for (const link of container.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) expect(container.querySelector(link.hash)).not.toBeNull();
    expect(screen.getByRole("link", { name: /Compare plans/ })).toHaveAttribute("href", "/pricing");
    expect(container.querySelector(`a[href="${SIGNUP_URL}"]`)).not.toBeNull();
    expect(container.textContent).not.toContain("₹4,999");
    const data = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.textContent!);
    expect(data["@graph"].map((item: { "@type": string }) => item["@type"])).toEqual(["Organization", "WebSite", "SoftwareApplication"]);
    expect(JSON.stringify(data)).not.toMatch(/aggregateRating|reviewCount/);
  });

  it("supports mouse and keyboard workflow exploration without fake generation", () => {
    render(<HomePage />);
    const create = screen.getByRole("tab", { name: "Create" });
    fireEvent.keyDown(create, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Plan" })).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveTextContent("A balanced content week");
    fireEvent.click(screen.getByRole("tab", { name: "Publish" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Review before publishing");
    fireEvent.keyDown(screen.getByRole("tab", { name: "Publish" }), { key: "Home" });
    expect(screen.getByRole("tab", { name: "Create" })).toHaveAttribute("aria-selected", "true");
  });

  it("gives features real anchors and an open editable planner", () => {
    const { container } = render(<FeaturesPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    for (const id of ["ai-content-studio", "brand-voice", "weekly-planner", "publishing-calendar", "analytics", "teams-approvals", "platforms"]) expect(container.querySelector(`#${id}`)).not.toBeNull();
    expect(container.querySelector(".planner-disclosure")).toHaveAttribute("open");
    expect(screen.getByLabelText("Caption (editable)")).toBeVisible();
    expect(screen.getByText(/Other channels shown are planned integrations/)).toBeInTheDocument();
  });

  it("shows verified allowances and contact-only Scale on the pricing page", () => {
    render(<PricingPage />);
    const scale = screen.getByRole("heading", { name: "Scale", level: 3 }).closest("article")!;
    expect(within(scale).getByRole("link", { name: "Contact sales" })).toHaveAttribute("href", "/contact");
    expect(scale.querySelector(".pricing-price")).not.toHaveTextContent(/₹|month/);
    expect(scale.querySelectorAll("a")).toHaveLength(1);
    expect(screen.getByRole("rowheader", { name: "Team approvals" })).toBeVisible();
    expect(plans.slice(0, 3).map(p => [p.price, p.posts, p.textGen, p.images])).toEqual([[0,"10","30","5"],[499,"100","300","50"],[999,"500","1,500","200"]]);
    expect(document.body).not.toHaveTextContent("₹4,999");
  });

  it("gives contact its own page and preserves verified company and legal links", () => {
    render(<ContactPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Contact us" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "support@opsbrainai.com" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send enquiry" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Legal" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "OpsBrain AI social profiles" }).querySelector("a")).toHaveAttribute("href", "https://www.linkedin.com/company/opsbrainai/");
    expect(sitemap().map(entry => entry.url)).toEqual(expect.arrayContaining([SITE_URL, ...["features","pricing","contact","privacy","terms"].map(path => `${SITE_URL}/${path}`)]));
  });
});

describe("Planner sample safety", () => {
  it("retains edits across days and protects them on reset", () => {
    render(<WeeklyPlannerDemo />);
    fireEvent.change(screen.getByLabelText("Caption (editable)"), { target: { value: "My own caption" } });
    fireEvent.click(screen.getByRole("button", { name: /Monday Brand story/ }));
    fireEvent.click(screen.getByRole("button", { name: /Wednesday Product spotlight/ }));
    expect(screen.getByLabelText("Caption (editable)")).toHaveValue("My own caption");
    fireEvent.click(screen.getByRole("button", { name: "Reset sample" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Discard");
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.getByLabelText("Caption (editable)")).toHaveValue("My own caption");
  });
  it("requires a channel and supports keyboard day selection", () => {
    render(<WeeklyPlannerDemo />);
    fireEvent.click(screen.getByRole("button", { name: "Instagram" }));
    fireEvent.click(screen.getByRole("button", { name: "Facebook" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview my week" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Select at least one channel");
    fireEvent.keyDown(screen.getByRole("button", { name: /Wednesday Product spotlight/ }), { key: "ArrowRight" });
    expect(screen.getByRole("region", { name: "Thursday sample post" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Example time"), { target: { value: "2:00 PM" } });
    expect(screen.getByRole("button", { name: /Thursday Behind the scenes/ })).toHaveTextContent("2:00 PM");
  });
});