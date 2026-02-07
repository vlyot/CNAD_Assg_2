import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ResidentHeader } from '@/components/resident/ResidentHeader'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useTabletAuth } from '@/context/TabletAuthContext'
import { listUserVouchers, revealVoucher, type VoucherRedemption } from '@/services/gamificationService'

function formatDate(value: string | undefined | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}

export function RedemptionsPage() {
  const navigate = useNavigate()
  const { currentUser } = useTabletAuth()
  const [vouchers, setVouchers] = useState<VoucherRedemption[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let mounted = true
    async function load() {
      if (!currentUser) return
      try {
        const data = await listUserVouchers(currentUser.id)
        if (!mounted) return
        setVouchers(data)
      } catch (err: any) {
        if (!mounted) return
        setError(err?.message || 'Failed to load vouchers')
      } finally {
        if (mounted) setLoading(false)
      }
    }
    load()
    return () => {
      mounted = false
    }
  }, [currentUser])

  async function handleReveal(id: string) {
    try {
      await revealVoucher(id)
      if (!currentUser) return
      const data = await listUserVouchers(currentUser.id)
      setVouchers(data)
    } catch (err: any) {
      setError(err?.message || 'Failed to reveal voucher')
    }
  }

  if (!currentUser) return null

  return (
    <div className="min-h-screen bg-background">
      <ResidentHeader currentTime={new Date()} />
      <main className="container mx-auto px-6 py-6 space-y-6">
         <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold">Redemptions</h1>
            <p className="text-sm text-muted-foreground">
              View and reveal your voucher codes.
            </p>
          </div>

          <Button
            variant="outline"
            onClick={() => navigate('/resident/dashboard')}
            disabled={loading}
          >
            ← Back to Dashboard
          </Button>
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="grid grid-cols-1 gap-4">
          {loading && <p className="text-sm text-muted-foreground">Loading...</p>}
          {!loading && vouchers.length === 0 && (
            <p className="text-sm text-muted-foreground">No vouchers yet.</p>
          )}
          {vouchers.map((voucher) => (
            <Card key={voucher.id}>
              <CardHeader>
                <CardTitle>{voucher.pointsSpent} points voucher</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="text-sm text-muted-foreground">
                  Redeemed: {formatDate(voucher.createdAt)}
                </div>
                <div className="text-sm text-muted-foreground">
                  Status: {voucher.status}
                </div>
                {voucher.status === 'claimed' ? (
                  <div className="font-mono text-sm">{voucher.voucherCode}</div>
                ) : (
                  <Button className="bg-green-600 hover:bg-green-700" onClick={() => handleReveal(voucher.id)}>
                    Reveal Code
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </main>
    </div>
  )
}
