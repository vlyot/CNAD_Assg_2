import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ResidentHeader } from '@/components/resident/ResidentHeader'
import { useTabletAuth } from '@/context/TabletAuthContext'
import { getUserGamification, redeemVoucher } from '@/services/gamificationService'

const TIERS = [
  { label: '$5 NTUC Voucher', points: 50 },
  { label: '$10 NTUC Voucher', points: 100 },
  { label: '$20 NTUC Voucher', points: 200 }
]

export function StorePage() {
  const navigate = useNavigate()
  const { currentUser } = useTabletAuth()
  const [points, setPoints] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let mounted = true
    async function load() {
      if (!currentUser) return
      try {
        const data = await getUserGamification(currentUser.id)
        if (!mounted) return
        setPoints(data.points || 0)
      } catch (err: any) {
        if (!mounted) return
        setError(err?.message || 'Failed to load points')
      }
    }
    load()
    return () => {
      mounted = false
    }
  }, [currentUser])

  async function handleRedeem(pointsCost: number) {
    if (!currentUser) return
    setLoading(true)
    setError(null)
    try {
      await redeemVoucher(currentUser.id, pointsCost)
      const data = await getUserGamification(currentUser.id)
      setPoints(data.points || 0)
      navigate('/resident/redemptions')
    } catch (err: any) {
      setError(err?.message || 'Failed to redeem voucher')
    } finally {
      setLoading(false)
    }
  }

  if (!currentUser) return null

  return (
    <div className="min-h-screen bg-background">
      <ResidentHeader currentTime={new Date()} />
      <main className="container mx-auto px-6 py-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
          <h1 className="text-2xl font-semibold">Voucher Store</h1>
          <p className="text-sm text-muted-foreground">
            Use your points to redeem vouchers.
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

        <Card>
          <CardHeader>
            <CardTitle>Available Points</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{points} pts</div>
          </CardContent>
        </Card>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {TIERS.map((tier) => (
            <Card key={tier.points}>
              <CardHeader>
                <CardTitle>{tier.label}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{tier.points} points</p>
                <Button
                  onClick={() => handleRedeem(tier.points)}
                  disabled={loading || points < tier.points}
                  className="bg-green-600 hover:bg-green-700"
                >
                  Redeem
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </main>
    </div>
  )
}
