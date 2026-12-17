const API_V1 = (document.querySelector('meta[name="ev-api"]')?.content || "").replace(/\/$/, "");
const previewBanner = document.querySelector(".preview");
const orderForm = document.getElementById("order-form");
const orderError = document.getElementById("order-error");
const orderPay = document.getElementById("order-pay");
const orderUnavailable = document.getElementById("order-unavailable");
const priceUsdEl = document.getElementById("price-usd");
const priceInrEl = document.getElementById("price-inr");
const notesEl = document.getElementById("order-notes");
const notesCount = document.getElementById("notes-count");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("order-files");
const fileList = document.getElementById("file-list");
const fileTotal = document.getElementById("file-total");
const fileError = document.getElementById("file-error");
const maxSizeEl = document.getElementById("max-size");
const maxFilesEl = document.getElementById("max-files");
const progressEl = document.getElementById("upload-progress");

const BLOCKED_EXTENSIONS = new Set(["exe", "bat", "cmd", "com", "scr", "msi", "dll", "vbs", "ps1", "jar", "apk"]);

let checkoutLive = false;
let launchcutConfig = null;
let maxBytes = 50 * 1024 * 1024;
let maxFiles = 10;
let files = []; // { id, file }
// Server-side order created for the current form values; reused on retry so we never duplicate orders or uploads.
let session = null; // { key, checkout, uploaded: Set<fileId> }

function formatUsd(cents) {
  const v = cents / 100;
  return v % 1 === 0 ? "$" + v.toFixed(0) : "$" + v.toFixed(2);
}
function formatInr(paise) {
  return "₹" + Math.round(paise / 100).toLocaleString("en-IN");
}
function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1) + " MB";
  return Math.max(1, Math.round(bytes / 1024)) + " KB";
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
  if (orderPay.disabled && /…$/.test(orderPay.textContent)) return;
  orderPay.textContent = payLabel(selectedCurrency());
}
function showOrderError(message) {
  if (!orderError) return;
  orderError.hidden = !message;
  orderError.textContent = message || "";
}
function showFileError(message) {
  if (!fileError) return;
  fileError.hidden = !message;
  fileError.textContent = message || "";
}
function setProgress(percent) {
  if (!progressEl) return;
  progressEl.hidden = percent == null;
  if (percent == null) return;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  progressEl.setAttribute("aria-valuenow", String(clamped));
  progressEl.firstElementChild.style.width = clamped + "%";
}

function applyPricing() {
  if (!launchcutConfig) return;
  if (priceUsdEl) priceUsdEl.textContent = formatUsd(launchcutConfig.priceUsdCents);
  if (priceInrEl) priceInrEl.textContent = formatInr(launchcutConfig.priceInrPaise);
  const def = launchcutConfig.defaultCurrency || "USD";
  for (const input of orderForm?.querySelectorAll('input[name="currency"]') || []) {
    input.checked = input.value === def;
  }
  if (launchcutConfig.maxAttachmentBytes) maxBytes = launchcutConfig.maxAttachmentBytes;
  if (launchcutConfig.maxAttachmentFiles) maxFiles = launchcutConfig.maxAttachmentFiles;
  if (maxSizeEl) maxSizeEl.textContent = formatBytes(maxBytes);
  if (maxFilesEl) maxFilesEl.textContent = String(maxFiles);
  syncPayButton();
}
function setCheckoutEnabled(enabled) {
  checkoutLive = enabled;
  document.documentElement.classList.toggle("is-preview", !enabled);
  if (orderForm) orderForm.hidden = !enabled;
  if (orderPay) orderPay.disabled = !enabled;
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

/* ───────── Attachments ───────── */

function fileId(file) {
  return [file.name, file.size, file.lastModified].join(":");
}
function totalBytes() {
  return files.reduce((sum, item) => sum + item.file.size, 0);
}
function extensionOf(name) {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i + 1).toLowerCase();
}

function renderFiles() {
  fileList.textContent = "";
  for (const item of files) {
    const li = document.createElement("li");
    if (session?.uploaded.has(item.id)) li.classList.add("is-done");
    const name = document.createElement("span");
    name.className = "file-name";
    name.textContent = item.file.name;
    name.title = item.file.name;
    const meta = document.createElement("span");
    meta.className = "file-meta";
    meta.textContent = formatBytes(item.file.size);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "file-remove";
    remove.setAttribute("aria-label", "Remove " + item.file.name);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      files = files.filter((f) => f.id !== item.id);
      showFileError("");
      renderFiles();
    });
    li.append(name, meta, remove);
    fileList.append(li);
  }
  fileTotal.hidden = files.length === 0;
  fileTotal.textContent = files.length
    ? files.length + (files.length === 1 ? " file" : " files") + " · " + formatBytes(totalBytes()) + " of " + formatBytes(maxBytes)
    : "";
}

function addFiles(list) {
  const problems = [];
  for (const file of list) {
    const id = fileId(file);
    if (files.some((f) => f.id === id)) continue;
    if (BLOCKED_EXTENSIONS.has(extensionOf(file.name))) {
      problems.push(file.name + ": this file type is not accepted.");
      continue;
    }
    if (file.size === 0) {
      problems.push(file.name + ": the file is empty.");
      continue;
    }
    if (files.length >= maxFiles) {
      problems.push("You can attach up to " + maxFiles + " files.");
      break;
    }
    if (totalBytes() + file.size > maxBytes) {
      problems.push(file.name + " would exceed the " + formatBytes(maxBytes) + " total limit.");
      continue;
    }
    files.push({ id, file });
  }
  showFileError(problems.join(" "));
  renderFiles();
}

fileInput?.addEventListener("change", () => {
  addFiles([...fileInput.files]);
  fileInput.value = "";
});
for (const type of ["dragenter", "dragover"]) {
  dropzone?.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.add("is-over");
  });
}
for (const type of ["dragleave", "drop"]) {
  dropzone?.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-over");
  });
}
dropzone?.addEventListener("drop", (event) => {
  addFiles([...(event.dataTransfer?.files || [])]);
});

notesEl?.addEventListener("input", () => {
  if (notesCount) notesCount.textContent = String(notesEl.value.length);
});

function uploadFile(paymentId, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", API_V1 + "/public/launchcut/orders/" + encodeURIComponent(paymentId) + "/attachments");
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress(event.loaded, event.total);
    });
    xhr.addEventListener("load", () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body);
      const detail = typeof body.detail === "string" ? body.detail : null;
      reject(new Error(detail || (xhr.status === 413 ? "The files are too large." : "Could not upload " + file.name + ". Please try again.")));
    });
    xhr.addEventListener("error", () => reject(new Error("Could not upload " + file.name + ". Check your connection and try again.")));
    xhr.addEventListener("abort", () => reject(new Error("Upload cancelled.")));
    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });
}

async function uploadPendingFiles(checkout) {
  const pending = files.filter((item) => !session.uploaded.has(item.id));
  if (!pending.length) return;
  const total = pending.reduce((sum, item) => sum + item.file.size, 0);
  let done = 0;
  let index = 0;
  setProgress(0);
  for (const item of pending) {
    index += 1;
    orderPay.textContent = "Uploading " + index + " of " + pending.length + "…";
    await uploadFile(checkout.paymentId, item.file, (loaded) => setProgress(((done + loaded) / total) * 100));
    done += item.file.size;
    session.uploaded.add(item.id);
    renderFiles();
  }
  setProgress(100);
}

/* ───────── Checkout ───────── */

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

function formValues(fd) {
  return {
    name: (fd.get("name") || "").toString().trim(),
    email: (fd.get("email") || "").toString().trim(),
    productUrl: (fd.get("productUrl") || "").toString().trim(),
    notes: (fd.get("notes") || "").toString().trim(),
    currency: selectedCurrency(),
  };
}

async function ensureSession(values) {
  const key = JSON.stringify(values);
  const uploadedGone = session && [...session.uploaded].some((id) => !files.some((f) => f.id === id));
  if (session && session.key === key && !uploadedGone) return session.checkout;
  session = null;
  const checkoutRes = await fetch(API_V1 + "/public/launchcut/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: values.name || undefined,
      email: values.email,
      productUrl: values.productUrl,
      notes: values.notes || undefined,
      currency: values.currency,
    }),
  });
  const checkout = await checkoutRes.json().catch(() => ({}));
  if (!checkoutRes.ok) {
    const detail = Array.isArray(checkout.detail) ? "Please check the form and try again." : checkout.detail;
    throw new Error(detail || "Checkout could not start. Try again shortly.");
  }
  session = { key, checkout, uploaded: new Set() };
  renderFiles();
  return checkout;
}

orderForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!checkoutLive) return;
  const fd = new FormData(orderForm);
  if ((fd.get("website") || "").toString().trim()) return;
  if (!orderForm.reportValidity()) return;
  showOrderError("");
  orderPay.disabled = true;
  orderPay.textContent = "Starting checkout…";
  const values = formValues(fd);
  try {
    const checkout = await ensureSession(values);
    await uploadPendingFiles(checkout);
    if (!(await loadRazorpay())) throw new Error("Could not load the payment form.");
    orderPay.textContent = "Opening payment…";
    const rzp = new Razorpay({
      key: checkout.keyId,
      amount: checkout.amountPaise,
      currency: checkout.currency,
      name: "LaunchCut",
      description: "30-second launch video",
      order_id: checkout.orderId,
      prefill: { email: values.email, name: values.name },
      remember_customer: false,      notes: { productUrl: values.productUrl },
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
            window.location.href = "order-complete.html?email=" + encodeURIComponent(values.email);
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
          setProgress(null);
          syncPayButton();
        },
      },
    });
    orderPay.disabled = false;
    setProgress(null);
    syncPayButton();
    rzp.open();
  } catch (reason) {
    showOrderError(reason instanceof Error ? reason.message : "Checkout failed.");
    orderPay.disabled = false;
    setProgress(null);
    syncPayButton();
  }
});

void initCheckoutPage().then(() => trackMarketing("page_view"));
