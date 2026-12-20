const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const voucherSchema = new mongoose.Schema({
  code: {
    type: String,
    required: [true, 'Mã voucher là bắt buộc'],
    unique: true,
    trim: true,
    uppercase: true,
    match: [/^[A-Z0-9_-]{4,24}$/, 'Mã voucher chỉ gồm chữ in hoa, số, "_" hoặc "-" (4–24 ký tự).'],
  },
  title: {
    type: String,
    required: [true, 'Tiêu đề voucher là bắt buộc'],
    trim: true,
  },
  description: {
    type: String,
    default: '',
    trim: true,
  },
  discountType: {
    type: String,
    enum: ['percent', 'fixed'],
    required: true,
  },
  discountValue: {
    type: Number,
    required: true,
    min: 1,
  },
  maxDiscountAmount: {
    type: Number,
    default: null,
    min: 0,
  },
  minOrderValue: {
    type: Number,
    default: 0,
    min: 0,
  },
  applicableTypes: {
    type: [String],
    default: [],
  },
  validFrom: {
    type: Date,
    required: true,
  },
  validTo: {
    type: Date,
    required: true,
  },
  usageLimitTotal: {
    type: Number,
    default: null,
    min: 1,
  },
  usageLimitPerUser: {
    type: Number,
    default: 1,
    min: 1,
  },
  isActive: {
    type: Boolean,
    default: true,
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

const MongooseVoucher = mongoose.models.Voucher || mongoose.model('Voucher', voucherSchema);

// Adapter hỗ trợ song song cả MongoDB Atlas và File Database
const Voucher = {
  find(...args) {
    if (getDBStatus()) return MongooseVoucher.find(...args);
    return fileDB.vouchers.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseVoucher.findOne(...args);
    return fileDB.vouchers.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseVoucher.findById(...args);
    return fileDB.vouchers.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseVoucher.create(...args);
    return fileDB.vouchers.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseVoucher.findByIdAndUpdate(...args);
    return fileDB.vouchers.findByIdAndUpdate(...args);
  },
  findByIdAndDelete(...args) {
    if (getDBStatus()) return MongooseVoucher.findByIdAndDelete(...args);
    return fileDB.vouchers.findByIdAndDelete(...args);
  },
  deleteMany(...args) {
    if (getDBStatus()) return MongooseVoucher.deleteMany(...args);
    return fileDB.vouchers.deleteMany(...args);
  },
};

module.exports = Voucher;
