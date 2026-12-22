import Head from "next/head";
import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/router";
import { withPageAuthRequired } from "@auth0/nextjs-auth0";

/* -------------------- Types -------------------- */
type Kiosk = { kiosk_id: string; kiosk_name: string };

type KioskMetricsRow = {
  kiosk_id: string;
  engagementStart: number;
  productImpression: number;
  coreActivityCompletion: number;
  userFulfillment: number;
  totalRestarts: number;
  totalSessionVolume: number;
  replayIntensity: number;
  medianSessionDwellTimeSec: number;
  wallpaperDownloads: number;
  learnMoreClicks: number;
  funnel: {
    prompt_1: number;
    prompt_2: number;
    prompt_3: number;
    campaign: number;
    selection: number;
    fulfillment: number;
    downloaded: number;
  };
  categoryCounts: Record<string, number>;
};

type MetricsResponse = {
  totals: KioskMetricsRow;
  rows: KioskMetricsRow[];
};

const TABS = [
  { id: "kiosk", label: "Kiosk" },
  { id: "byod", label: "BYOD" },
];

/* -------------------- Helpers -------------------- */
function fmtPct(x: number) {
  return `${(x * 100).toFixed(1)}%`;
}

function fmtDropOff(prev: number, curr: number) {
  if (!prev || prev <= 0) return "0%";
  const drop = Math.max(0, Math.round(((prev - curr) / prev) * 100));
  return `-${drop}%`;
}

function formatCategorySummary(counts: Record<string, number>) {
  const entries = Object.entries(counts || {});
  if (entries.length === 0) return "-";
  const total = entries.reduce((sum, [, c]) => sum + c, 0);
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([label, c]) => `${label}: ${Math.round((c / total) * 100)}% (${c})`)
    .join(" · ");
}

/* -------------------- Page -------------------- */
export default function DashboardPage() {
  const router = useRouter();

  const activeTab = typeof router.query.tab === "string" ? router.query.tab : "kiosk";
  const date_from = typeof router.query.date_from === "string" ? router.query.date_from : "";
  const date_to = typeof router.query.date_to === "string" ? router.query.date_to : "";

  const [data, setData] = useState<MetricsResponse | null>(null);
  const [kiosks, setKiosks] = useState<Kiosk[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/kiosks")
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        if (Array.isArray(list)) setKiosks(list);
      })
      .catch(() => {});
  }, []);

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("experience", activeTab);
      if (date_from) qs.set("start_date", `${date_from}T00:00:00Z`);
      if (date_to) qs.set("end_date", `${date_to}T23:59:59Z`);

      const res = await fetch(`/api/metrics?${qs.toString()}`);
      if (!res.ok) throw new Error(`API Fetch Failed (${res.status})`);
      const json: MetricsResponse = await res.json();
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [activeTab, date_from, date_to]);

  useEffect(() => {
    if (!router.isReady) return;
    loadMetrics();
  }, [router.isReady, loadMetrics]);

  const handleFilterChange = (updates: Record<string, string | undefined>) => {
    const currentQuery: Record<string, string | string[] | undefined> = {
      ...router.query,
      ...updates,
    };

    Object.keys(currentQuery).forEach((key) => {
      if (!currentQuery[key]) {
        delete currentQuery[key];
      }
    });

    router.push({ pathname: "/", query: currentQuery }, undefined, { shallow: true });
  };

  const handleDownloadCSV = async () => {
    try {
      const qs = new URLSearchParams();
      qs.set("experience", activeTab);
      if (date_from) qs.set("start_date", `${date_from}T00:00:00Z`);
      if (date_to) qs.set("end_date", `${date_to}T23:59:59Z`);

      const response = await fetch(`/api/csv?${qs.toString()}`);
      if (!response.ok) throw new Error("Failed to generate CSV");

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `kiosk_metrics_${activeTab}_${new Date().toISOString().split("T")[0]}.csv`
      );
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      alert("There was an error downloading the CSV.");
    }
  };

  if (error) {
    return (
      <main className="p-8 text-red-600 bg-red-50 min-h-screen">
        <h1 className="text-2xl font-bold mb-4">Dashboard Error</h1>
        <pre>{error}</pre>
      </main>
    );
  }

  const totals = data?.totals;
  const rows = data?.rows ?? [];
  const sortedRows = [...rows].sort((a, b) =>
    String(a.kiosk_id ?? "").localeCompare(String(b.kiosk_id ?? ""), undefined, {
      sensitivity: "base",
    })
  );

  const funnelStages = totals
    ? [
        { label: "Prompt 1", count: totals.funnel.prompt_1, prev: totals.engagementStart },
        { label: "Prompt 2", count: totals.funnel.prompt_2, prev: totals.funnel.prompt_1 },
        { label: "Prompt 3", count: totals.funnel.prompt_3, prev: totals.funnel.prompt_2 },
        { label: "Campaign", count: totals.funnel.campaign, prev: totals.funnel.prompt_3 },
        { label: "Selection", count: totals.funnel.selection, prev: totals.funnel.campaign },
        { label: "Fulfillment", count: totals.funnel.fulfillment, prev: totals.funnel.selection },
        { label: "Downloads", count: totals.funnel.downloaded, prev: totals.funnel.fulfillment },
      ]
    : [];

  return (
    <>
      <Head>
        <title>Capital One Winter 2027 Data Tracking</title>
      </Head>
      <main className="min-h-screen bg-gray-50 font-sans text-gray-900 pb-12">
        <div className="mx-auto max-w-[1400px] px-6 py-8">
          {/* Header (Matches original layout) */}
          <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <h1 className="text-4xl font-bold tracking-tight text-gray-900">
              Experience Dashboard
            </h1>
            <div className="flex gap-4 items-end">
              <div className="flex flex-col">
                <label className="text-xs text-gray-600">From</label>
                <input
                  type="date"
                  value={date_from}
                  onChange={(e) => handleFilterChange({ date_from: e.target.value || undefined })}
                  className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm shadow-sm"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-xs text-gray-600">To</label>
                <input
                  type="date"
                  value={date_to}
                  onChange={(e) => handleFilterChange({ date_to: e.target.value || undefined })}
                  className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm shadow-sm"
                />
              </div>

              <button
                onClick={handleDownloadCSV}
                className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 transition-colors"
              >
                Download CSV
              </button>
            </div>
          </header>

          {/* Kiosk vs BYOD Tabs */}
          <div className="mb-8 border-b border-gray-200">
            <nav className="-mb-px flex space-x-8">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => handleFilterChange({ tab: tab.id })}
                  className={`whitespace-nowrap border-b-2 py-4 px-1 text-sm font-medium ${
                    activeTab === tab.id
                      ? "border-blue-500 text-blue-600"
                      : "border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>

          {loading && !totals ? (
            <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-500 shadow-sm">
              Loading metrics...
            </div>
          ) : (
            totals && (
              <>
                {/* Top Summary Cards (All Total Data) */}
                <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Card title="Engagement Start" value={totals.engagementStart} />
                  <Card
                    title="Product Impression"
                    value={totals.productImpression}
                    rate={
                      totals.engagementStart
                        ? totals.productImpression / totals.engagementStart
                        : 0
                    }
                  />
                  <Card
                    title="Core Activity Completed"
                    value={totals.coreActivityCompletion}
                    rate={
                      totals.engagementStart
                        ? totals.coreActivityCompletion / totals.engagementStart
                        : 0
                    }
                  />
                  {activeTab !== 'byod' && (
                    <Card
                      title="User Fulfillment"
                      value={totals.userFulfillment}
                      rate={
                        totals.coreActivityCompletion
                          ? totals.userFulfillment / totals.coreActivityCompletion
                          : 0
                      }
                    />
                  )}
                  <Card
                    title="Wallpaper Downloads"
                    value={activeTab !== 'byod' ? totals.wallpaperDownloads : totals.userFulfillment}
                    rate={
                      totals.coreActivityCompletion
                        ? (activeTab !== 'byod' ? totals.wallpaperDownloads : totals.userFulfillment) / totals.coreActivityCompletion
                        : 0
                    }
                  />
                  <Card
                    title="Total Session Volume"
                    value={totals.totalSessionVolume}
                    subtext={`${totals.engagementStart} starts + ${totals.totalRestarts} restarts`}
                  />
                  <Card
                    title="Replay Intensity"
                    value={`${totals.replayIntensity.toFixed(2)}x`}
                    subtext="(Starts + Restarts) / Starts"
                  />
                  <Card
                    title="Median Dwell Time"
                    value={`${totals.medianSessionDwellTimeSec}s`}
                    subtext="Ended sessions"
                  />
                  <Card
                    title="Learn More Clicks"
                    value={totals.learnMoreClicks}
                    // subtext={`${totals.wallpaperDownloads} wallpapers saved`}
                  />
                </div>

                {/* Combined Total Funnel Drop-Off & Category Breakdown Cards */}
                <div className="mb-8 grid gap-4 lg:grid-cols-3">
                  {/* Step-by-Step Funnel Drop-Off (Total) */}
                  <div className="lg:col-span-2 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                    <div className="text-sm font-medium text-gray-500 mb-3">
                      Total Funnel Step-by-Step Drop-Off
                    </div>
                    <div className={`grid grid-cols-2 sm:grid-cols-4 ${activeTab !== 'byod' ? 'lg:grid-cols-7' : 'lg:grid-cols-6'} gap-3`}>
                      {funnelStages.map((stage, idx) => {
                        const pctOfStarts = totals.engagementStart
                          ? Math.round((stage.count / totals.engagementStart) * 100)
                          : 0;
                        if (activeTab === 'byod' && stage.label === 'Downloads') {return;}
                        return (
                          <div
                            key={stage.label}
                            className="rounded-xl border border-gray-100 bg-gray-50 p-3"
                          >
                            <div className="text-xs font-medium text-gray-500">{(stage.label === 'Fulfillment' && activeTab === 'byod' ? 'Downloads' : stage.label)}</div>
                            <div className="text-2xl font-bold tabular-nums text-gray-900 mt-1">
                              {stage.count}
                            </div>
                            <div className="flex items-center justify-between text-xs mt-1">
                              <span className="font-medium text-blue-600">{pctOfStarts}%</span>
                              {idx > 0 && (
                                <span className="text-red-600">
                                  {fmtDropOff(stage.prev, stage.count)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Category Selection Breakdown (Total) */}
                  <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
                    <div className="text-sm font-medium text-gray-500 mb-3">
                      Total Category Selection Breakdown
                    </div>
                    {Object.keys(totals.categoryCounts).length === 0 ? (
                      <div className="text-sm text-gray-400">No category selections yet.</div>
                    ) : (
                      <div className="space-y-2.5">
                        {(() => {
                          const totalCats = Object.values(totals.categoryCounts).reduce(
                            (a, b) => a + b,
                            0
                          );
                          return Object.entries(totals.categoryCounts)
                            .sort((a, b) => b[1] - a[1])
                            .map(([cat, count]) => {
                              const pct = totalCats ? Math.round((count / totalCats) * 100) : 0;
                              return (
                                <div key={cat}>
                                  <div className="flex justify-between text-xs mb-1">
                                    <span className="font-medium text-gray-800">{cat}</span>
                                    <span className="tabular-nums text-gray-600">
                                      <strong className="text-blue-600">{pct}%</strong> ({count})
                                    </span>
                                  </div>
                                  <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                                    <div
                                      className="h-full bg-blue-600 rounded-full"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            });
                        })()}
                      </div>
                    )}
                  </div>
                </div>

                {/* Per-Location Breakdown Table (Matches original table underneath) */}
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-md">
                  <table className="min-w-full text-sm text-left">
                    <thead className="bg-gray-100 text-gray-700 uppercase tracking-wide text-xs">
                      <tr>
                        <th className="p-4">Location / Source ID</th>
                        <th className="p-4 text-right">Starts</th>
                        <th className="p-4 text-right">Product Impr.</th>
                        <th className="p-4 text-right">Completed</th>
                        <th className="p-4 text-right">{activeTab !== 'byod' ? 'Fulfillment' : 'Downloads'}</th>
                        {activeTab !== 'byod' && (
                          <th className="p-4 text-right">Downloads</th>
                        )}
                        <th className="p-4 text-right border-l border-gray-300">Session Vol.</th>
                        <th className="p-4 text-right">Replay Int.</th>
                        <th className="p-4 text-right">Median Dwell</th>
                        <th className="p-4 text-right border-l border-gray-300">
                          Funnel (P1 → P2 → P3 → Load → Sel → {activeTab !== 'byod' ? 'Ful → Dwn' : 'Dwn'})
                        </th>
                        <th className="p-4 border-l border-gray-300">Category Breakdown</th>
                        {/* <th className="p-4 text-right border-l border-gray-300">Downloads</th> */}
                        <th className="p-4 text-right">Learn More</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {sortedRows.map((r) => {
                        const matchedKiosk = kiosks.find((k) => k.kiosk_id === r.kiosk_id);
                        const displayName = matchedKiosk
                          ? matchedKiosk.kiosk_name
                          : r.kiosk_id;

                        return (
                          <tr key={r.kiosk_id} className="hover:bg-gray-50">
                            <td className="p-4">
                              <div className="font-medium text-gray-900">{displayName}</div>
                              <div className="text-xs text-gray-400">{r.kiosk_id}</div>
                            </td>
                            <td className="p-4 text-right tabular-nums">{r.engagementStart}</td>
                            <td className="p-4 text-right tabular-nums">{r.productImpression}</td>
                            <td className="p-4 text-right tabular-nums">
                              {r.coreActivityCompletion}
                            </td>
                            <td className="p-4 text-right tabular-nums">{r.userFulfillment}</td>
                            {activeTab !== 'byod' && (
                              <td className="p-4 text-right tabular-nums">{r.wallpaperDownloads}</td>
                            )}
                            <td className="p-4 text-right border-l border-gray-100 tabular-nums">
                              {r.totalSessionVolume}
                            </td>
                            <td className="p-4 text-right tabular-nums">
                              {r.replayIntensity.toFixed(2)}x
                            </td>
                            <td className="p-4 text-right tabular-nums">
                              {r.medianSessionDwellTimeSec}s
                            </td>
                            <td className="p-4 text-right border-l border-gray-100 tabular-nums text-xs text-gray-700 whitespace-nowrap">
                              {r.funnel.prompt_1} → {r.funnel.prompt_2} → {r.funnel.prompt_3} →{" "}
                              {r.funnel.campaign} → {r.funnel.selection} → {activeTab !== 'byod' ? r.funnel.fulfillment + ' → ' + r.funnel.downloaded : r.funnel.fulfillment}
                            </td>
                            <td className="p-4 border-l border-gray-100 text-xs text-gray-700">
                              {formatCategorySummary(r.categoryCounts)}
                            </td>
                            {/* <td className="p-4 text-right border-l border-gray-100 tabular-nums font-medium text-blue-600"> */}
                              {/* {r.wallpaperDownloads} */}
                            {/* </td> */}
                            <td className="p-4 text-right tabular-nums font-medium text-blue-600">
                              {r.learnMoreClicks}
                            </td>
                          </tr>
                        );
                      })}
                      {sortedRows.length === 0 && (
                        <tr>
                          <td colSpan={12} className="p-8 text-center text-gray-500">
                            No data found for this tab and date range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}
        </div>
      </main>
    </>
  );
}

/* -------------------- UI Components -------------------- */
function Card({
  title,
  value,
  rate,
  subtext,
}: {
  title: string;
  value: number | string;
  rate?: number;
  subtext?: string;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between mb-1">
        <div className="text-sm font-medium text-gray-500">{title}</div>
        {rate !== undefined && <div className="text-xs text-gray-400">Rate</div>}
      </div>
      <div className="flex items-end justify-between">
        <div className="text-3xl font-bold tabular-nums text-gray-900">{value}</div>
        {rate !== undefined && (
          <div className="text-lg font-medium text-blue-600">{fmtPct(rate)}</div>
        )}
      </div>
      {subtext && <div className="text-xs text-gray-400 mt-1">{subtext}</div>}
    </div>
  );
}

// Uncomment when deploying to Vercel with Auth0 configured:
export const getServerSideProps = withPageAuthRequired();
