# Gamification Service (MVP)

Endpoints:
- `GET /api/gamification/user/:userId`
- `POST /api/gamification/award-points` `{ userId, points }`
- `POST /api/gamification/check-badges` `{ userId }`
- `POST /api/gamification/redeem-voucher` `{ userId, points }`
- `GET /api/gamification/stats`
- `GET /api/gamification/vouchers`

Daily streak job:
- Runs at midnight server time.
- Uses `dailyCompletionRate` (0-100) stored on `user_gamification`.

To update completion rate (example):
```
db.user_gamifications.updateOne(
  { userId: "<id>" },
  { $set: { dailyCompletionRate: 100 } },
  { upsert: true }
)
```
