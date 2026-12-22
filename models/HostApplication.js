const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const hostApplicationSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: true,
    ref: 'User',
  },
  propertyName: {
    type: String,
    required: [true, 'Tên chỗ nghỉ là bắt buộc'],
    trim: true,
    maxlength: 120,
  },
  description: {
    type: String,
    required: [true, 'Mô tả chỗ nghỉ là bắt buộc'],
    trim: true,
    maxlength: 2000,
  },
  contactPhone: {
    type: String,
    required: [true, 'Số điện thoại liên hệ là bắt buộc'],
    trim: true,
    maxlength: 20,
  },
  area: {
    type: String,
    required: [true, 'Khu vực chỗ nghỉ là bắt buộc'],
    trim: true,
    maxlength: 120,
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
    index: true,
  },
  reason: {
    type: String,
    default: '',
    trim: true,
    maxlength: 500,
  },
  reviewedBy: {
    type: String,
    default: '',
  },
  reviewedAt: {
    type: Date,
    default: null,
  },
}, {
  timestamps: true,
});

hostApplicationSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);

const MongooseHostApplication = mongoose.models.HostApplication
  || mongoose.model('HostApplication', hostApplicationSchema);

const HostApplication = {
  find(...args) {
    if (getDBStatus()) return MongooseHostApplication.find(...args);
    return fileDB.hostApplications.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseHostApplication.findOne(...args);
    return fileDB.hostApplications.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseHostApplication.findById(...args);
    return fileDB.hostApplications.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseHostApplication.create(...args);
    return fileDB.hostApplications.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseHostApplication.findByIdAndUpdate(...args);
    return fileDB.hostApplications.findByIdAndUpdate(...args);
  },
  findOneAndUpdate(...args) {
    if (getDBStatus()) return MongooseHostApplication.findOneAndUpdate(...args);
    return fileDB.hostApplications.findOneAndUpdate(...args);
  },
  findByIdAndDelete(...args) {
    if (getDBStatus()) return MongooseHostApplication.findByIdAndDelete(...args);
    return fileDB.hostApplications.findByIdAndDelete(...args);
  },
  deleteMany(...args) {
    if (getDBStatus()) return MongooseHostApplication.deleteMany(...args);
    return fileDB.hostApplications.deleteMany(...args);
  },
};

module.exports = HostApplication;
