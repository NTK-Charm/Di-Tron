const mongoose = require('mongoose');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const reviewSchema = new mongoose.Schema({
  stayId: { type: String, required: true, index: true },
  orderId: { type: String, required: true, unique: true },
  orderCode: { type: String, default: '' },
  userId: { type: String, required: true, index: true },
  userEmail: { type: String, required: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  city: { type: String, default: '', trim: true },
  avatar: { type: String, default: '' },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

const MongooseReview = mongoose.models.Review || mongoose.model('Review', reviewSchema);

const Review = {
  find(...args) {
    if (getDBStatus()) return MongooseReview.find(...args);
    return fileDB.reviews.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseReview.findOne(...args);
    return fileDB.reviews.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseReview.findById(...args);
    return fileDB.reviews.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseReview.create(...args);
    return fileDB.reviews.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseReview.findByIdAndUpdate(...args);
    return fileDB.reviews.findByIdAndUpdate(...args);
  },
  findByIdAndDelete(...args) {
    if (getDBStatus()) return MongooseReview.findByIdAndDelete(...args);
    return fileDB.reviews.findByIdAndDelete(...args);
  },
};

module.exports = Review;
