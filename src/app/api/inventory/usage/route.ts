import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { getUserFromRequest } from "@/lib/auth"

function roundQty(val: number): number {
  return Math.round(val * 1000) / 1000
}

function roundMoney(val: number): number {
  return Math.round(val * 100) / 100
}

function movementDelta(type: string, quantity: number): number {
  if (type === "IN" || type === "RETURNED") return quantity
  if (type === "OUT" || type === "DAMAGED" || type === "LOST") return -quantity
  return 0
}

function getPeriodKey(date: Date, period: string): string {
  if (period === "daily" || period === "custom") {
    return date.toISOString().slice(0, 10)
  }
  if (period === "weekly") {
    const d = new Date(date)
    const day = d.getUTCDay()
    const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1)
    d.setUTCDate(diff)
    return d.toISOString().slice(0, 10)
  }
  return date.toISOString().slice(0, 7)
}

function resolveDateRange(params: {
  period: string
  monthParam: string | null
  startDateParam: string | null
  endDateParam: string | null
}) {
  const now = new Date()
  const currentMonthStr = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`
  const { period, monthParam, startDateParam, endDateParam } = params

  if (period === "custom" && startDateParam && endDateParam) {
    const start = new Date(`${startDateParam}T00:00:00.000Z`)
    const end = new Date(`${endDateParam}T23:59:59.999Z`)
    if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
      return {
        rangeStart: start,
        rangeEnd: end,
        month: null,
        label: `${startDateParam} to ${endDateParam}`,
      }
    }
  }

  if (period === "daily") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 30, 0, 0, 0, 0))
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999))
    return { rangeStart: start, rangeEnd: end, month: null, label: "Last 30 Days (Daily)" }
  }

  if (period === "weekly") {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 90, 0, 0, 0, 0))
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999))
    return { rangeStart: start, rangeEnd: end, month: null, label: "Last 90 Days (Weekly)" }
  }

  if (period === "monthly") {
    const start = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1, 0, 0, 0, 0))
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999))
    return { rangeStart: start, rangeEnd: end, month: null, label: "Last 12 Months" }
  }

  const targetMonth = monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonthStr
  const [yStr, mStr] = targetMonth.split("-")
  const year = parseInt(yStr, 10)
  const mon = parseInt(mStr, 10)
  const start = new Date(Date.UTC(year, mon - 1, 1, 0, 0, 0, 0))
  const end = new Date(Date.UTC(year, mon, 0, 23, 59, 59, 999))
  const label = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(start)

  return { rangeStart: start, rangeEnd: end, month: targetMonth, label }
}

export async function GET(request: NextRequest) {
  try {
    const user = getUserFromRequest(request)
    if (!user) return NextResponse.json({ message: "Unauthorized" }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const period = searchParams.get("period") || "month"
    const monthParam = searchParams.get("month")
    const startDateParam = searchParams.get("startDate")
    const endDateParam = searchParams.get("endDate")
    const categoryFilter = (searchParams.get("category") || "").trim()
    const vendorFilter = (searchParams.get("vendor") || "").trim().toLowerCase()
    const workOrderFilter = (searchParams.get("workOrderId") || "").trim()
    const searchFilter = (searchParams.get("search") || "").trim().toLowerCase()
    const includeUnused = searchParams.get("includeUnused") === "true"
    const exportAll = searchParams.get("export") === "true"
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1)
    const limit = exportAll
      ? 10000
      : Math.min(200, Math.max(1, parseInt(searchParams.get("limit") || "25", 10) || 25))

    const { rangeStart, rangeEnd, month, label } = resolveDateRange({
      period,
      monthParam,
      startDateParam,
      endDateParam,
    })

    const [allItems, movementsSinceStart, allCategories, allSuppliers] = await Promise.all([
      prisma.inventoryItem.findMany({
        include: {
          category: { select: { id: true, name: true } },
          supplier: { select: { id: true, name: true } },
        },
        orderBy: { name: "asc" },
      }),
      prisma.inventoryMovement.findMany({
        where: { createdAt: { gte: rangeStart } },
        include: {
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.inventoryCategory.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
      prisma.supplier.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ])

    const movementsInPeriod = movementsSinceStart.filter(
      (m) => m.createdAt >= rangeStart && m.createdAt <= rangeEnd
    )

    const woIds = [
      ...new Set(
        movementsInPeriod
          .filter((m) => m.referenceType === "WORK_ORDER" && m.referenceId)
          .map((m) => m.referenceId!)
      ),
    ]

    const workOrders =
      woIds.length > 0
        ? await prisma.workOrder.findMany({
            where: { id: { in: woIds } },
            select: {
              id: true,
              workOrderId: true,
              status: true,
              projectType: true,
              furnitureType: true,
              customer: { select: { name: true, phone: true } },
              materials: {
                select: {
                  id: true,
                  materialName: true,
                  inventoryItemId: true,
                  supplierPreference: true,
                  purchaseEntryItems: {
                    select: {
                      materialName: true,
                      purchaseEntry: {
                        select: {
                          supplierName: true,
                          supplier: { select: { name: true } },
                        },
                      },
                    },
                  },
                },
              },
              purchaseEntries: {
                select: {
                  supplierName: true,
                  supplier: { select: { name: true } },
                  items: { select: { materialName: true } },
                },
              },
            },
          })
        : []

    const woMap = new Map(workOrders.map((wo) => [wo.id, wo]))

    // Group movementsSinceStart by itemId for fast stock math
    const movementsSinceStartByItem = new Map<string, typeof movementsSinceStart>()
    for (const m of movementsSinceStart) {
      const arr = movementsSinceStartByItem.get(m.itemId)
      if (arr) arr.push(m)
      else movementsSinceStartByItem.set(m.itemId, [m])
    }

    const resolveVendorName = (
      item: (typeof allItems)[number],
      m: (typeof movementsSinceStart)[number],
      wo: (typeof workOrders)[number] | undefined
    ): string | null => {
      if (wo) {
        const itemNameLower = item.name.toLowerCase().trim()
        const notesLower = (m.notes || "").toLowerCase()

        const matchedMat = wo.materials.find(
          (mat) =>
            mat.inventoryItemId === item.id ||
            notesLower.includes(mat.materialName.toLowerCase().trim()) ||
            mat.materialName.toLowerCase().trim() === itemNameLower
        )

        if (matchedMat) {
          for (const pei of matchedMat.purchaseEntryItems) {
            const sup = pei.purchaseEntry.supplier?.name || pei.purchaseEntry.supplierName
            if (sup && sup.trim()) return sup.trim()
          }
        }

        for (const pe of wo.purchaseEntries) {
          const matchesItem = pe.items.some((pei) => {
            const n = pei.materialName.toLowerCase().trim()
            return n === itemNameLower || n.includes(itemNameLower) || itemNameLower.includes(n)
          })
          if (matchesItem) {
            const sup = pe.supplier?.name || pe.supplierName
            if (sup && sup.trim()) return sup.trim()
          }
        }

        if (matchedMat?.supplierPreference && matchedMat.supplierPreference.trim()) {
          return matchedMat.supplierPreference.trim()
        }
      }

      return item.supplier?.name?.trim() || null
    }

    const vendorSet = new Set<string>(allSuppliers.map((s) => s.name.trim()).filter(Boolean))
    const availableWorkOrders = workOrders
      .map((wo) => ({
        id: wo.id,
        workOrderId: wo.workOrderId,
        customerName: wo.customer?.name || "",
      }))
      .sort((a, b) => a.workOrderId.localeCompare(b.workOrderId))

    const allPeriodKeys = new Set<string>()
    const incomingMovements: Array<{
      id: string
      type: string
      itemId: string
      itemName: string
      sku: string
      category: string
      unit: string
      quantity: number
      unitPrice: number
      totalValue: number
      vendorName: string | null
      referenceId: string | null
      referenceType: string | null
      notes: string | null
      createdBy: string
      createdAt: Date
    }> = []
    const processedItems: Array<{
      itemId: string
      itemName: string
      sku: string
      unit: string
      category: string
      location: string | null
      unitPrice: number
      vendorName: string | null
      defaultSupplierName: string | null
      openingStock: number
      openingValue: number
      addedQty: number
      addedValue: number
      totalUsed: number
      totalUsedValue: number
      damagedLostQty: number
      damagedLostValue: number
      closingStock: number
      closingValue: number
      currentStock: number
      currentValue: number
      workOrdersSummary: Array<{
        id: string
        workOrderId: string
        customerName: string
        customerPhone: string
        status: string
        qty: number
        value: number
        vendorNames: string[]
      }>
      movements: Array<{
        id: string
        type: string
        quantity: number
        unitPrice: number
        totalValue: number
        periodKey: string
        referenceId: string | null
        referenceType: string | null
        workOrderRef?: {
          id: string
          workOrderId: string
          status: string
          furnitureType: string | null
          projectType: string | null
          customerName: string
          customerPhone: string
        }
        vendorName: string | null
        notes: string | null
        createdBy: string
        createdAt: Date
      }>
      periods: Record<string, { total: number; totalValue: number; count: number; movements: unknown[] }>
    }> = []
    const woAggregation = new Map<
      string,
      {
        id: string
        workOrderId: string
        customerName: string
        customerPhone: string
        status: string
        furnitureType: string | null
        projectType: string | null
        totalQty: number
        totalValue: number
        vendors: Set<string>
        materials: Map<
          string,
          {
            itemId: string
            itemName: string
            sku: string
            unit: string
            category: string
            qty: number
            unitPrice: number
            value: number
            vendorName: string | null
          }
        >
      }
    >()

    for (const item of allItems) {
      const catName = item.category?.name || "Uncategorized"
      if (categoryFilter && catName.toLowerCase() !== categoryFilter.toLowerCase()) {
        continue
      }

      const itemMovementsSinceStart = movementsSinceStartByItem.get(item.id) || []
      let netSinceStart = 0
      let netAfterEnd = 0
      let addedQty = 0
      let damagedLostQty = 0

      const itemPeriodMovements: typeof movementsSinceStart = []

      for (const m of itemMovementsSinceStart) {
        const delta = movementDelta(m.type, m.quantity)
        netSinceStart += delta
        if (m.createdAt > rangeEnd) {
          netAfterEnd += delta
        } else if (m.createdAt >= rangeStart) {
          itemPeriodMovements.push(m)
          if (m.type === "IN" || m.type === "RETURNED") {
            addedQty += m.quantity
          } else if (m.type === "DAMAGED" || m.type === "LOST") {
            damagedLostQty += m.quantity
          }
        }
      }

      const openingStock = roundQty(item.stockQuantity - netSinceStart)
      const closingStock = roundQty(item.stockQuantity - netAfterEnd)
      const unitPrice = roundMoney(item.price || 0)

      const outMovementsRaw = itemPeriodMovements.filter((m) => m.type === "OUT")

      // Enrich OUT movements with Work Order & Vendor
      const enrichedOutMovements = outMovementsRaw.map((m) => {
        const wo = m.referenceType === "WORK_ORDER" && m.referenceId ? woMap.get(m.referenceId) : undefined
        const vendorName = resolveVendorName(item, m, wo)
        if (vendorName) vendorSet.add(vendorName)
        const periodKey = getPeriodKey(m.createdAt, period)
        const movementValue = roundMoney(m.quantity * unitPrice)

        return {
          id: m.id,
          type: m.type,
          quantity: roundQty(m.quantity),
          unitPrice,
          totalValue: movementValue,
          periodKey,
          referenceId: m.referenceId,
          referenceType: m.referenceType,
          workOrderRef: wo
            ? {
                id: wo.id,
                workOrderId: wo.workOrderId,
                status: wo.status,
                furnitureType: wo.furnitureType,
                projectType: wo.projectType,
                customerName: wo.customer?.name || "",
                customerPhone: wo.customer?.phone || "",
              }
            : undefined,
          vendorName,
          notes: m.notes,
          createdBy: m.createdBy.name,
          createdAt: m.createdAt,
        }
      })

      // Apply movement-level filters (workOrderFilter, vendorFilter)
      let filteredMovements = enrichedOutMovements
      if (workOrderFilter) {
        filteredMovements = filteredMovements.filter(
          (mv) =>
            mv.workOrderRef?.id === workOrderFilter ||
            mv.workOrderRef?.workOrderId.toLowerCase() === workOrderFilter.toLowerCase()
        )
      }
      if (vendorFilter) {
        filteredMovements = filteredMovements.filter(
          (mv) => (mv.vendorName || item.supplier?.name || "").toLowerCase() === vendorFilter
        )
      }

      const itemDefaultVendor = item.supplier?.name?.trim() || null
      if (itemDefaultVendor) vendorSet.add(itemDefaultVendor)

      // Collect incoming (IN / RETURNED) movements when not restricted to a single work order
      const itemIncomingRaw = workOrderFilter
        ? []
        : itemPeriodMovements.filter((m) => m.type === "IN" || m.type === "RETURNED")

      let itemFilteredIncoming = itemIncomingRaw.map((m) => {
        const vendorName = resolveVendorName(item, m, undefined) || itemDefaultVendor
        if (vendorName) vendorSet.add(vendorName)
        return {
          id: m.id,
          type: m.type,
          itemId: item.id,
          itemName: item.name,
          sku: item.sku,
          category: catName,
          unit: item.unit,
          quantity: roundQty(m.quantity),
          unitPrice,
          totalValue: roundMoney(m.quantity * unitPrice),
          vendorName,
          referenceId: m.referenceId,
          referenceType: m.referenceType,
          notes: m.notes,
          createdBy: m.createdBy.name,
          createdAt: m.createdAt,
        }
      })

      if (vendorFilter) {
        itemFilteredIncoming = itemFilteredIncoming.filter(
          (mv) => (mv.vendorName || itemDefaultVendor || "").toLowerCase() === vendorFilter
        )
      }
      if (searchFilter) {
        const matchesItemForIn =
          item.name.toLowerCase().includes(searchFilter) ||
          item.sku.toLowerCase().includes(searchFilter) ||
          catName.toLowerCase().includes(searchFilter) ||
          (itemDefaultVendor || "").toLowerCase().includes(searchFilter)
        if (!matchesItemForIn) {
          itemFilteredIncoming = itemFilteredIncoming.filter(
            (mv) =>
              (mv.vendorName || "").toLowerCase().includes(searchFilter) ||
              (mv.notes || "").toLowerCase().includes(searchFilter)
          )
        }
      }

      const hasUsage = filteredMovements.length > 0
      const hasIncoming = itemFilteredIncoming.length > 0
      const hasAnyMovement = itemPeriodMovements.length > 0

      if (hasIncoming) {
        incomingMovements.push(...itemFilteredIncoming)
      }

      if (!hasUsage && !hasIncoming) {
        if (!includeUnused || workOrderFilter) continue
        if (vendorFilter && (itemDefaultVendor || "").toLowerCase() !== vendorFilter) continue
        // If includeUnused is true and item has no movements/stock at all, still allow if search matches
        if (!hasAnyMovement && openingStock === 0 && closingStock === 0) continue
      }

      // Apply search filter across item fields OR its movements' WO/customer/vendor/notes
      if (searchFilter) {
        const matchesItem =
          item.name.toLowerCase().includes(searchFilter) ||
          item.sku.toLowerCase().includes(searchFilter) ||
          catName.toLowerCase().includes(searchFilter) ||
          (itemDefaultVendor || "").toLowerCase().includes(searchFilter)
        const matchesMovement = filteredMovements.some(
          (mv) =>
            (mv.workOrderRef?.workOrderId || "").toLowerCase().includes(searchFilter) ||
            (mv.workOrderRef?.customerName || "").toLowerCase().includes(searchFilter) ||
            (mv.vendorName || "").toLowerCase().includes(searchFilter) ||
            (mv.notes || "").toLowerCase().includes(searchFilter)
        )
        if (!matchesItem && !matchesMovement && !hasIncoming) continue
      }

      // Build periods map (compatible with legacy structure + enriched with value)
      const periods: Record<string, { total: number; totalValue: number; count: number; movements: unknown[] }> = {}
      const woSummaryMap = new Map<
        string,
        {
          id: string
          workOrderId: string
          customerName: string
          customerPhone: string
          status: string
          qty: number
          value: number
          vendorNames: Set<string>
        }
      >()
      const itemVendors = new Set<string>()
      if (itemDefaultVendor) itemVendors.add(itemDefaultVendor)

      let totalUsed = 0
      for (const mv of filteredMovements) {
        totalUsed += mv.quantity
        if (mv.vendorName) itemVendors.add(mv.vendorName)
        allPeriodKeys.add(mv.periodKey)

        if (!periods[mv.periodKey]) {
          periods[mv.periodKey] = { total: 0, totalValue: 0, count: 0, movements: [] }
        }
        periods[mv.periodKey].total = roundQty(periods[mv.periodKey].total + mv.quantity)
        periods[mv.periodKey].totalValue = roundMoney(periods[mv.periodKey].totalValue + mv.totalValue)
        periods[mv.periodKey].count += 1
        periods[mv.periodKey].movements.push(mv)

        const woKey = mv.workOrderRef?.id || "UNASSIGNED"
        const woLabel = mv.workOrderRef?.workOrderId || (mv.referenceType === "MANUAL_ADJUSTMENT" ? "Manual Adjustment" : "General / Unassigned")
        const existingWoSum = woSummaryMap.get(woKey)
        if (existingWoSum) {
          existingWoSum.qty = roundQty(existingWoSum.qty + mv.quantity)
          existingWoSum.value = roundMoney(existingWoSum.value + mv.totalValue)
          if (mv.vendorName) existingWoSum.vendorNames.add(mv.vendorName)
        } else {
          const vSet = new Set<string>()
          if (mv.vendorName) vSet.add(mv.vendorName)
          woSummaryMap.set(woKey, {
            id: mv.workOrderRef?.id || "UNASSIGNED",
            workOrderId: woLabel,
            customerName: mv.workOrderRef?.customerName || "",
            customerPhone: mv.workOrderRef?.customerPhone || "",
            status: mv.workOrderRef?.status || "",
            qty: roundQty(mv.quantity),
            value: roundMoney(mv.totalValue),
            vendorNames: vSet,
          })
        }

        // Global Work Order aggregation
        let woAgg = woAggregation.get(woKey)
        if (!woAgg) {
          woAgg = {
            id: mv.workOrderRef?.id || "UNASSIGNED",
            workOrderId: woLabel,
            customerName: mv.workOrderRef?.customerName || "-",
            customerPhone: mv.workOrderRef?.customerPhone || "-",
            status: mv.workOrderRef?.status || "-",
            furnitureType: mv.workOrderRef?.furnitureType || null,
            projectType: mv.workOrderRef?.projectType || null,
            totalQty: 0,
            totalValue: 0,
            vendors: new Set<string>(),
            materials: new Map(),
          }
          woAggregation.set(woKey, woAgg)
        }
        woAgg.totalQty = roundQty(woAgg.totalQty + mv.quantity)
        woAgg.totalValue = roundMoney(woAgg.totalValue + mv.totalValue)
        if (mv.vendorName) woAgg.vendors.add(mv.vendorName)

        const matAgg = woAgg.materials.get(item.id)
        if (matAgg) {
          matAgg.qty = roundQty(matAgg.qty + mv.quantity)
          matAgg.value = roundMoney(matAgg.value + mv.totalValue)
          if (!matAgg.vendorName && mv.vendorName) matAgg.vendorName = mv.vendorName
        } else {
          woAgg.materials.set(item.id, {
            itemId: item.id,
            itemName: item.name,
            sku: item.sku,
            unit: item.unit,
            category: catName,
            qty: roundQty(mv.quantity),
            unitPrice,
            value: roundMoney(mv.totalValue),
            vendorName: mv.vendorName || itemDefaultVendor,
          })
        }
      }

      totalUsed = roundQty(totalUsed)
      const totalUsedValue = roundMoney(totalUsed * unitPrice)
      const openingValue = roundMoney(openingStock * unitPrice)
      const addedQtyRounded = roundQty(addedQty)
      const addedValue = roundMoney(addedQtyRounded * unitPrice)
      const damagedLostRounded = roundQty(damagedLostQty)
      const damagedLostValue = roundMoney(damagedLostRounded * unitPrice)
      const closingValue = roundMoney(closingStock * unitPrice)

      const workOrdersSummary = Array.from(woSummaryMap.values()).map((w) => ({
        ...w,
        vendorNames: Array.from(w.vendorNames),
      }))

      const resolvedPrimaryVendor =
        Array.from(itemVendors).join(", ") || itemDefaultVendor || null

      processedItems.push({
        itemId: item.id,
        itemName: item.name,
        sku: item.sku,
        unit: item.unit,
        category: catName,
        location: item.location || null,
        unitPrice,
        vendorName: resolvedPrimaryVendor,
        defaultSupplierName: itemDefaultVendor,
        openingStock,
        openingValue,
        addedQty: addedQtyRounded,
        addedValue,
        totalUsed,
        totalUsedValue,
        damagedLostQty: damagedLostRounded,
        damagedLostValue,
        closingStock,
        closingValue,
        currentStock: roundQty(item.stockQuantity),
        currentValue: roundMoney(item.stockQuantity * unitPrice),
        workOrdersSummary,
        movements: filteredMovements,
        periods,
      })
    }

    // Sort items by highest usage value first, then usage qty, then name
    processedItems.sort((a, b) => {
      if (b.totalUsedValue !== a.totalUsedValue) return b.totalUsedValue - a.totalUsedValue
      if (b.totalUsed !== a.totalUsed) return b.totalUsed - a.totalUsed
      return a.itemName.localeCompare(b.itemName)
    })

    const total = processedItems.length
    const paginatedItems = processedItems.slice((page - 1) * limit, page * limit)

    incomingMovements.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

    const summary = {
      totalMaterialsUsed: processedItems.filter((i) => i.totalUsed > 0).length,
      totalItemsListed: processedItems.length,
      totalMovements: processedItems.reduce((s, i) => s + i.movements.length, 0),
      totalIncomingMovements: incomingMovements.length,
      totalWorkOrders: Array.from(woAggregation.keys()).filter((k) => k !== "UNASSIGNED").length,
      totalVendors: vendorSet.size,
      totalQuantityUsed: roundQty(processedItems.reduce((s, i) => s + i.totalUsed, 0)),
      totalQuantityAdded: roundQty(incomingMovements.reduce((s, m) => s + m.quantity, 0)),
      totalUsageValue: roundMoney(processedItems.reduce((s, i) => s + i.totalUsedValue, 0)),
      totalOpeningValue: roundMoney(processedItems.reduce((s, i) => s + i.openingValue, 0)),
      totalAddedValue: roundMoney(processedItems.reduce((s, i) => s + i.addedValue, 0)),
      totalClosingValue: roundMoney(processedItems.reduce((s, i) => s + i.closingValue, 0)),
    }

    const workOrderBreakdown = Array.from(woAggregation.values())
      .map((wo) => ({
        id: wo.id,
        workOrderId: wo.workOrderId,
        customerName: wo.customerName,
        customerPhone: wo.customerPhone,
        status: wo.status,
        furnitureType: wo.furnitureType,
        projectType: wo.projectType,
        itemCount: wo.materials.size,
        totalQty: wo.totalQty,
        totalValue: wo.totalValue,
        vendors: Array.from(wo.vendors),
        materials: Array.from(wo.materials.values()).sort((a, b) => b.value - a.value),
      }))
      .sort((a, b) => b.totalValue - a.totalValue)

    const sortedPeriods = Array.from(allPeriodKeys).sort()

    return NextResponse.json({
      usage: paginatedItems,
      incomingMovements,
      workOrderBreakdown,
      summary,
      filters: {
        categories: allCategories.map((c) => c.name),
        vendors: Array.from(vendorSet).sort((a, b) => a.localeCompare(b)),
        workOrders: availableWorkOrders,
      },
      range: {
        period,
        month,
        startDate: rangeStart.toISOString().slice(0, 10),
        endDate: rangeEnd.toISOString().slice(0, 10),
        label,
      },
      periods: sortedPeriods,
      period,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    })
  } catch (error) {
    console.error("Inventory usage fetch error:", error)
    return NextResponse.json({ message: "Internal server error" }, { status: 500 })
  }
}
