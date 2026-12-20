const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const staySnapshotSchema = new mongoose.Schema({
  stayId: { type: String, default: '' },
  name: { type: String, default: '' },
  type: { type: String, default: '' },
  place: { type: String, default: '' },
  detail: { type: String, default: '' },
  image: { type: String, default: '' },
  features: { type: String, default: '' },
  price: { type: Number, default: 0 },
}, { _id: false });

const orderSchema = new mongoose.Schema({
  orderCode: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  stayName: {
    type: String,
    required: [true, 'Tên chỗ nghỉ là bắt buộc'],
    trim: true,
  },
  stayId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Stay',
  },
  staySnapshot: {
    type: staySnapshotSchema,
    default: undefined,
  },
  guestName: {
    type: String,
    required: [true, 'Tên khách hàng là bắt buộc'],
    trim: true,
  },
  guestEmail: {
    type: String,
    required: [true, 'Email khách hàng là bắt buộc'],
    lowercase: true,
    trim: true,
  },
  phone: {
    type: String,
    required: [true, 'Số điện thoại là bắt buộc'],
    trim: true,
  },
  checkin: {
    type: String,
    required: [true, 'Ngày nhận phòng là bắt buộc'],
  },
  checkout: {
    type: String,
    required: [true, 'Ngày trả phòng là bắt buộc'],
  },
  checkinTime: {
    type: String,
    default: '',
  },
  checkoutTime: {
    type: String,
    default: '',
  },
  nights: {
    type: Number,
    default: 1,
    min: 1,
  },
  rooms: {
    type: Number,
    default: 1,
    min: 1,
  },
  guests: {
    type: String,
    default: '2 khách',
  },
  roomSubtotal: {
    type: Number,
    default: 0,
    min: 0,
  },
  serviceFee: {
    type: Number,
    default: 0,
    min: 0,
  },
  total: {
    type: Number,
    required: [true, 'Tổng tiền là bắt buộc'],
    min: 0,
  },
  voucherCode: {
    type: String,
    default: '',
    trim: true,
    uppercase: true,
  },
  discountAmount: {
    type: Number,
    default: 0,
    min: 0,
  },
  commissionRate: {
    type: Number,
    default: 0,
    min: 0,
    max: 1,
  },
  commissionAmount: {
    type: Number,
    default: 0,
    min: 0,
  },
  hostNetAmount: {
    type: Number,
    default: 0,
    min: 0,
  },
  paymentMethod: {
    type: String,
    default: 'sandbox',
  },
  paymentStatus: {
    type: String,
    enum: ['unpaid', 'reported_pending_verification', 'paid', 'refund_pending', 'refunded', 'not_required'],
    default: 'unpaid',
  },
  status: {
    type: String,
    enum: ['confirmed', 'pending', 'cancelled', 'completed', 'expired'],
    default: 'pending',
  },
  expiresAt: {
    type: Date,
  },
  expiredAt: {
    type: Date,
  },
  cancelledAt: {
    type: Date,
  },
  cancelledBy: {
    type: String,
    default: '',
    trim: true,
  },
  refundedAt: {
    type: Date,
  },
  refundedBy: {
    type: String,
    default: '',
    trim: true,
  },
  note: {
    type: String,
    default: '',
    trim: true,
  },
  invoiceRequested: {
    type: Boolean,
    default: false,
  },
  invoiceInfo: {
    companyName: { type: String, default: '', trim: true },
    taxCode: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    email: { type: String, default: '', lowercase: true, trim: true },
  },
  ownerEmail: {
    type: String,
    default: '',
    lowercase: true,
    trim: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const MongooseOrder = mongoose.models.Order || mongoose.model('Order', orderSchema);

// Adapter hỗ trợ song song cả MongoDB Atlas và File Database
const Order = {
  find(...args) {
    if (getDBStatus()) return MongooseOrder.find(...args);
    return fileDB.orders.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseOrder.findOne(...args);
    return fileDB.orders.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseOrder.findById(...args);
    return fileDB.orders.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseOrder.create(...args);
    return fileDB.orders.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseOrder.findByIdAndUpdate(...args);
    return fileDB.orders.findByIdAndUpdate(...args);
  },
  findOneAndUpdate(...args) {
    if (getDBStatus()) return MongooseOrder.findOneAndUpdate(...args);
    return fileDB.orders.findOneAndUpdate(...args);
  },
  findByIdAndDelete(...args) {
    if (getDBStatus()) return MongooseOrder.findByIdAndDelete(...args);
    return fileDB.orders.findByIdAndDelete(...args);
  },
  deleteMany(...args) {
    if (getDBStatus()) return MongooseOrder.deleteMany(...args);
    return fileDB.orders.deleteMany(...args);
  },
};

module.exports = Order;
