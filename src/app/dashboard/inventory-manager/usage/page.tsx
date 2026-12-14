"use client"

import { Button } from "@/components/ui/button"
import { InventoryUsageReport } from "@/components/inventory/inventory-usage-report"
import { ArrowLeft } from "lucide-react"
import { useRouter } from "next/navigation"

export default function InventoryUsagePage() {
  const router = useRouter()

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <Button variant="ghost" size="sm" onClick={() => router.back()} className="text-gray-500 hover:text-gray-900 -ml-2">
          <ArrowLeft className="h-4 w-4 mr-1" /> Back
        </Button>
      </div>
      <InventoryUsageReport />
    </div>
  )
}
