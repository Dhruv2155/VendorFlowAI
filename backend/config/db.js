const mongoose = require('mongoose');

const connectDB = async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vendorflow';
  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
    });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
    return conn;
  } catch (error) {
    console.error('\n❌ MongoDB Connection Error:', error.message);
    console.error('---------------------------------------------------------');
    console.error('Please ensure MongoDB is running or specify a valid MONGODB_URI in backend/.env:');
    console.error('1. Start local MongoDB daemon: mongod');
    console.error('2. Or use MongoDB Atlas free cloud cluster:');
    console.error('   Set MONGODB_URI=mongodb+srv://<user>:<password>@cluster.mongodb.net/vendorflow in backend/.env\n');
    process.exit(1);
  }
};

module.exports = connectDB;
