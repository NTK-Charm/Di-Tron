const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const voucherRedemptionSchema = new mongoose.Schema({
  voucherId: {
    type: String,
    required: true,
    index: true,
  },
  voucherCode: {
    type: String,
    required: true,
    uppercase: true,
    trim: true,
  },
  orderId: {
    type: String,
    required: true,
    unique: true,
  },
  userId: {
    type: String,
    required: true,
    index: true,
  },
  userEmail: {
    type: String,
    default: '',
    lowercase: true,
    trim: true,
  },
  discountAmount: {
    type: Number,
    default: 0,
    min: 0,
  },
  status: {
    type: String,
    enum: ['reserved', 'used', 'released'],
    default: 'reserved',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

const MongooseVoucherRedemption = mongoose.models.VoucherRedemption
  || mongoose.model('VoucherRedemption', voucherRedemptionSchema);

// Adapter hỗ trợ song song cả MongoDB Atlas và File Database
const VoucherRedemption = {
  find(...args) {
    if (getDBStatus()) return MongooseVoucherRedemption.find(...args);
    return fileDB.voucherRedemptions.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseVoucherRedemption.findOne(...args);
    return fileDB.voucherRedemptions.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseVoucherRedemption.findById(...args);
    return fileDB.voucherRedemptions.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseVoucherRedemption.create(...args);
    return fileDB.voucherRedemptions.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseVoucherRedemption.findByIdAndUpdate(...args);
    return fileDB.voucherRedemptions.findByIdAndUpdate(...args);
  },
  deleteMany(...args) {
    if (getDBStatus()) return MongooseVoucherRedemption.deleteMany(...args);
    return fileDB.voucherRedemptions.deleteMany(...args);
  },
};

module.exports = VoucherRedemption;
