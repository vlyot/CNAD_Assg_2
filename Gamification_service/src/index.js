const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const cron = require('node-cron');
require('dotenv').config();

const UserGamification = require('./models/userGamification.model');
const Badge = require('./models/badge.model');
const UserBadge = require('./models/userBadge.model');
const VoucherRedemption = require('./models/voucherRedemption.model');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.GAMIFICATION_SERVICE_PORT || 3004;
const DB_NAME = process.env.GAMIFICATION_DB_NAME || 'gamification';

async function connectDb() {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: DB_NAME });
  console.log(`Connected to MongoDB (db: ${DB_NAME})`);
}

async function ensureBadges() {
  const seed = [
    { code: 'FIRST_WEEK', name: 'First Week', description: '7-day streak', streakRequired: 7 },
    { code: 'PERFECT_MONTH', name: 'Perfect Month', description: '30-day streak', streakRequired: 30 }
  ];

  for (const badge of seed) {
    // Upsert by code
    await Badge.updateOne(
      { code: badge.code },
      { $setOnInsert: badge },
      { upsert: true }
    );
  }
}

async function awardBadgesForUser(userId, gamification) {
  const badges = await Badge.find().lean();
  const owned = await UserBadge.find({ userId }).lean();
  const ownedIds = new Set(owned.map((b) => String(b.badgeId)));

  const toAward = badges.filter((b) => {
    if (ownedIds.has(String(b._id))) return false;
    if (b.streakRequired && gamification.currentStreak < b.streakRequired) return false;
    if (b.pointsRequired && gamification.points < b.pointsRequired) return false;
    return true;
  });

  if (toAward.length === 0) return [];

  const created = [];
  for (const badge of toAward) {
    const userBadge = await UserBadge.create({ userId, badgeId: badge._id });
    created.push({ id: String(userBadge._id), badgeId: String(badge._id), code: badge.code, name: badge.name });
  }
  return created;
}

app.get('/health', (_, res) => {
  res.json({ status: 'ok' });
});

// GET /api/gamification/user/:userId
app.get('/api/gamification/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const stats = await UserGamification.findOne({ userId }).lean();
    const badges = await UserBadge.find({ userId }).populate('badgeId').lean();

    return res.json({
      userId,
      points: stats?.points || 0,
      currentStreak: stats?.currentStreak || 0,
      longestStreak: stats?.longestStreak || 0,
      badges: badges.map((b) => ({
        id: String(b.badgeId?._id || b.badgeId),
        name: b.badgeId?.name || 'Unknown',
        code: b.badgeId?.code || '',
        awardedAt: b.awardedAt
      }))
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/gamification/award-points (internal)
app.post('/api/gamification/award-points', async (req, res) => {
  try {
    const { userId, points = 0 } = req.body || {};
    if (!userId) return res.status(400).json({ message: 'userId is required' });
    if (typeof points !== 'number' || points <= 0) {
      return res.status(400).json({ message: 'points must be a positive number' });
    }

    const updated = await UserGamification.findOneAndUpdate(
      { userId },
      { $inc: { points }, $setOnInsert: { currentStreak: 0, longestStreak: 0 } },
      { new: true, upsert: true }
    );

    const awarded = await awardBadgesForUser(userId, updated);
    return res.json({ userId, points: updated.points, awarded });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/gamification/check-badges (internal stub)
app.post('/api/gamification/check-badges', async (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId) return res.status(400).json({ message: 'userId is required' });
    const stats = await UserGamification.findOne({ userId });
    if (!stats) return res.json({ userId, awarded: [] });
    const awarded = await awardBadgesForUser(userId, stats);
    return res.json({ userId, awarded });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/gamification/redeem-voucher
app.post('/api/gamification/redeem-voucher', async (req, res) => {
  try {
    const { userId, points } = req.body || {};
    if (!userId) return res.status(400).json({ message: 'userId is required' });
    if (typeof points !== 'number' || points <= 0) {
      return res.status(400).json({ message: 'points must be a positive number' });
    }

    const stats = await UserGamification.findOne({ userId });
    if (!stats || stats.points < points) {
      return res.status(400).json({ message: 'Insufficient points' });
    }

    stats.points -= points;
    await stats.save();

    const voucherCode = `VCH-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    const redemption = await VoucherRedemption.create({ userId, pointsSpent: points, voucherCode });

    return res.json({
      userId,
      pointsRemaining: stats.points,
      voucherCode,
      redemptionId: String(redemption._id),
      status: redemption.status
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/gamification/vouchers (audit log)
app.get('/api/gamification/vouchers', async (req, res) => {
  try {
    const filter = {};
    if (req.query.userId) filter.userId = String(req.query.userId);
    const redemptions = await VoucherRedemption.find(filter).sort({ createdAt: -1 }).lean();
    return res.json(
      redemptions.map((r) => ({
        id: String(r._id),
        userId: r.userId,
        pointsSpent: r.pointsSpent,
        voucherCode: r.voucherCode,
        status: r.status,
        createdAt: r.createdAt,
        claimedAt: r.claimedAt
      }))
    );
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/gamification/vouchers/:id/reveal
app.post('/api/gamification/vouchers/:id/reveal', async (req, res) => {
  try {
    const { id } = req.params;
    const redemption = await VoucherRedemption.findById(id);
    if (!redemption) return res.status(404).json({ message: 'Voucher not found' });

    if (redemption.status !== 'claimed') {
      redemption.status = 'claimed';
      redemption.claimedAt = new Date();
      await redemption.save();
    }

    return res.json({
      id: String(redemption._id),
      voucherCode: redemption.voucherCode,
      status: redemption.status,
      claimedAt: redemption.claimedAt
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/gamification/stats (staff dashboard aggregate)
app.get('/api/gamification/stats', async (_req, res) => {
  try {
    const [userStats, redemptions] = await Promise.all([
      UserGamification.find().lean(),
      VoucherRedemption.find().lean()
    ]);

    const totalUsers = userStats.length;
    const totalPoints = userStats.reduce((sum, u) => sum + (u.points || 0), 0);
    const totalRedemptions = redemptions.length;

    const topUsers = userStats
      .sort((a, b) => (b.points || 0) - (a.points || 0))
      .slice(0, 5)
      .map((u) => ({ userId: u.userId, points: u.points || 0 }));

    return res.json({
      totalUsers,
      totalPoints,
      totalRedemptions,
      topUsers
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE /api/gamification/user/:userId (cascade delete for user deletion)
app.delete('/api/gamification/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    console.log(`[deleteUserData] Deleting gamification data for userId: ${userId}`);

    // Delete user gamification stats
    const statsResult = await UserGamification.deleteMany({ userId });
    console.log(`[deleteUserData] Deleted ${statsResult.deletedCount} user gamification records`);

    // Delete user badges
    const badgesResult = await UserBadge.deleteMany({ userId });
    console.log(`[deleteUserData] Deleted ${badgesResult.deletedCount} user badges`);

    // Delete user voucher redemptions
    const vouchersResult = await VoucherRedemption.deleteMany({ userId });
    console.log(`[deleteUserData] Deleted ${vouchersResult.deletedCount} voucher redemptions`);

    return res.json({
      message: 'User gamification data deleted successfully',
      deletedStats: statsResult.deletedCount,
      deletedBadges: badgesResult.deletedCount,
      deletedVouchers: vouchersResult.deletedCount
    });
  } catch (err) {
    console.error('[deleteUserData] Error:', err);
    res.status(500).json({ message: err.message });
  }
});

connectDb()
  .then(async () => {
    await ensureBadges();
    app.listen(PORT, () => console.log(`Gamification service running on ${PORT}`));

    // Daily streak job (midnight server time)
    cron.schedule('0 0 * * *', async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const users = await UserGamification.find().lean();
      for (const user of users) {
        // Skip if already evaluated today
        if (user.lastEvaluatedDate && new Date(user.lastEvaluatedDate).getTime() === today.getTime()) {
          continue;
        }

        const rate = typeof user.dailyCompletionRate === 'number' ? user.dailyCompletionRate : null;
        let nextStreak = user.currentStreak || 0;

        if (rate !== null && rate >= 90) {
          nextStreak += 1;
        } else {
          nextStreak = 0;
        }

        const longest = Math.max(user.longestStreak || 0, nextStreak);

        await UserGamification.updateOne(
          { _id: user._id },
          {
            $set: {
              currentStreak: nextStreak,
              longestStreak: longest,
              lastEvaluatedDate: today
            }
          }
        );

        const updated = await UserGamification.findById(user._id);
        if (updated) {
          await awardBadgesForUser(String(updated.userId), updated);
        }
      }
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });
