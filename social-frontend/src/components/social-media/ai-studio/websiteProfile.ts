import type { BrandVoicePayload, WebsiteProfile } from "@/types/social-media.types";

export type BrandDraft = {
  form: BrandVoicePayload;
  description: string;
  products: string;
  website: string;
  avoid: string;
  cta: string;
};

const blank = (value: string | null | undefined) => !(value ?? "").trim();

export function mergeWebsiteProfile(draft: BrandDraft, profile: WebsiteProfile): { draft: BrandDraft; filled: string[] } {
  const filled: string[] = [];
  const form = { ...draft.form };
  let { description, products, website, cta } = draft;

  if (blank(form.brandName) && profile.brandName) { form.brandName = profile.brandName; filled.push("business name"); }
  if (blank(form.industry) && profile.industry) { form.industry = profile.industry; filled.push("industry"); }
  if (blank(description) && profile.whatYouDo) { description = profile.whatYouDo.slice(0, 255); filled.push("what you do"); }
  if (blank(form.targetAudience) && profile.targetAudience) { form.targetAudience = profile.targetAudience; filled.push("audience"); }
  if (blank(products) && profile.keywords.length) { products = profile.keywords.join(", "); filled.push("products"); }
  if (blank(cta) && profile.ctaPhrases[0]) { cta = profile.ctaPhrases[0]; filled.push("call to action"); }
  if (blank(form.primaryColor) && profile.primaryColor) { form.primaryColor = profile.primaryColor; filled.push("brand colour"); }
  const defaultTone = form.tones.length === 0 || (form.tones.length === 1 && form.tones[0] === "Professional");
  if (defaultTone && profile.tones[0] && profile.tones[0] !== form.tones[0]) { form.tones = [profile.tones[0]]; filled.push("tone"); }
  if (blank(website) && profile.sourceUrl) website = profile.sourceUrl;

  return { draft: { ...draft, form, description, products, website, cta }, filled };
}

export function websiteProfileNotice(filled: string[]): string {
  if (!filled.length) return "Your profile already covers what we found. Nothing was changed.";
  const list = filled.length > 1 ? `${filled.slice(0, -1).join(", ")} and ${filled[filled.length - 1]}` : filled[0];
  return `Filled ${list} from your website. Review, then save.`;
}
