"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clapperboard, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import adminApi from "@/api/endpoints/admin.api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { LaunchCutPricing } from "@/types/admin";

function minorToMajor(minor: number, currency: "USD" | "INR") {
  const value = minor / 100;
  return currency === "USD" ? value.toFixed(2) : String(Math.round(value));
}

function majorToMinor(value: string, currency: "USD" | "INR") {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`Enter a valid ${currency} amount.`);
  return Math.round(parsed * 100);
}

export default function AdminLaunchCutPricing() {
  const [data, setData] = useState<LaunchCutPricing | null>(null);
  const [usd, setUsd] = useState("");
  const [inr, setInr] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState<"USD" | "INR">("USD");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const row = await adminApi.getLaunchCutPricing();
      setData(row);
      setUsd(minorToMajor(row.priceUsdCents, "USD"));
      setInr(minorToMajor(row.priceInrPaise, "INR"));
      setDefaultCurrency(row.defaultCurrency);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    if (busy.current || saving) return;
    busy.current = true;
    setSaving(true);
    try {
      const row = await adminApi.updateLaunchCutPricing({
        priceUsdCents: majorToMinor(usd, "USD"),
        priceInrPaise: majorToMinor(inr, "INR"),
        defaultCurrency,
      });
      setData(row);
      toast.success("LaunchCut checkout prices updated");
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : "Could not save LaunchCut pricing");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function reset() {
    if (busy.current || saving) return;
    busy.current = true;
    setSaving(true);
    try {
      const row = await adminApi.resetLaunchCutPricing();
      setData(row);
      setUsd(minorToMajor(row.priceUsdCents, "USD"));
      setInr(minorToMajor(row.priceInrPaise, "INR"));
      setDefaultCurrency(row.defaultCurrency);
      toast.success("LaunchCut prices reset to environment defaults");
    } catch {
      toast.error("Could not reset LaunchCut pricing");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="launchcut-pricing-heading" className="space-y-4 border-t border-border pt-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="launchcut-pricing-heading" className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <Clapperboard className="size-5" aria-hidden />
            LaunchCut one-time video
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Checkout prices for launch-cut.com in USD and INR. Changes apply immediately to new orders. Use low INR amounts for Razorpay test mode.
          </p>
        </div>
        <Button variant="outline" disabled={loading || saving} onClick={() => void load()}><RefreshCw className="mr-2 size-4" aria-hidden />Refresh</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">LaunchCut pricing could not be loaded.</p>}
      {loading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : data ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              <h3>Checkout amounts</h3>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {data.isOverride ? (
              <p className="text-xs text-muted-foreground">Admin override active. Environment defaults: ${minorToMajor(data.envPriceUsdCents, "USD")} USD · ₹{minorToMajor(data.envPriceInrPaise, "INR")} INR.</p>
            ) : (
              <p className="text-xs text-muted-foreground">Using environment defaults. Saving creates an admin override.</p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="lc-usd">Price (USD)</Label>
                <Input id="lc-usd" inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} disabled={saving} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="lc-inr">Price (INR)</Label>
                <Input id="lc-inr" inputMode="decimal" value={inr} onChange={(e) => setInr(e.target.value)} disabled={saving} />
              </div>
            </div>
            <div className="space-y-2 max-w-xs">
              <Label htmlFor="lc-default">Default currency on site</Label>
              <Select value={defaultCurrency} onValueChange={(v) => setDefaultCurrency(v as "USD" | "INR")} disabled={saving}>
                <SelectTrigger id="lc-default"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="USD">USD (international)</SelectItem>
                  <SelectItem value="INR">INR (India)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save LaunchCut prices"}</Button>
              <Button variant="outline" disabled={saving || !data.isOverride} onClick={() => void reset()}>Reset to environment defaults</Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}