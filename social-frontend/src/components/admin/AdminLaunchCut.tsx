"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clapperboard, RefreshCw } from "lucide-react";
import adminApi from "@/api/endpoints/admin.api";
import { PageHeader } from "@/components/layouts/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { selectAccessToken, selectUser } from "@/features/auth/authSlice";
import { useAppSelector } from "@/store/hooks";
import type { LaunchCutAttentionFilter, LaunchCutOverview } from "@/types/admin";
import AdminLaunchCutPricing from "./AdminLaunchCutPricing";
import LaunchCutOrdersPanel from "./launchcut/LaunchCutOrdersPanel";
import LaunchCutOverviewPanel from "./launchcut/LaunchCutOverviewPanel";

type TabKey = "overview" | "orders" | "payments" | "pricing";

export default function AdminLaunchCut() {
  const user = useAppSelector(selectUser);
  const token = useAppSelector(selectAccessToken);
  if (!user?.isPlatformAdmin) return <p role="alert">Platform administrator access is required.</p>;
  return <LaunchCutContent key={`${user.id}:${token}`} />;
}

function LaunchCutContent() {
  const [tab, setTab] = useState<TabKey>("overview");
  const [overview, setOverview] = useState<LaunchCutOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [jump, setJump] = useState<{ attention: LaunchCutAttentionFilter | "all"; nonce: number }>({ attention: "all", nonce: 0 });
  const requestId = useRef(0);

  const loadOverview = useCallback((signal?: AbortSignal) => {
    const id = ++requestId.current;
    setLoading(true);
    setError(false);
    return adminApi.getLaunchCutOverview(signal).then((data) => {
      if (id === requestId.current) setOverview(data);
    }).catch(() => {
      if (id === requestId.current && !signal?.aborted) setError(true);
    }).finally(() => {
      if (id === requestId.current && !signal?.aborted) setLoading(false);
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadOverview(controller.signal);
    return () => {
      ++requestId.current;
      controller.abort();
    };
  }, [loadOverview, reloadKey]);

  const refresh = () => setReloadKey((value) => value + 1);
  const openOrders = (attention: LaunchCutAttentionFilter | "all" = "all") => {
    setJump((current) => ({ attention, nonce: current.nonce + 1 }));
    setTab("orders");
  };

  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader icon={Clapperboard} title="LaunchCut" description="Orders, payments, customer notes and files, and performance for launch-cut.com." />
        <Button variant="outline" disabled={loading} onClick={refresh}><RefreshCw className="mr-2 size-4" aria-hidden />Refresh LaunchCut</Button>
      </header>

      <Tabs value={tab} onValueChange={(value) => setTab(value as TabKey)} className="space-y-6">
        <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-auto" aria-label="LaunchCut sections">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="orders">Orders</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="pricing">Pricing</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm"><p>LaunchCut analytics could not be loaded. {overview ? "Showing previously loaded data; it may be out of date." : "No totals are available."}</p><Button variant="outline" disabled={loading} onClick={refresh}>Retry LaunchCut analytics</Button></div> : null}
          {loading && overview ? <p role="status" className="text-sm text-muted-foreground">Refreshing LaunchCut analytics… Showing previously loaded data.</p> : null}
          {loading && !overview ? (
            <div role="status" aria-label="Loading LaunchCut analytics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-32 rounded-xl" />)}</div>
          ) : overview ? <LaunchCutOverviewPanel data={overview} onOpenOrders={openOrders} /> : null}
        </TabsContent>

        <TabsContent value="orders">
          <LaunchCutOrdersPanel key={`orders-${jump.nonce}`} mode="orders" initialAttention={jump.attention} reloadKey={reloadKey} onChanged={() => void loadOverview()} />
        </TabsContent>
        <TabsContent value="payments">
          <LaunchCutOrdersPanel mode="payments" reloadKey={reloadKey} onChanged={() => void loadOverview()} />
        </TabsContent>
        <TabsContent value="pricing">
          <AdminLaunchCutPricing />
        </TabsContent>
      </Tabs>
    </div>
  );
}
