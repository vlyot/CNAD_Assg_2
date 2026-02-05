import { useEffect, useMemo, useState } from 'react'
import { StaffHeader } from '@/components/staff/StaffHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import * as accountService from '@/services/accountService'
import { listVouchers, type VoucherRedemption } from '@/services/gamificationService'

interface VoucherRow extends VoucherRedemption {
  residentName: string
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function VouchersPage() {
  const [rows, setRows] = useState<VoucherRow[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    async function load() {
      try {
        const vouchers = await listVouchers()
        let users: Awaited<ReturnType<typeof accountService.listUsers>> = []
        try {
          users = await accountService.listUsers({ role: 'resident' })
        } catch {
          users = []
        }
        if (!mounted) return
        const userMap = new Map(users.map((u) => [u.id, u.username]))
        const mapped = vouchers.map((v) => ({
          ...v,
          residentName: userMap.get(v.userId) || `User ${v.userId.slice(0, 6)}`
        }))
        setRows(mapped)
        setError(null)
      } catch (err: any) {
        if (!mounted) return
        setError(err?.message || 'Failed to load voucher log')
      } finally {
        if (mounted) setIsLoading(false)
      }
    }
    load()
    return () => {
      mounted = false
    }
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return rows
    return rows.filter(
      (row) =>
        row.residentName.toLowerCase().includes(q) ||
        row.voucherCode.toLowerCase().includes(q)
    )
  }, [rows, query])

  function exportCsv() {
    const header = ['Resident Name', 'Points Spent', 'Voucher Code', 'Redemption Date', 'Status']
    const lines = filtered.map((row) => [
      row.residentName,
      String(row.pointsSpent),
      row.voucherCode,
      formatDate(row.status === 'claimed' ? row.claimedAt : row.createdAt),
      row.status,
    ])
    const csv = [header, ...lines].map((line) => line.join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `voucher-audit-log-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="min-h-screen bg-background">
      <StaffHeader />
      <main className="container mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold">Voucher Audit Log</h2>
            <p className="text-sm text-muted-foreground">
              Track redemptions, points spent, and voucher status.
            </p>
          </div>
          <Button onClick={exportCsv} disabled={filtered.length === 0}>
            Export CSV
          </Button>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border px-4 py-4 md:flex-row md:items-center md:justify-between">
            <Input
              placeholder="Search by resident name or voucher code..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="md:max-w-lg"
            />
            <p className="text-sm text-muted-foreground">
              {isLoading ? 'Loading...' : `Showing ${filtered.length} of ${rows.length} vouchers`}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Resident Name</th>
                  <th className="px-4 py-3 font-medium">Points Spent</th>
                  <th className="px-4 py-3 font-medium">Voucher Code</th>
                  <th className="px-4 py-3 font-medium">Redemption Date</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-4 py-3">{row.residentName}</td>
                    <td className="px-4 py-3">{row.pointsSpent}</td>
                    <td className="px-4 py-3 font-mono text-xs">{row.voucherCode}</td>
                    <td className="px-4 py-3">
                      {formatDate(row.status === 'claimed' ? row.claimedAt : row.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={row.status === 'claimed' ? 'default' : 'secondary'}>
                        {row.status === 'claimed' ? 'Claimed' : 'Pending'}
                      </Badge>
                    </td>
                  </tr>
                ))}
                {!isLoading && filtered.length === 0 && (
                  <tr>
                    <td className="px-4 py-6 text-center text-muted-foreground" colSpan={5}>
                      No vouchers found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  )
}
