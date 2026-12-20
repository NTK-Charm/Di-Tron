const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const staySchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Tên chỗ ở không được để trống'],
    trim: true,
  },
  type: {
    type: String,
    required: true,
    default: 'Homestay',
  },
  place: {
    type: String,
    required: [true, 'Địa điểm không được để trống'],
    trim: true,
  },
  detail: {
    type: String,
    default: '2 khách · 1 phòng ngủ',
  },
  maxGuests: {
    type: Number,
    min: 1,
  },
  beds: {
    type: Number,
    min: 1,
  },
  singleBeds: {
    type: Number,
    min: 0,
  },
  doubleBeds: {
    type: Number,
    min: 0,
  },
  amenities: {
    type: [String],
    default: ['wifi'],
  },
  rating: {
    type: Number,
    default: 0,
    min: 0,
    max: 5,
  },
  reviewCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  price: {
    type: Number,
    required: [true, 'Giá phòng / đêm là bắt buộc'],
    min: 0,
  },
  image: {
    type: String,
    required: [true, 'Link ảnh chỗ ở là bắt buộc'],
  },
  images: {
    type: [{
      type: String,
      maxlength: [6 * 1024 * 1024, 'Mỗi ảnh không được vượt quá 6 MB sau khi xử lý'],
    }],
    default: [],
    validate: {
      validator: images => images.length <= 5,
      message: 'Mỗi chỗ nghỉ chỉ được có tối đa 5 ảnh',
    },
  },
  path: {
    type: String,
    default: '',
  },
  badge: {
    type: String,
    default: '',
  },
  features: {
    type: String,
    default: 'Wifi · Bếp · Ban công',
  },
  ownerEmail: {
    type: String,
    default: 'admin@ditron.vn',
    lowercase: true,
    trim: true,
  },
  status: {
    type: String,
    enum: ['active', 'hidden', 'draft'],
    default: 'active',
  },
  blockedDates: {
    type: [String],
    default: [],
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const MongooseStay = mongoose.models.Stay || mongoose.model('Stay', staySchema);

// Adapter hỗ trợ song song cả MongoDB Atlas và File Database
const Stay = {
  find(...args) {
    if (getDBStatus()) return MongooseStay.find(...args);
    return fileDB.stays.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseStay.findOne(...args);
    return fileDB.stays.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseStay.findById(...args);
    return fileDB.stays.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseStay.create(...args);
    return fileDB.stays.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseStay.findByIdAndUpdate(...args);
    return fileDB.stays.findByIdAndUpdate(...args);
  },
  findByIdAndDelete(...args) {
    if (getDBStatus()) return MongooseStay.findByIdAndDelete(...args);
    return fileDB.stays.findByIdAndDelete(...args);
  },
  deleteMany(...args) {
    if (getDBStatus()) return MongooseStay.deleteMany(...args);
    return fileDB.stays.deleteMany(...args);
  },
};

module.exports = Stay;
