const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const categorySchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Tên danh mục là bắt buộc'],
    unique: true,
    trim: true,
  },
  icon: {
    type: String,
    default: '🏠',
  },
  slug: {
    type: String,
    trim: true,
  },
  description: {
    type: String,
    default: '',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

const MongooseCategory = mongoose.models.Category || mongoose.model('Category', categorySchema);

// Adapter hỗ trợ song song cả MongoDB Atlas và File Database
const Category = {
  find(...args) {
    if (getDBStatus()) return MongooseCategory.find(...args);
    return fileDB.categories.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseCategory.findOne(...args);
    return fileDB.categories.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseCategory.findById(...args);
    return fileDB.categories.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseCategory.create(...args);
    return fileDB.categories.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseCategory.findByIdAndUpdate(...args);
    return fileDB.categories.findByIdAndUpdate(...args);
  },
  findByIdAndDelete(...args) {
    if (getDBStatus()) return MongooseCategory.findByIdAndDelete(...args);
    return fileDB.categories.findByIdAndDelete(...args);
  },
  deleteMany(...args) {
    if (getDBStatus()) return MongooseCategory.deleteMany(...args);
    return fileDB.categories.deleteMany(...args);
  },
};

module.exports = Category;
