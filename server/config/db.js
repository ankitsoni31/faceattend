const dns = require('dns');
const mongoose = require('mongoose');

/**
 * Connect to MongoDB Atlas, falling back to public DNS servers when local ISP DNS
 * refuses SRV lookups (common on Windows networks).
 */
const connectDB = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error('MONGO_URI is missing in environment variables');
  }

  try {
    await mongoose.connect(uri);
    console.log('✅ MongoDB connected');
  } catch (err) {
    const isSrvRefused =
      err?.code === 'ECONNREFUSED' ||
      String(err?.message || '').includes('querySrv ECONNREFUSED');

    if (!isSrvRefused) {
      throw err;
    }

    console.warn('⚠️ Default DNS refused SRV lookup, retrying with Google/Cloudflare DNS...');
    dns.setServers(['8.8.8.8', '1.1.1.1']);
    await mongoose.connect(uri);
    console.log('✅ MongoDB connected (via public DNS fallback)');
  }
};

module.exports = connectDB;
