import { legalMeta } from "@/content/legal";

export function ContactUsDetails() {
  const supportPhone = legalMeta.supportPhone.trim();
  return (
    <section aria-labelledby="contact-us-details" className="container-page pb-8 pt-4">
      <div className="card-panel grid gap-4 p-6 sm:grid-cols-2 sm:gap-6 sm:p-8">
        <div className="sm:col-span-2">
          <h2 id="contact-us-details" className="text-lg font-semibold">
            Contact us
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Reach {legalMeta.productName} through the details below or send a message using the form.
          </p>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Business</p>
          <p className="mt-1 text-sm">{legalMeta.legalEntityName}</p>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Registered office</p>
          <p className="mt-1 text-sm text-muted-foreground">{legalMeta.registeredOffice}</p>
        </div>
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Support email</p>
          <p className="mt-1 text-sm">
            <a className="text-primary underline-offset-4 hover:underline" href={`mailto:${legalMeta.supportEmail}`}>
              {legalMeta.supportEmail}
            </a>
          </p>
        </div>
        {supportPhone ? (
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Phone</p>
            <p className="mt-1 text-sm">
              <a className="text-primary underline-offset-4 hover:underline" href={`tel:${supportPhone.replace(/\s+/g, "")}`}>
                {legalMeta.supportPhone}
              </a>
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}