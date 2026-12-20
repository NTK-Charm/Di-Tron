const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { getDBStatus } = require('../config/db');
const fileDB = require('../services/fileDB');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Vui lòng nhập họ và tên'],
    trim: true,
  },
  email: {
    type: String,
    required: [true, 'Vui lòng nhập email'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'Email không hợp lệ'],
  },
  password: {
    type: String,
    required: [true, 'Vui lòng nhập mật khẩu'],
    minlength: 6,
  },
  phone: {
    type: String,
    trim: true,
    default: '',
  },
  role: {
    type: String,
    enum: ['guest', 'owner', 'admin'],
    default: 'guest',
  },
  isLocked: {
    type: Boolean,
    default: false,
  },
  tokenVersion: {
    type: Number,
    default: 0,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err) {
    next(err);
  }
});

userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

userSchema.methods.toJSON = function () {
  const userObject = this.toObject();
  delete userObject.password;
  return userObject;
};

const MongooseUser = mongoose.models.User || mongoose.model('User', userSchema);

// Adapter hỗ trợ song song cả MongoDB Atlas và File Database
const User = {
  find(...args) {
    if (getDBStatus()) return MongooseUser.find(...args);
    return fileDB.users.find(...args);
  },
  findOne(...args) {
    if (getDBStatus()) return MongooseUser.findOne(...args);
    return fileDB.users.findOne(...args);
  },
  findById(...args) {
    if (getDBStatus()) return MongooseUser.findById(...args);
    return fileDB.users.findById(...args);
  },
  create(...args) {
    if (getDBStatus()) return MongooseUser.create(...args);
    return fileDB.users.create(...args);
  },
  findByIdAndUpdate(...args) {
    if (getDBStatus()) return MongooseUser.findByIdAndUpdate(...args);
    return fileDB.users.findByIdAndUpdate(...args);
  },
  findByIdAndDelete(...args) {
    if (getDBStatus()) return MongooseUser.findByIdAndDelete(...args);
    return fileDB.users.findByIdAndDelete(...args);
  },
  deleteMany(...args) {
    if (getDBStatus()) return MongooseUser.deleteMany(...args);
    return fileDB.users.deleteMany(...args);
  },
};

module.exports = User;
