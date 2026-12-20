const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const amenityItemSchema = new mongoose.Schema({
  code: { type: String, required: true, trim: true, lowercase: true },
  label: { type: String, required: true, trim: true },
  icon: { type: String, default: '✨', trim: true },
}, { _id: false });

const systemConfigSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    default: 'default',
    trim: true,
  },
  serviceFeePerNight: {
    type: Number,
    default: 50000,
    min: 0,
  },
  platformCommissionRate: {
    type: Number,
    default: 0.1,
    min: 0,
    max: 0.5,
  },
  defaultCheckinTime: {
    type: String,
    default: '14:00',
    trim: true,
  },
  defaultCheckoutTime: {
    type: String,
    default: '11:00',
    trim: true,
  },
  cleaningBufferMinutes: {
    type: Number,
    default: 120,
    min: 0,
    max: 720,
  },
  pendingHoldMinutes: {
    type: Number,
    default: 30,
    min: 5,
    max: 1440,
  },
  codHoldHours: {
    type: Number,
    default: 24,
    min: 1,
    max: 168,
  },
  amenitiesCatalog: {
    type: [amenityItemSchema],
    default: [],
  },
  updatedBy: {
    type: String,
    default: 'system',
    trim: true,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const MongooseSystemConfig = mongoose.models.SystemConfig || mongoose.model('SystemConfig', systemConfigSchema);

// Adapter hỗ trợ song song cả MongoDB Atlas và File Database
const SystemConfig = {
  find(...args) {
    if (getDBStatus()) return MongooseSystemConfig.find(...args);
    return fileDB.systemConfigs.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseSystemConfig.findOne(...args);
    return fileDB.systemConfigs.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseSystemConfig.findById(...args);
    return fileDB.systemConfigs.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseSystemConfig.create(...args);
    return fileDB.systemConfigs.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseSystemConfig.findByIdAndUpdate(...args);
    return fileDB.systemConfigs.findByIdAndUpdate(...args);
  },
};

module.exports = SystemConfig;
