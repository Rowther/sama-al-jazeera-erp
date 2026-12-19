import type ExcelJS from "exceljs"

export interface UsageWorkOrderSummary {
  id: string
  workOrderId: string
  customerName?: string
  customerPhone?: string
  status?: string
  qty: number
  value: number
  vendorNames?: string[]
}

export interface UsageMovementRecord {
  id: string
  type: string
  quantity: number
  unitPrice: number
  totalValue: number
  periodKey: string
  referenceId?: string | null
  referenceType?: string | null
  workOrderRef?: {
    id: string
    workOrderId: string
    status?: string
    furnitureType?: string | null
    projectType?: string | null
    customerName?: string
    customerPhone?: string
  }
  vendorName?: string | null
  notes?: string | null
  createdBy?: string
  createdAt: string | Date
}

export interface UsageItemRecord {
  itemId: string
  itemName: string
  sku?: string
  unit: string
  category: string
  location?: string | null
  unitPrice: number
  vendorName?: string | null
  openingStock: number
  openingValue: number
  addedQty: number
  addedValue: number
  totalUsed: number
  totalUsedValue: number
  closingStock: number
  closingValue: number
  workOrdersSummary?: UsageWorkOrderSummary[]
  movements?: UsageMovementRecord[]
}

export interface WorkOrderBreakdownMaterial {
  itemId: string
  itemName: string
  sku?: string
  unit: string
  category: string
  qty: number
  unitPrice: number
  value: number
  vendorName?: string | null
}

export interface WorkOrderBreakdownRecord {
  id: string
  workOrderId: string
  customerName?: string
  customerPhone?: string
  status?: string
  furnitureType?: string | null
  projectType?: string | null
  itemCount: number
  totalQty: number
  totalValue: number
  vendors?: string[]
  materials?: WorkOrderBreakdownMaterial[]
}

export interface IncomingMovementRecord {
  id: string
  type: string
  itemId: string
  itemName: string
  sku?: string
  category: string
  unit: string
  quantity: number
  unitPrice: number
  totalValue: number
  vendorName?: string | null
  referenceId?: string | null
  referenceType?: string | null
  notes?: string | null
  createdBy?: string
  createdAt: string | Date
}

export interface ExportInventoryUsagePayload {
  usage: UsageItemRecord[]
  incomingMovements?: IncomingMovementRecord[]
  workOrderBreakdown: WorkOrderBreakdownRecord[]
  summary: {
    totalMaterialsUsed: number
    totalItemsListed: number
    totalMovements: number
    totalWorkOrders: number
    totalVendors: number
    totalQuantityUsed: number
    totalUsageValue: number
    totalOpeningValue: number
    totalAddedValue: number
    totalClosingValue: number
  }
  range: {
    period: string
    month: string | null
    startDate: string
    endDate: string
    label: string
  }
  appliedFilters?: {
    category?: string
    vendor?: string
    workOrderLabel?: string
    search?: string
    includeUnused?: boolean
  }
}

const CURRENCY_FMT = "#,##0.00"
const QTY_FMT = "#,##0.##"

function styleHeaderRow(row: ExcelJS.Row, bgColor = "FF1E3A8A") {
  row.height = 24
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 }
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgColor } }
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true }
    cell.border = {
      top: { style: "thin", color: { argb: "FFD1D5DB" } },
      bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
      left: { style: "thin", color: { argb: "FFD1D5DB" } },
      right: { style: "thin", color: { argb: "FFD1D5DB" } },
    }
  })
}

function styleDataCell(cell: ExcelJS.Cell, isEven: boolean, numFmt?: string, align: "left" | "right" | "center" = "left") {
  if (isEven) {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF9FAFB" } }
  }
  cell.alignment = { vertical: "middle", horizontal: align, wrapText: true }
  cell.border = {
    top: { style: "thin", color: { argb: "FFE5E7EB" } },
    bottom: { style: "thin", color: { argb: "FFE5E7EB" } },
    left: { style: "thin", color: { argb: "FFE5E7EB" } },
    right: { style: "thin", color: { argb: "FFE5E7EB" } },
  }
  if (numFmt) {
    cell.numFmt = numFmt
  }
}

export async function exportInventoryUsageXLSX(data: ExportInventoryUsagePayload) {
  const ExcelJS = (await import("exceljs")).default
  const wb = new ExcelJS.Workbook()
  wb.creator = "Sama Al Jazeera ERP"
  wb.created = new Date()

  const { usage = [], incomingMovements = [], workOrderBreakdown = [], summary, range, appliedFilters } = data

  const filterParts: string[] = []
  if (appliedFilters?.category) filterParts.push(`Category: ${appliedFilters.category}`)
  if (appliedFilters?.vendor) filterParts.push(`Vendor: ${appliedFilters.vendor}`)
  if (appliedFilters?.workOrderLabel) filterParts.push(`Work Order: ${appliedFilters.workOrderLabel}`)
  if (appliedFilters?.search) filterParts.push(`Search: "${appliedFilters.search}"`)
  if (appliedFilters?.includeUnused) filterParts.push("Includes Unused Items")
  const filterSummaryText = filterParts.length > 0 ? filterParts.join(" | ") : "All Materials & Work Orders"

  // =========================================================================
  // SHEET 1: Monthly Stock & Valuation Summary (By Material)
  // =========================================================================
  const wsSummary = wb.addWorksheet("Stock & Usage Summary", {
    views: [{ state: "frozen", ySplit: 8 }],
  })

  wsSummary.mergeCells("A1:P1")
  const titleCell = wsSummary.getCell("A1")
  titleCell.value = "INVENTORY USAGE & VALUATION REPORT"
  titleCell.font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } }
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } }
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 }
  wsSummary.getRow(1).height = 28

  wsSummary.mergeCells("A2:P2")
  wsSummary.getCell("A2").value = `Period: ${range.label} (${range.startDate} to ${range.endDate})   |   Filters: ${filterSummaryText}   |   Generated: ${new Date().toLocaleString()}`
  wsSummary.getCell("A2").font = { italic: true, size: 10, color: { argb: "FF4B5563" } }
  wsSummary.getRow(2).height = 20

  // KPI Summary Strip (Rows 4-5)
  const kpiHeaders = [
    { col: "A", span: "A4:B4", valCol: "A5:B5", label: "Materials Used", value: summary?.totalMaterialsUsed ?? 0, fmt: QTY_FMT },
    { col: "C", span: "C4:D4", valCol: "C5:D5", label: "Work Orders / Vendors", value: `${summary?.totalWorkOrders ?? 0} WOs / ${summary?.totalVendors ?? 0} Vendors`, fmt: undefined },
    { col: "E", span: "E4:G4", valCol: "E5:G5", label: `Opening Value (Before ${range.startDate})`, value: summary?.totalOpeningValue ?? 0, fmt: `"AED "${CURRENCY_FMT}` },
    { col: "H", span: "H4:J4", valCol: "H5:J5", label: "Stock Added Value (AED)", value: summary?.totalAddedValue ?? 0, fmt: `"AED "${CURRENCY_FMT}` },
    { col: "K", span: "K4:M4", valCol: "K5:M5", label: "Total Usage Value (AED)", value: summary?.totalUsageValue ?? 0, fmt: `"AED "${CURRENCY_FMT}` },
    { col: "N", span: "N4:P4", valCol: "N5:P5", label: `Closing Value (As of ${range.endDate})`, value: summary?.totalClosingValue ?? 0, fmt: `"AED "${CURRENCY_FMT}` },
  ]
  wsSummary.getRow(4).height = 18
  wsSummary.getRow(5).height = 24
  for (const k of kpiHeaders) {
    wsSummary.mergeCells(k.span)
    wsSummary.mergeCells(k.valCol)
    const lbl = wsSummary.getCell(k.span.split(":")[0])
    lbl.value = k.label
    lbl.font = { bold: true, size: 9, color: { argb: "FF6B7280" } }
    lbl.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F4F6" } }
    lbl.alignment = { vertical: "middle", horizontal: "center" }

    const val = wsSummary.getCell(k.valCol.split(":")[0])
    val.value = k.value
    val.font = { bold: true, size: 11, color: { argb: "FF111827" } }
    val.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF4FF" } }
    val.alignment = { vertical: "middle", horizontal: "center" }
    if (k.fmt) val.numFmt = k.fmt
  }

  // Table Headers at Row 8
  const summaryColumns = [
    { header: "#", width: 5 },
    { header: "SKU", width: 14 },
    { header: "Material Name", width: 28 },
    { header: "Category", width: 15 },
    { header: "Vendor / Supplier", width: 22 },
    { header: "Unit", width: 9 },
    { header: "Unit Price (AED)", width: 15 },
    { header: "Opening Stock\n(Before Start)", width: 15 },
    { header: "Opening Value\n(AED)", width: 16 },
    { header: "Stock Added\n(In)", width: 13 },
    { header: "Added Value\n(AED)", width: 15 },
    { header: "Qty Used\n(Out)", width: 13 },
    { header: "Usage Value\n(AED)", width: 16 },
    { header: "Closing Stock\n(End)", width: 14 },
    { header: "Closing Value\n(AED)", width: 16 },
    { header: "Work Orders Used In", width: 36 },
  ]

  summaryColumns.forEach((col, idx) => {
    wsSummary.getColumn(idx + 1).width = col.width
  })

  const headerRow1 = wsSummary.getRow(8)
  summaryColumns.forEach((col, idx) => {
    headerRow1.getCell(idx + 1).value = col.header
  })
  styleHeaderRow(headerRow1, "FF2563EB")
  headerRow1.height = 30

  let sumOpeningQty = 0
  let sumOpeningVal = 0
  let sumAddedQty = 0
  let sumAddedVal = 0
  let sumUsedQty = 0
  let sumUsedVal = 0
  let sumClosingQty = 0
  let sumClosingVal = 0

  usage.forEach((item, index) => {
    const rowNum = 9 + index
    const row = wsSummary.getRow(rowNum)
    const isEven = index % 2 === 1

    const woBreakdownStr = (item.workOrdersSummary || [])
      .map((w) => `${w.workOrderId}${w.customerName ? ` (${w.customerName})` : ""}: ${w.qty} ${item.unit}`)
      .join("; ")

    sumOpeningQty += item.openingStock || 0
    sumOpeningVal += item.openingValue || 0
    sumAddedQty += item.addedQty || 0
    sumAddedVal += item.addedValue || 0
    sumUsedQty += item.totalUsed || 0
    sumUsedVal += item.totalUsedValue || 0
    sumClosingQty += item.closingStock || 0
    sumClosingVal += item.closingValue || 0

    const values = [
      index + 1,
      item.sku || "-",
      item.itemName,
      item.category,
      item.vendorName || "N/A",
      item.unit,
      item.unitPrice || 0,
      item.openingStock || 0,
      item.openingValue || 0,
      item.addedQty || 0,
      item.addedValue || 0,
      item.totalUsed || 0,
      item.totalUsedValue || 0,
      item.closingStock || 0,
      item.closingValue || 0,
      woBreakdownStr || "-",
    ]

    values.forEach((v, colIdx) => {
      const cell = row.getCell(colIdx + 1)
      cell.value = v
      const cNum = colIdx + 1
      if (cNum === 1) styleDataCell(cell, isEven, undefined, "center")
      else if (cNum === 7 || cNum === 9 || cNum === 11 || cNum === 13 || cNum === 15) {
        styleDataCell(cell, isEven, CURRENCY_FMT, "right")
        if (cNum === 13) cell.font = { bold: true, color: { argb: "FFB91C1C" } }
      } else if (cNum === 8 || cNum === 10 || cNum === 12 || cNum === 14) {
        styleDataCell(cell, isEven, QTY_FMT, "right")
        if (cNum === 12) cell.font = { bold: true }
      } else {
        styleDataCell(cell, isEven, undefined, cNum === 6 ? "center" : "left")
      }
    })
  })

  // Totals row
  const totalsRowNum = 9 + usage.length
  const totalsRow = wsSummary.getRow(totalsRowNum)
  totalsRow.height = 24
  totalsRow.getCell(3).value = "TOTALS"
  totalsRow.getCell(8).value = sumOpeningQty
  totalsRow.getCell(9).value = sumOpeningVal
  totalsRow.getCell(10).value = sumAddedQty
  totalsRow.getCell(11).value = sumAddedVal
  totalsRow.getCell(12).value = sumUsedQty
  totalsRow.getCell(13).value = sumUsedVal
  totalsRow.getCell(14).value = sumClosingQty
  totalsRow.getCell(15).value = sumClosingVal

  for (let c = 1; c <= 16; c++) {
    const cell = totalsRow.getCell(c)
    cell.font = { bold: true, size: 10, color: { argb: "FF111827" } }
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } }
    cell.border = {
      top: { style: "medium", color: { argb: "FF9CA3AF" } },
      bottom: { style: "double", color: { argb: "FF9CA3AF" } },
    }
    if ([9, 11, 13, 15].includes(c)) {
      cell.numFmt = CURRENCY_FMT
      cell.alignment = { vertical: "middle", horizontal: "right" }
    } else if ([8, 10, 12, 14].includes(c)) {
      cell.numFmt = QTY_FMT
      cell.alignment = { vertical: "middle", horizontal: "right" }
    } else {
      cell.alignment = { vertical: "middle", horizontal: "left" }
    }
  }

  wsSummary.autoFilter = {
    from: { row: 8, column: 1 },
    to: { row: Math.max(8, totalsRowNum - 1), column: 16 },
  }

  // =========================================================================
  // SHEET 2: Detailed Usage Transactions (By Work Order & Date)
  // =========================================================================
  const wsDetails = wb.addWorksheet("Detailed Usage by WO", {
    views: [{ state: "frozen", ySplit: 4 }],
  })

  wsDetails.mergeCells("A1:Q1")
  const detTitle = wsDetails.getCell("A1")
  detTitle.value = `DETAILED INVENTORY USAGE TRANSACTIONS — ${range.label.toUpperCase()}`
  detTitle.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } }
  detTitle.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } }
  detTitle.alignment = { vertical: "middle", horizontal: "left", indent: 1 }
  wsDetails.getRow(1).height = 26

  wsDetails.mergeCells("A2:Q2")
  wsDetails.getCell("A2").value = `Range: ${range.startDate} to ${range.endDate}   |   Filters: ${filterSummaryText}`
  wsDetails.getCell("A2").font = { italic: true, size: 10, color: { argb: "FF4B5563" } }

  const detailCols = [
    { header: "#", width: 5 },
    { header: "Date", width: 13 },
    { header: "SKU", width: 14 },
    { header: "Material Name", width: 26 },
    { header: "Category", width: 15 },
    { header: "Vendor / Supplier", width: 22 },
    { header: "Unit", width: 8 },
    { header: "Opening Stock\n(Before Start)", width: 14 },
    { header: "Qty Used", width: 11 },
    { header: "Unit Price\n(AED)", width: 13 },
    { header: "Usage Value\n(AED)", width: 15 },
    { header: "Closing Stock\n(End)", width: 13 },
    { header: "Work Order", width: 16 },
    { header: "Customer Name", width: 22 },
    { header: "Customer Phone", width: 15 },
    { header: "Recorded By", width: 18 },
    { header: "Notes", width: 28 },
  ]
  detailCols.forEach((c, idx) => {
    wsDetails.getColumn(idx + 1).width = c.width
  })

  const detHeader = wsDetails.getRow(4)
  detailCols.forEach((c, idx) => {
    detHeader.getCell(idx + 1).value = c.header
  })
  styleHeaderRow(detHeader, "FF2563EB")
  detHeader.height = 28

  const allMovements: { item: UsageItemRecord; mv: UsageMovementRecord }[] = []
  for (const item of usage) {
    for (const mv of item.movements || []) {
      allMovements.push({ item, mv })
    }
  }
  allMovements.sort((a, b) => new Date(b.mv.createdAt).getTime() - new Date(a.mv.createdAt).getTime())

  let detTotalQty = 0
  let detTotalVal = 0

  allMovements.forEach(({ item, mv }, idx) => {
    const r = wsDetails.getRow(5 + idx)
    const isEven = idx % 2 === 1
    detTotalQty += mv.quantity || 0
    detTotalVal += mv.totalValue || 0

    const woDisplay =
      mv.workOrderRef?.workOrderId ||
      (mv.referenceType === "MANUAL_ADJUSTMENT" ? "Manual Adjustment" : "General / Unassigned")

    const rowVals = [
      idx + 1,
      new Date(mv.createdAt).toISOString().slice(0, 10),
      item.sku || "-",
      item.itemName,
      item.category,
      mv.vendorName || item.vendorName || "N/A",
      item.unit,
      item.openingStock || 0,
      mv.quantity || 0,
      mv.unitPrice || item.unitPrice || 0,
      mv.totalValue || 0,
      item.closingStock || 0,
      woDisplay,
      mv.workOrderRef?.customerName || "-",
      mv.workOrderRef?.customerPhone || "-",
      mv.createdBy || "-",
      mv.notes || "-",
    ]

    rowVals.forEach((v, colIdx) => {
      const cell = r.getCell(colIdx + 1)
      cell.value = v
      const cNum = colIdx + 1
      if (cNum === 1 || cNum === 2 || cNum === 7) styleDataCell(cell, isEven, undefined, "center")
      else if (cNum === 8 || cNum === 9 || cNum === 12) styleDataCell(cell, isEven, QTY_FMT, "right")
      else if (cNum === 10 || cNum === 11) {
        styleDataCell(cell, isEven, CURRENCY_FMT, "right")
        if (cNum === 11) cell.font = { bold: true }
      } else styleDataCell(cell, isEven, undefined, "left")
    })
  })

  const detTotRow = wsDetails.getRow(5 + allMovements.length)
  detTotRow.height = 24
  detTotRow.getCell(4).value = `TOTAL (${allMovements.length} transactions)`
  detTotRow.getCell(9).value = detTotalQty
  detTotRow.getCell(11).value = detTotalVal
  for (let c = 1; c <= 17; c++) {
    const cell = detTotRow.getCell(c)
    cell.font = { bold: true, size: 10 }
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } }
    if (c === 9) { cell.numFmt = QTY_FMT; cell.alignment = { vertical: "middle", horizontal: "right" } }
    if (c === 11) { cell.numFmt = CURRENCY_FMT; cell.alignment = { vertical: "middle", horizontal: "right" } }
  }

  wsDetails.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, 4 + allMovements.length), column: 17 },
  }

  // =========================================================================
  // SHEET 3: Work Order Material Costs Breakdown
  // =========================================================================
  const wsWO = wb.addWorksheet("By Work Order", {
    views: [{ state: "frozen", ySplit: 4 }],
  })

  wsWO.mergeCells("A1:I1")
  const woTitle = wsWO.getCell("A1")
  woTitle.value = `WORK ORDER MATERIAL CONSUMPTION & COST — ${range.label.toUpperCase()}`
  woTitle.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } }
  woTitle.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } }
  woTitle.alignment = { vertical: "middle", horizontal: "left", indent: 1 }
  wsWO.getRow(1).height = 26

  wsWO.mergeCells("A2:I2")
  wsWO.getCell("A2").value = `Range: ${range.startDate} to ${range.endDate}`
  wsWO.getCell("A2").font = { italic: true, size: 10, color: { argb: "FF4B5563" } }

  const woCols = [
    { header: "#", width: 5 },
    { header: "Work Order", width: 16 },
    { header: "Customer", width: 22 },
    { header: "Status", width: 18 },
    { header: "Furniture / Project", width: 20 },
    { header: "Distinct Materials", width: 15 },
    { header: "Total Qty Used", width: 14 },
    { header: "Total Material Cost (AED)", width: 20 },
    { header: "Vendors & Materials Breakdown", width: 55 },
  ]
  woCols.forEach((c, idx) => { wsWO.getColumn(idx + 1).width = c.width })

  const woHeader = wsWO.getRow(4)
  woCols.forEach((c, idx) => { woHeader.getCell(idx + 1).value = c.header })
  styleHeaderRow(woHeader, "FF2563EB")

  let woGrandQty = 0
  let woGrandVal = 0

  workOrderBreakdown.forEach((wo, idx) => {
    const r = wsWO.getRow(5 + idx)
    const isEven = idx % 2 === 1
    woGrandQty += wo.totalQty || 0
    woGrandVal += wo.totalValue || 0

    const matBreakdown = (wo.materials || [])
      .map((m) => `${m.itemName} (${m.qty} ${m.unit}, AED ${(m.value || 0).toFixed(2)}${m.vendorName ? `, Vendor: ${m.vendorName}` : ""})`)
      .join(" | ")

    const vals = [
      idx + 1,
      wo.workOrderId,
      wo.customerName || "-",
      (wo.status || "-").replace(/_/g, " "),
      wo.furnitureType || wo.projectType || "-",
      wo.itemCount || 0,
      wo.totalQty || 0,
      wo.totalValue || 0,
      matBreakdown || "-",
    ]
    vals.forEach((v, colIdx) => {
      const cell = r.getCell(colIdx + 1)
      cell.value = v
      const cNum = colIdx + 1
      if (cNum === 1 || cNum === 6) styleDataCell(cell, isEven, QTY_FMT, "center")
      else if (cNum === 7) styleDataCell(cell, isEven, QTY_FMT, "right")
      else if (cNum === 8) {
        styleDataCell(cell, isEven, CURRENCY_FMT, "right")
        cell.font = { bold: true }
      } else styleDataCell(cell, isEven, undefined, "left")
    })
  })

  const woTotRow = wsWO.getRow(5 + workOrderBreakdown.length)
  woTotRow.height = 24
  woTotRow.getCell(2).value = "TOTAL"
  woTotRow.getCell(7).value = woGrandQty
  woTotRow.getCell(8).value = woGrandVal
  for (let c = 1; c <= 9; c++) {
    const cell = woTotRow.getCell(c)
    cell.font = { bold: true, size: 10 }
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } }
    if (c === 7) { cell.numFmt = QTY_FMT; cell.alignment = { vertical: "middle", horizontal: "right" } }
    if (c === 8) { cell.numFmt = CURRENCY_FMT; cell.alignment = { vertical: "middle", horizontal: "right" } }
  }

  // =========================================================================
  // SHEET 4: Stock In (Received / Returned Inventory)
  // =========================================================================
  const wsIn = wb.addWorksheet("Stock In (Received)", {
    views: [{ state: "frozen", ySplit: 4 }],
  })

  wsIn.mergeCells("A1:N1")
  const inTitle = wsIn.getCell("A1")
  inTitle.value = `INVENTORY RECEIVED / STOCK IN — ${range.label.toUpperCase()}`
  inTitle.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } }
  inTitle.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } }
  inTitle.alignment = { vertical: "middle", horizontal: "left", indent: 1 }
  wsIn.getRow(1).height = 26

  wsIn.mergeCells("A2:N2")
  wsIn.getCell("A2").value = `Range: ${range.startDate} to ${range.endDate}   |   Filters: ${filterSummaryText}`
  wsIn.getCell("A2").font = { italic: true, size: 10, color: { argb: "FF4B5563" } }

  const inCols = [
    { header: "#", width: 5 },
    { header: "Date", width: 13 },
    { header: "Type", width: 12 },
    { header: "SKU", width: 14 },
    { header: "Material Name", width: 28 },
    { header: "Category", width: 15 },
    { header: "Vendor / Supplier", width: 22 },
    { header: "Unit", width: 8 },
    { header: "Qty Received", width: 13 },
    { header: "Unit Price\n(AED)", width: 14 },
    { header: "Total Value\n(AED)", width: 16 },
    { header: "Recorded By", width: 18 },
    { header: "Reference", width: 18 },
    { header: "Notes", width: 30 },
  ]
  inCols.forEach((c, idx) => { wsIn.getColumn(idx + 1).width = c.width })

  const inHeader = wsIn.getRow(4)
  inCols.forEach((c, idx) => { inHeader.getCell(idx + 1).value = c.header })
  styleHeaderRow(inHeader, "FF059669")
  inHeader.height = 28

  let inTotalQty = 0
  let inTotalVal = 0

  incomingMovements.forEach((mv, idx) => {
    const r = wsIn.getRow(5 + idx)
    const isEven = idx % 2 === 1
    inTotalQty += mv.quantity || 0
    inTotalVal += mv.totalValue || 0

    const refLabel = mv.referenceType
      ? `${mv.referenceType.replace(/_/g, " ")}${mv.referenceId ? ` (${mv.referenceId})` : ""}`
      : "-"

    const rowVals = [
      idx + 1,
      new Date(mv.createdAt).toISOString().slice(0, 10),
      mv.type,
      mv.sku || "-",
      mv.itemName,
      mv.category,
      mv.vendorName || "N/A",
      mv.unit,
      mv.quantity || 0,
      mv.unitPrice || 0,
      mv.totalValue || 0,
      mv.createdBy || "-",
      refLabel,
      mv.notes || "-",
    ]

    rowVals.forEach((v, colIdx) => {
      const cell = r.getCell(colIdx + 1)
      cell.value = v
      const cNum = colIdx + 1
      if (cNum === 1 || cNum === 2 || cNum === 3 || cNum === 8) styleDataCell(cell, isEven, undefined, "center")
      else if (cNum === 9) {
        styleDataCell(cell, isEven, QTY_FMT, "right")
        cell.font = { bold: true, color: { argb: "FF047857" } }
      } else if (cNum === 10 || cNum === 11) {
        styleDataCell(cell, isEven, CURRENCY_FMT, "right")
        if (cNum === 11) cell.font = { bold: true, color: { argb: "FF047857" } }
      } else styleDataCell(cell, isEven, undefined, "left")
    })
  })

  const inTotRow = wsIn.getRow(5 + incomingMovements.length)
  inTotRow.height = 24
  inTotRow.getCell(5).value = `TOTAL (${incomingMovements.length} entries)`
  inTotRow.getCell(9).value = inTotalQty
  inTotRow.getCell(11).value = inTotalVal
  for (let c = 1; c <= 14; c++) {
    const cell = inTotRow.getCell(c)
    cell.font = { bold: true, size: 10 }
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } }
    if (c === 9) { cell.numFmt = QTY_FMT; cell.alignment = { vertical: "middle", horizontal: "right" } }
    if (c === 11) { cell.numFmt = CURRENCY_FMT; cell.alignment = { vertical: "middle", horizontal: "right" } }
  }

  wsIn.autoFilter = {
    from: { row: 4, column: 1 },
    to: { row: Math.max(4, 4 + incomingMovements.length), column: 14 },
  }

  const buf = await wb.xlsx.writeBuffer()
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  const fileSuffix = range.month || `${range.startDate}_to_${range.endDate}`
  a.href = url
  a.download = `inventory-usage-report-${fileSuffix}.xlsx`
  a.click()
  URL.revokeObjectURL(url)
}
