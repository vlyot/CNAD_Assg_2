const mongoose = require('mongoose');

const VoucherRedemptionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    pointsSpent: { type: Number, required: true },
    voucherCode: { type: String, required: true, unique: true },
    status: { type: String, enum: ['claimed', 'pending'], default: 'claimed' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('VoucherRedemption', VoucherRedemptionSchema);
