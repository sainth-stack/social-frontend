const API_V1 = (document.querySelector('meta[name="ev-api"]')?.content || "").replace(/\/$/, "");
const previewBanner = document.querySelector(".preview");
const orderForm = document.getElementById("order-form");
const orderError = document.getElementById("order-error");
const orderPay = document.getElementById("order-pay");
const orderUnavailable = document.getElementById("order-unavailable");
const priceUsdEl = document.getElementById("price-usd");
const priceInrEl = document.getElementById("price-inr");

let checkoutLive = false;
let launchcutConfig = null;

function formatUsd(cents) {
  const v = cents / 100;
  return v % 1 === 0 ? "$" + v.toFixed(0) : "$" + v.toFixed(2);
}
function formatInr(paise) {
  return "₹" + Math.round(paise / 100).toLocaleString("en-IN");
}
function selectedCurrency() {
  const picked = orderForm?.querySelector('input[name="currency"]:checked');
  return picked ? picked.value : launchcutConfig?.defaultCurrency || "USD";
}
function payLabel(currency) {
  if (!launchcutConfig) return "Continue to payment";
  return currency === "INR"
    ? "Pay " + formatInr(launchcutConfig.priceInrPaise)
    : "Pay " + formatUsd(launchcutConfig.priceUsdCents);
}
function syncPayButton() {
  if (!orderPay) return;
  if (orderPay.disabled && orderPay.textContent.includes("…")) return;
  orderPay.textContent = payLabel(selectedCurrency());
}
function showOrderError(message) {
  if (!orderError) return;
  orderError.hidden = !message;
  orderError.textContent = message || "";
}
function applyPricing() {
  if (!launchcutConfig) return;
  if (priceUsdEl) priceUsdEl.textContent = formatUsd(launchcutConfig.priceUsdCents);
  if (priceInrEl) priceInrEl.textContent = formatInr(launchcutConfig.priceInrPaise);
  const def = launchcutConfig.defaultCurrency || "USD";
  for (const input of orderForm?.querySelectorAll('input[name="currency"]') || []) {
    input.checked = input.value === def;
  }
  syncPayButton();
}
function setCheckoutEnabled(enabled) {
  checkoutLive = enabled;
  document.documentElement.classList.toggle("is-preview", !enabled);
  if (orderForm) orderForm.hidden = !enabled;
  if (orderUnavailable) orderUnavailable.hidden = enabled;
  if (previewBanner && !enabled) {
    previewBanner.textContent = API_V1
      ? "Preview: payment keys are not configured on the server yet."
      : "Preview: set the API URL in this page before checkout can connect.";
  }
}

function trackMarketing(event) {
  if (!API_V1) return;
  if (navigator.doNotTrack === "1" || navigator.globalPrivacyControl) return;
  void fetch(API_V1 + "/public/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event, path: "/checkout", source: "launchcut" }),
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
  }).catch(() => undefined);
}

function loadRazorpay() {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

async function initCheckoutPage() {
  if (!API_V1) {
    setCheckoutEnabled(false);
    return;
  }
  try {
    const res = await fetch(API_V1 + "/public/launchcut/config");
    if (res.ok) {
      launchcutConfig = await res.json();
      applyPricing();
      setCheckoutEnabled(Boolean(launchcutConfig.ready));
    } else {
      setCheckoutEnabled(false);
    }
  } catch {
    setCheckoutEnabled(false);
  }
}

for (const input of orderForm?.querySelectorAll('input[name="currency"]') || []) {
  input.addEventListener("change", syncPayButton);
}

orderForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!checkoutLive) return;
  const fd = new FormData(orderForm);
  if ((fd.get("website") || "").toString().trim()) return;
  showOrderError("");
  orderPay.disabled = true;
  orderPay.textContent = "Starting checkout…";
  try {
    const checkoutRes = await fetch(API_V1 + "/public/launchcut/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: (fd.get("name") || "").toString().trim() || undefined,
        email: (fd.get("email") || "").toString().trim(),
        productUrl: (fd.get("productUrl") || "").toString().trim(),
        currency: selectedCurrency(),
      }),
    });
    const checkout = await checkoutRes.json().catch(() => ({}));
    if (!checkoutRes.ok) {
      throw new Error(checkout.detail || "Checkout could not start. Try again shortly.");
    }
    if (!(await loadRazorpay())) throw new Error("Could not load the payment form.");
    const rzp = new Razorpay({
      key: checkout.keyId,
      amount: checkout.amountPaise,
      currency: checkout.currency,
      name: "LaunchCut",
      description: "30-second launch video",
      order_id: checkout.orderId,
      prefill: {
        email: (fd.get("email") || "").toString().trim(),
        name: (fd.get("name") || "").toString().trim(),
      },
      notes: { productUrl: (fd.get("productUrl") || "").toString().trim() },
      handler(response) {
        orderPay.textContent = "Confirming payment…";
        fetch(API_V1 + "/public/launchcut/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paymentId: checkout.paymentId,
            razorpayOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature,
          }),
        })
          .then((res) => {
            if (!res.ok) {
              throw new Error("Payment recorded but confirmation failed. Email support with your receipt.");
            }
            const email = encodeURIComponent((fd.get("email") || "").toString().trim());
            window.location.href = "order-complete.html?email=" + email;
          })
          .catch((reason) => {
            showOrderError(reason.message || "Confirmation failed.");
            orderPay.disabled = false;
            syncPayButton();
          });
      },
      modal: {
        ondismiss() {
          orderPay.disabled = false;
          syncPayButton();
        },
      },
    });
    orderPay.disabled = false;
    syncPayButton();
    rzp.open();
  } catch (reason) {
    showOrderError(reason instanceof Error ? reason.message : "Checkout failed.");
    orderPay.disabled = false;
    syncPayButton();
  }
});

void initCheckoutPage().then(() => trackMarketing("page_view"));