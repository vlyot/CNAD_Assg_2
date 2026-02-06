const gamificationApi = import.meta.env.VITE_GAMIFICATION_API || 'http://localhost:3004'

export interface VoucherRedemption {
  id: string
  userId: string
  pointsSpent: number
  voucherCode: string
  status: 'claimed' | 'pending'
  createdAt: string
  claimedAt?: string | null
}

export async function listVouchers(): Promise<VoucherRedemption[]> {
  const res = await fetch(`${gamificationApi}/api/gamification/vouchers`)

  if (!res.ok) {
    let message = 'Failed to load vouchers'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default message
    }
    throw new Error(message)
  }

  return res.json()
}

export async function listUserVouchers(userId: string): Promise<VoucherRedemption[]> {
  const res = await fetch(`${gamificationApi}/api/gamification/vouchers?userId=${encodeURIComponent(userId)}`)

  if (!res.ok) {
    let message = 'Failed to load vouchers'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default message
    }
    throw new Error(message)
  }

  return res.json()
}

export async function redeemVoucher(userId: string, points: number) {
  const res = await fetch(`${gamificationApi}/api/gamification/redeem-voucher`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, points })
  })

  if (!res.ok) {
    let message = 'Failed to redeem voucher'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default message
    }
    throw new Error(message)
  }

  return res.json()
}

export async function revealVoucher(voucherId: string) {
  const res = await fetch(`${gamificationApi}/api/gamification/vouchers/${voucherId}/reveal`, {
    method: 'POST'
  })

  if (!res.ok) {
    let message = 'Failed to reveal voucher'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default message
    }
    throw new Error(message)
  }

  return res.json()
}

export interface UserGamification {
  userId: string
  points: number
  currentStreak: number
  longestStreak: number
}

export async function getUserGamification(userId: string): Promise<UserGamification> {
  const res = await fetch(`${gamificationApi}/api/gamification/user/${userId}`)

  if (!res.ok) {
    let message = 'Failed to load gamification stats'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default message
    }
    throw new Error(message)
  }

  return res.json()
}
