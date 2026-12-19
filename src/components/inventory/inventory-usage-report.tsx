"use client"

import { useState, useMemo, useCallback } from "react"
import { useQuery, keepPreviousData } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { useDebounce } from "@/hooks"
import { formatCurrency, formatDate } from "@/lib/utils"
import {
  exportInventoryUsageXLSX,
  type UsageItemRecord,
  type UsageMovementRecord,
  type IncomingMovementRecord,
  type WorkOrderBreakdownRecord,
} from "@/lib/export-inventory-usage"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { StatusBadge } from "@/components/ui/status-badge"
import {
  Package,
  Download,
  Search,
  Filter,
  Building2,
  ClipboardList,
  TrendingDown,
  TrendingUp,
  Layers,
  Wallet,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  ListChecks,
  ExternalLink,
} from "lucide-react"

function getMonthString(offsetMonths = 0): string {
  const now = new Date()
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offsetMonths, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

function getTodayString(daysOffset = 0): string {
  const now = new Date()
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysOffset))
  return d.toISOString().slice(0, 10)
}

interface InventoryUsageReportProps {
  compactHeader?: boolean
}

interface InventoryUsageApiResponse {
  usage: UsageItemRecord[]
  incomingMovements?: IncomingMovementRecord[]
  workOrderBreakdown: WorkOrderBreakdownRecord[]
  summary: {
    totalMaterialsUsed: number
    totalItemsListed: number
    totalMovements: number
    totalIncomingMovements?: number
    totalWorkOrders: number
    totalVendors: number
    totalQuantityUsed: number
    totalQuantityAdded?: number
    totalUsageValue: number
    totalOpeningValue: number
    totalAddedValue: number
    totalClosingValue: number
  }
  filters: {
    categories: string[]
    vendors: string[]
    workOrders: Array<{ id: string; workOrderId: string; customerName: string }>
  }
  range: {
    period: string
    month: string | null
    startDate: string
    endDate: string
    label: string
  }
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export function InventoryUsageReport({ compactHeader = false }: InventoryUsageReportProps) {
  const router = useRouter()

  const [period, setPeriod] = useState<string>("month")
  const [month, setMonth] = useState<string>(() => getMonthString(0))
  const [startDate, setStartDate] = useState<string>(() => `${getMonthString(0)}-01`)
  const [endDate, setEndDate] = useState<string>(() => getTodayString(0))
  const [category, setCategory] = useState<string>("")
  const [workOrderId, setWorkOrderId] = useState<string>("")
  const [vendor, setVendor] = useState<string>("")
  const [search, setSearch] = useState<string>("")
  const [includeUnused, setIncludeUnused] = useState<boolean>(false)
  const [page, setPage] = useState<number>(1)
  const [viewMode, setViewMode] = useState<"materials" | "workOrders" | "incoming" | "transactions">("materials")
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({})
  const [exporting, setExporting] = useState<boolean>(false)

  const debouncedSearch = useDebounce(search, 300)

  const buildQueryString = useCallback(
    (forExport = false) => {
      const params = new URLSearchParams()
      params.set("period", period)
      if (period === "month") params.set("month", month)
      if (period === "custom") {
        if (startDate) params.set("startDate", startDate)
        if (endDate) params.set("endDate", endDate)
      }
      if (category) params.set("category", category)
      if (workOrderId) params.set("workOrderId", workOrderId)
      if (vendor) params.set("vendor", vendor)
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim())
      if (includeUnused) params.set("includeUnused", "true")
      if (forExport) {
        params.set("export", "true")
      } else {
        params.set("page", String(page))
        params.set("limit", "25")
      }
      return params.toString()
    },
    [period, month, startDate, endDate, category, workOrderId, vendor, debouncedSearch, includeUnused, page]
  )

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      "inventory-usage",
      period,
      month,
      startDate,
      endDate,
      category,
      workOrderId,
      vendor,
      debouncedSearch,
      includeUnused,
      page,
    ],
    queryFn: () => api.get<InventoryUsageApiResponse>(`/inventory/usage?${buildQueryString(false)}`),
    staleTime: 15000,
    placeholderData: keepPreviousData,
  })

  const usage = useMemo(() => data?.usage || [], [data])
  const incomingMovements = useMemo(() => data?.incomingMovements || [], [data])
  const workOrderBreakdown = data?.workOrderBreakdown || []
  const summary = data?.summary || {
    totalMaterialsUsed: 0,
    totalItemsListed: 0,
    totalMovements: 0,
    totalIncomingMovements: 0,
    totalWorkOrders: 0,
    totalVendors: 0,
    totalQuantityUsed: 0,
    totalQuantityAdded: 0,
    totalUsageValue: 0,
    totalOpeningValue: 0,
    totalAddedValue: 0,
    totalClosingValue: 0,
  }
  const filterOptions = data?.filters || { categories: [], vendors: [], workOrders: [] }
  const range = data?.range || { period, month, startDate: "", endDate: "", label: month }
  const pagination = data?.pagination

  const hasActiveFilters = Boolean(category || workOrderId || vendor || search.trim() || includeUnused)

  const resetFilters = () => {
    setCategory("")
    setWorkOrderId("")
    setVendor("")
    setSearch("")
    setIncludeUnused(false)
    setPage(1)
  }

  const allTransactions = useMemo(() => {
    const rows: { item: UsageItemRecord; mv: UsageMovementRecord }[] = []
    for (const item of usage) {
      for (const mv of item.movements || []) {
        rows.push({ item, mv })
      }
    }
    return rows.sort((a, b) => new Date(b.mv.createdAt).getTime() - new Date(a.mv.createdAt).getTime())
  }, [usage])

  const handleExportXLSX = useCallback(async () => {
    try {
      setExporting(true)
      const fullData = await api.get<InventoryUsageApiResponse>(`/inventory/usage?${buildQueryString(true)}`)
      if (!fullData?.usage?.length && !fullData?.incomingMovements?.length) {
        toast.info("No inventory records match the current filters")
        return
      }
      const selectedWo = filterOptions.workOrders.find((w) => w.id === workOrderId)
      await exportInventoryUsageXLSX({
        usage: fullData.usage,
        incomingMovements: fullData.incomingMovements || [],
        workOrderBreakdown: fullData.workOrderBreakdown || [],
        summary: fullData.summary,
        range: fullData.range,
        appliedFilters: {
          category: category || undefined,
          vendor: vendor || undefined,
          workOrderLabel: selectedWo ? `${selectedWo.workOrderId} (${selectedWo.customerName})` : undefined,
          search: debouncedSearch.trim() || undefined,
          includeUnused,
        },
      })
      toast.success("Inventory usage report downloaded")
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to export inventory usage report"
      toast.error(msg)
    } finally {
      setExporting(false)
    }
  }, [buildQueryString, filterOptions.workOrders, workOrderId, category, vendor, debouncedSearch, includeUnused])

  const toggleExpand = (itemId: string) => {
    setExpandedItems((prev) => ({ ...prev, [itemId]: !(prev[itemId] ?? true) }))
  }

  return (
    <div className="space-y-6">
      {/* Header Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          {!compactHeader ? (
            <>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Inventory Usage & Valuation Report</h1>
              <p className="text-xs sm:text-sm text-gray-500 mt-1">
                Opening stock before period, consumption across work orders, vendor tracking, and AED valuation
              </p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-semibold text-gray-900">Monthly Inventory Usage & Valuation</h2>
              <p className="text-xs text-gray-500">
                Showing {range.label} ({range.startDate} to {range.endDate})
              </p>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={handleExportXLSX}
            disabled={exporting || isLoading}
          >
            <Download className="h-4 w-4 mr-1.5" />
            {exporting ? "Preparing Excel..." : "Download Excel Report (.xlsx)"}
          </Button>
        </div>
      </div>

      {/* Filters Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-gray-700">
              <Filter className="h-4 w-4 text-[#4F8EF7]" />
              Report Filters
              {range.label && (
                <Badge variant="primary" className="ml-1 font-normal">
                  {range.label}
                </Badge>
              )}
              {isFetching && !isLoading && (
                <span className="text-xs font-normal text-gray-400">Updating...</span>
              )}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={period === "month" && month === getMonthString(0) ? "secondary" : "outline"}
                size="sm"
                onClick={() => {
                  setPeriod("month")
                  setMonth(getMonthString(0))
                  setPage(1)
                }}
              >
                This Month
              </Button>
              <Button
                type="button"
                variant={period === "month" && month === getMonthString(-1) ? "secondary" : "outline"}
                size="sm"
                onClick={() => {
                  setPeriod("month")
                  setMonth(getMonthString(-1))
                  setPage(1)
                }}
              >
                Last Month
              </Button>
              {hasActiveFilters && (
                <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
                  <RotateCcw className="h-3.5 w-3.5 mr-1" /> Reset
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Period Mode */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-500">Timeframe Mode</label>
              <Select
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value)
                  setPage(1)
                }}
                options={[
                  { value: "month", label: "Specific Month" },
                  { value: "custom", label: "Custom Date Range" },
                  { value: "daily", label: "Last 30 Days (Daily)" },
                  { value: "weekly", label: "Last 90 Days (Weekly)" },
                  { value: "monthly", label: "Last 12 Months" },
                ]}
              />
            </div>

            {/* Month Picker or Custom Dates */}
            {period === "month" && (
              <div className="space-y-1">
                <label className="text-xs font-medium text-gray-500">Select Month</label>
                <input
                  type="month"
                  value={month}
                  onChange={(e) => {
                    if (e.target.value) {
                      setMonth(e.target.value)
                      setPage(1)
                    }
                  }}
                  className="flex h-10 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8EF7]"
                />
              </div>
            )}

            {period === "custom" && (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-500">From Date</label>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-gray-500">To Date</label>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>
              </>
            )}

            {/* Category */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-500">Category</label>
              <Select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value)
                  setPage(1)
                }}
                options={[
                  { value: "", label: "All Categories" },
                  ...filterOptions.categories.map((c: string) => ({ value: c, label: c })),
                ]}
              />
            </div>

            {/* Vendor */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-500">Vendor / Supplier</label>
              <Select
                value={vendor}
                onChange={(e) => {
                  setVendor(e.target.value)
                  setPage(1)
                }}
                options={[
                  { value: "", label: "All Vendors" },
                  ...filterOptions.vendors.map((v: string) => ({ value: v, label: v })),
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
            {/* Work Order */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-500">Work Order</label>
              <Select
                value={workOrderId}
                onChange={(e) => {
                  setWorkOrderId(e.target.value)
                  setPage(1)
                }}
                options={[
                  { value: "", label: "All Work Orders" },
                  ...filterOptions.workOrders.map((wo) => ({
                    value: wo.id,
                    label: `${wo.workOrderId}${wo.customerName ? ` — ${wo.customerName}` : ""}`,
                  })),
                ]}
              />
            </div>

            {/* Search */}
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-500">Search Material, SKU, WO, Customer, Vendor</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  placeholder="Search e.g. MDF, WO-001, supplier..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    setPage(1)
                  }}
                  className="pl-9"
                />
              </div>
            </div>

            {/* Include Unused Toggle */}
            <div className="flex items-center h-10">
              <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeUnused}
                  onChange={(e) => {
                    setIncludeUnused(e.target.checked)
                    setPage(1)
                  }}
                  className="h-4 w-4 rounded border-gray-300 text-[#4F8EF7] focus:ring-[#4F8EF7]"
                />
                <span>Include items with 0 usage (show full opening/closing stock)</span>
              </label>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Valuation KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-gray-500">Before Start (Opening)</span>
              <Layers className="h-4 w-4 text-[#4F8EF7]" />
            </div>
            <p className="text-xl font-bold text-gray-900">{formatCurrency(summary.totalOpeningValue)}</p>
            <p className="text-xs text-gray-400 mt-1">Stock value before {range.startDate || "period start"}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-gray-500">Total Used (Period)</span>
              <TrendingDown className="h-4 w-4 text-[#F45D5D]" />
            </div>
            <p className="text-xl font-bold text-[#F45D5D]">{formatCurrency(summary.totalUsageValue)}</p>
            <p className="text-xs text-gray-400 mt-1">
              {summary.totalQuantityUsed} units across {summary.totalMaterialsUsed} materials
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-gray-500">Stock Added (In)</span>
              <TrendingUp className="h-4 w-4 text-[#36B37E]" />
            </div>
            <p className="text-xl font-bold text-[#36B37E]">{formatCurrency(summary.totalAddedValue)}</p>
            <p className="text-xs text-gray-400 mt-1">
              {summary.totalQuantityAdded ?? 0} units ({summary.totalIncomingMovements ?? 0} entries) in period
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-gray-500">End Balance (Closing)</span>
              <Wallet className="h-4 w-4 text-[#8B5CF6]" />
            </div>
            <p className="text-xl font-bold text-gray-900">{formatCurrency(summary.totalClosingValue)}</p>
            <p className="text-xs text-gray-400 mt-1">Remaining as of {range.endDate || "period end"}</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-gray-500">Work Orders & Vendors</span>
              <ClipboardList className="h-4 w-4 text-[#FFB648]" />
            </div>
            <p className="text-xl font-bold text-gray-900">
              {summary.totalWorkOrders} <span className="text-sm font-normal text-gray-500">WOs</span>
              <span className="mx-1.5 text-gray-300">|</span>
              {summary.totalVendors} <span className="text-sm font-normal text-gray-500">Vendors</span>
            </p>
            <p className="text-xs text-gray-400 mt-1">{summary.totalMovements} usage entries</p>
          </CardContent>
        </Card>
      </div>

      {/* View Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit">
          <Button
            size="sm"
            variant={viewMode === "materials" ? "default" : "ghost"}
            onClick={() => setViewMode("materials")}
          >
            <Package className="h-4 w-4 mr-1.5" /> By Material ({pagination?.total || usage.length})
          </Button>
          <Button
            size="sm"
            variant={viewMode === "workOrders" ? "default" : "ghost"}
            onClick={() => setViewMode("workOrders")}
          >
            <ClipboardList className="h-4 w-4 mr-1.5" /> By Work Order ({workOrderBreakdown.length})
          </Button>
          <Button
            size="sm"
            variant={viewMode === "incoming" ? "default" : "ghost"}
            onClick={() => setViewMode("incoming")}
          >
            <TrendingUp className="h-4 w-4 mr-1.5" /> Stock In ({incomingMovements.length})
          </Button>
          <Button
            size="sm"
            variant={viewMode === "transactions" ? "default" : "ghost"}
            onClick={() => setViewMode("transactions")}
          >
            <ListChecks className="h-4 w-4 mr-1.5" /> Usage Transactions ({allTransactions.length})
          </Button>
        </div>
        <p className="text-xs text-gray-400">
          Note: Opening Stock is calculated as stock immediately before {range.startDate}.
        </p>
      </div>

      {/* Loading / Empty State */}
      {isLoading ? (
        <Card>
          <CardContent className="p-12 text-center text-gray-400">
            <div className="h-8 w-8 rounded-lg bg-[#4F8EF7] animate-pulse mx-auto mb-3" />
            <p className="text-sm">Calculating inventory balances and usage...</p>
          </CardContent>
        </Card>
      ) : usage.length === 0 && incomingMovements.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center text-gray-400">
            <Package className="h-12 w-12 mx-auto mb-3 text-gray-200" />
            <p className="font-medium text-gray-600">No inventory usage data found for {range.label}</p>
            <p className="text-xs text-gray-400 mt-1">
              Try selecting another month, adjusting filters, or enabling &ldquo;Include items with 0 usage&rdquo;.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {/* VIEW 1: BY MATERIAL */}
      {!isLoading && usage.length > 0 && viewMode === "materials" && (
        <div className="space-y-4">
          {usage.map((item) => {
            const isExpanded = expandedItems[item.itemId] ?? true
            return (
              <Card key={item.itemId} className="overflow-hidden">
                <CardHeader className="pb-3 bg-gray-50/60 border-b border-gray-100">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-base">{item.itemName}</CardTitle>
                        <Badge variant="default">{item.category}</Badge>
                        <span className="text-xs text-gray-400 font-mono">SKU: {item.sku}</span>
                        {item.location && (
                          <span className="text-xs text-gray-400">&middot; Loc: {item.location}</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 text-[#4F8EF7]" />
                          Vendor: <strong className="text-gray-800">{item.vendorName || "Not specified"}</strong>
                        </span>
                        <span>&middot;</span>
                        <span>
                          Unit Price: <strong className="text-gray-800">{formatCurrency(item.unitPrice)}</strong> / {item.unit}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Badge variant={item.totalUsed > 0 ? "danger" : "default"}>
                        {item.totalUsed} {item.unit} used ({formatCurrency(item.totalUsedValue)})
                      </Badge>
                      {(item.movements?.length ?? 0) > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => toggleExpand(item.itemId)}
                        >
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Opening -> Added -> Used -> Closing Stock & Valuation Strip */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 mt-3">
                    <div className="p-2.5 rounded-xl bg-white border border-gray-200">
                      <p className="text-[11px] text-gray-500 uppercase font-medium">Before Start (Opening)</p>
                      <p className="text-sm font-bold text-gray-900 mt-0.5">
                        {item.openingStock} {item.unit}
                      </p>
                      <p className="text-xs text-[#4F8EF7] font-medium">{formatCurrency(item.openingValue)}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white border border-gray-200">
                      <p className="text-[11px] text-gray-500 uppercase font-medium">Added (In)</p>
                      <p className="text-sm font-bold text-[#36B37E] mt-0.5">
                        +{item.addedQty} {item.unit}
                      </p>
                      <p className="text-xs text-[#36B37E] font-medium">{formatCurrency(item.addedValue)}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white border border-gray-200">
                      <p className="text-[11px] text-gray-500 uppercase font-medium">Used (Out)</p>
                      <p className="text-sm font-bold text-[#F45D5D] mt-0.5">
                        -{item.totalUsed} {item.unit}
                      </p>
                      <p className="text-xs text-[#F45D5D] font-medium">{formatCurrency(item.totalUsedValue)}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-white border border-gray-200">
                      <p className="text-[11px] text-gray-500 uppercase font-medium">End Balance (Closing)</p>
                      <p className="text-sm font-bold text-gray-900 mt-0.5">
                        {item.closingStock} {item.unit}
                      </p>
                      <p className="text-xs text-purple-600 font-medium">{formatCurrency(item.closingValue)}</p>
                    </div>
                  </div>

                  {/* Work Orders Used In Summary Pills */}
                  {(item.workOrdersSummary?.length ?? 0) > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 mt-3">
                      <span className="text-xs font-medium text-gray-500 mr-1">Used in Work Orders:</span>
                      {(item.workOrdersSummary || []).map((wo) => (
                        <button
                          key={wo.id}
                          type="button"
                          onClick={() => wo.id !== "UNASSIGNED" && router.push(`/work-orders/${wo.id}`)}
                          className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border transition-colors ${
                            wo.id !== "UNASSIGNED"
                              ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 cursor-pointer"
                              : "bg-gray-100 text-gray-700 border-gray-200 cursor-default"
                          }`}
                        >
                          <span className="font-semibold">{wo.workOrderId}</span>
                          {wo.customerName && <span className="text-blue-600/80">({wo.customerName})</span>}
                          <span className="font-medium">&bull; {wo.qty} {item.unit}</span>
                          <span className="text-blue-900 font-semibold">&bull; {formatCurrency(wo.value)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </CardHeader>

                {isExpanded && (item.movements?.length ?? 0) > 0 && (
                  <CardContent className="pt-3">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-gray-100">
                            <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">#</th>
                            <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Date</th>
                            <th className="text-right py-2 px-2 text-gray-500 text-xs uppercase">Qty Used</th>
                            <th className="text-right py-2 px-2 text-gray-500 text-xs uppercase">Unit Price</th>
                            <th className="text-right py-2 px-2 text-gray-500 text-xs uppercase">Usage Value</th>
                            <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Work Order</th>
                            <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Customer</th>
                            <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Vendor</th>
                            <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">By</th>
                            <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(item.movements || []).map((mv, idx: number) => (
                            <tr key={mv.id} className="border-b border-gray-50 hover:bg-gray-50">
                              <td className="py-2 px-2 text-gray-400 text-xs">{idx + 1}</td>
                              <td className="py-2 px-2 text-gray-700 whitespace-nowrap">{formatDate(mv.createdAt)}</td>
                              <td className="py-2 px-2 text-right font-medium text-gray-900 whitespace-nowrap">
                                {mv.quantity} {item.unit}
                              </td>
                              <td className="py-2 px-2 text-right text-gray-600 whitespace-nowrap">
                                {formatCurrency(mv.unitPrice)}
                              </td>
                              <td className="py-2 px-2 text-right font-semibold text-[#F45D5D] whitespace-nowrap">
                                {formatCurrency(mv.totalValue)}
                              </td>
                              <td className="py-2 px-2 whitespace-nowrap">
                                {mv.workOrderRef ? (
                                  <button
                                    type="button"
                                    onClick={() => mv.workOrderRef && router.push(`/work-orders/${mv.workOrderRef.id}`)}
                                    className="inline-flex items-center gap-1 text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 px-2 py-0.5 rounded-full font-medium"
                                  >
                                    {mv.workOrderRef.workOrderId}
                                    <ExternalLink className="h-3 w-3" />
                                  </button>
                                ) : (
                                  <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full">
                                    {mv.referenceType === "MANUAL_ADJUSTMENT" ? "Manual Adj." : "N/A"}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-gray-700">
                                <div>{mv.workOrderRef?.customerName || "-"}</div>
                                {mv.workOrderRef?.customerPhone && (
                                  <div className="text-xs text-gray-400">{mv.workOrderRef.customerPhone}</div>
                                )}
                              </td>
                              <td className="py-2 px-2 text-gray-700">{mv.vendorName || item.vendorName || "-"}</td>
                              <td className="py-2 px-2 text-gray-600 text-xs">{mv.createdBy || "-"}</td>
                              <td className="py-2 px-2 text-gray-400 text-xs max-w-[200px] truncate" title={mv.notes || ""}>
                                {mv.notes || "-"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {/* VIEW 2: BY WORK ORDER */}
      {!isLoading && usage.length > 0 && viewMode === "workOrders" && (
        <div className="space-y-4">
          {workOrderBreakdown.map((wo) => (
            <Card key={wo.id}>
              <CardHeader className="pb-3 bg-gray-50/60 border-b border-gray-100">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base">{wo.workOrderId}</CardTitle>
                      {wo.status && wo.status !== "-" && <StatusBadge status={wo.status} />}
                      {wo.furnitureType && <Badge variant="default">{wo.furnitureType}</Badge>}
                      {wo.id !== "UNASSIGNED" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => router.push(`/work-orders/${wo.id}`)}
                          className="h-7 px-2 text-xs text-[#4F8EF7]"
                        >
                          Open WO <ExternalLink className="h-3 w-3 ml-1" />
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-gray-500">
                      Customer: <strong className="text-gray-800">{wo.customerName}</strong>
                      {wo.customerPhone && wo.customerPhone !== "-" ? ` (${wo.customerPhone})` : ""}
                      {(wo.vendors?.length ?? 0) > 0 && (
                        <span className="ml-3">
                          &bull; Vendors: <strong className="text-gray-800">{(wo.vendors || []).join(", ")}</strong>
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-base font-bold text-[#F45D5D]">{formatCurrency(wo.totalValue)}</p>
                    <p className="text-xs text-gray-500">
                      {wo.itemCount} materials &middot; {wo.totalQty} total units
                    </p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-100">
                        <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Material</th>
                        <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">SKU</th>
                        <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Category</th>
                        <th className="text-left py-2 px-2 text-gray-500 text-xs uppercase">Vendor</th>
                        <th className="text-right py-2 px-2 text-gray-500 text-xs uppercase">Qty Used</th>
                        <th className="text-right py-2 px-2 text-gray-500 text-xs uppercase">Unit Price</th>
                        <th className="text-right py-2 px-2 text-gray-500 text-xs uppercase">Total Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(wo.materials || []).map((m) => (
                        <tr key={m.itemId} className="border-b border-gray-50 hover:bg-gray-50">
                          <td className="py-2 px-2 font-medium text-gray-900">{m.itemName}</td>
                          <td className="py-2 px-2 text-xs text-gray-400 font-mono">{m.sku}</td>
                          <td className="py-2 px-2 text-gray-600">{m.category}</td>
                          <td className="py-2 px-2 text-gray-700">{m.vendorName || "-"}</td>
                          <td className="py-2 px-2 text-right font-medium">{m.qty} {m.unit}</td>
                          <td className="py-2 px-2 text-right text-gray-600">{formatCurrency(m.unitPrice)}</td>
                          <td className="py-2 px-2 text-right font-semibold text-gray-900">{formatCurrency(m.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* VIEW 3: STOCK IN (RECEIVED / RETURNED) */}
      {!isLoading && viewMode === "incoming" && (
        incomingMovements.length === 0 ? (
          <Card>
            <CardContent className="p-12 text-center text-gray-400">
              <TrendingUp className="h-12 w-12 mx-auto mb-3 text-gray-200" />
              <p className="font-medium text-gray-600">No incoming stock recorded for {range.label}</p>
              <p className="text-xs text-gray-400 mt-1">
                {workOrderId
                  ? "Clear the Work Order filter to view incoming stock entries."
                  : "Try selecting another month or adjusting filters."}
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50/70">
                      <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Date</th>
                      <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Type</th>
                      <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Material</th>
                      <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Vendor</th>
                      <th className="text-right py-3 px-3 text-gray-500 text-xs uppercase">Qty Received</th>
                      <th className="text-right py-3 px-3 text-gray-500 text-xs uppercase">Unit Price</th>
                      <th className="text-right py-3 px-3 text-gray-500 text-xs uppercase">Value</th>
                      <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Recorded By</th>
                      <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {incomingMovements.map((mv) => (
                      <tr key={mv.id} className="border-b border-gray-50 hover:bg-gray-50">
                        <td className="py-2.5 px-3 text-gray-700 whitespace-nowrap">{formatDate(mv.createdAt)}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <Badge variant="success">{mv.type}</Badge>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-gray-900">{mv.itemName}</div>
                          <div className="text-xs text-gray-400">{mv.category} &middot; {mv.sku}</div>
                        </td>
                        <td className="py-2.5 px-3 text-gray-700">{mv.vendorName || "-"}</td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#36B37E] whitespace-nowrap">
                          +{mv.quantity} {mv.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right text-gray-600 whitespace-nowrap">
                          {formatCurrency(mv.unitPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[#36B37E] whitespace-nowrap">
                          {formatCurrency(mv.totalValue)}
                        </td>
                        <td className="py-2.5 px-3 text-gray-600 text-xs">{mv.createdBy || "-"}</td>
                        <td className="py-2.5 px-3 text-gray-400 text-xs max-w-[200px] truncate" title={mv.notes || ""}>
                          {mv.notes || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )
      )}

      {/* VIEW 4: USAGE TRANSACTIONS */}
      {!isLoading && usage.length > 0 && viewMode === "transactions" && (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/70">
                    <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Date</th>
                    <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Material</th>
                    <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Vendor</th>
                    <th className="text-right py-3 px-3 text-gray-500 text-xs uppercase">Opening</th>
                    <th className="text-right py-3 px-3 text-gray-500 text-xs uppercase">Qty Used</th>
                    <th className="text-right py-3 px-3 text-gray-500 text-xs uppercase">Value</th>
                    <th className="text-right py-3 px-3 text-gray-500 text-xs uppercase">Closing</th>
                    <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Work Order</th>
                    <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Customer</th>
                    <th className="text-left py-3 px-3 text-gray-500 text-xs uppercase">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {allTransactions.map(({ item, mv }) => (
                    <tr key={mv.id} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="py-2.5 px-3 text-gray-700 whitespace-nowrap">{formatDate(mv.createdAt)}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-gray-900">{item.itemName}</div>
                        <div className="text-xs text-gray-400">{item.category} &middot; {item.sku}</div>
                      </td>
                      <td className="py-2.5 px-3 text-gray-700">{mv.vendorName || item.vendorName || "-"}</td>
                      <td className="py-2.5 px-3 text-right text-gray-600 whitespace-nowrap">
                        {item.openingStock} {item.unit}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-gray-900 whitespace-nowrap">
                        {mv.quantity} {item.unit}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-[#F45D5D] whitespace-nowrap">
                        {formatCurrency(mv.totalValue)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-gray-600 whitespace-nowrap">
                        {item.closingStock} {item.unit}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {mv.workOrderRef ? (
                          <button
                            type="button"
                            onClick={() => mv.workOrderRef && router.push(`/work-orders/${mv.workOrderRef.id}`)}
                            className="text-xs bg-blue-50 text-blue-700 hover:bg-blue-100 px-2 py-0.5 rounded-full font-medium"
                          >
                            {mv.workOrderRef.workOrderId}
                          </button>
                        ) : (
                          <span className="text-xs text-gray-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-gray-700">{mv.workOrderRef?.customerName || "-"}</td>
                      <td className="py-2.5 px-3 text-gray-400 text-xs max-w-[180px] truncate" title={mv.notes || ""}>
                        {mv.notes || "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <span className="text-sm text-gray-500">
            Page {pagination.page} of {pagination.totalPages} ({pagination.total} materials)
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  )
}
