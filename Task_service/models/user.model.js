// task_service/models/user.model.js
// Stub User model to satisfy Mongoose populate references
// Actual User model lives in Account_service
const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: String,
  email: String
}, {
  collection: 'users' // This collection doesn't exist in Task DB, but that's OK
});

module.exports = mongoose.model('User', userSchema);
