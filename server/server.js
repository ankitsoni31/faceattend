const express = require('express');
const cors = require('cors');
require('dotenv').config();

const connectDB = require('./config/db');
const { securityHeaders } = require('./middleware/authMiddleware');
const { departmentsRouter, enrollmentsRouter, schedulesRouter } = require('./routes/academics');

const app = express();

// Trust proxy headers when deployed behind Render/reverse proxies
app.set('trust proxy', 1);

// Security & CORS Middleware
app.use(securityHeaders);

const allowedOrigins = (process.env.CLIENT_URL || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (curl/mobile/server-to-server) or when CLIENT_URL is not restricted
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true
  })
);
app.use(express.json({ limit: '5mb' }));

// API Routes (10-collection architecture)
app.use('/api/auth', require('./routes/auth'));
app.use('/api/faces', require('./routes/faces'));
app.use('/api/departments', departmentsRouter);
app.use('/api/subjects', require('./routes/subjects'));
app.use('/api/enrollments', enrollmentsRouter);
app.use('/api/schedules', schedulesRouter);
app.use('/api/sessions', require('./routes/sessions'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/audit-logs', require('./routes/auditLogs'));

// Health route
app.get('/', (req, res) => {
  res.json({ message: '🚀 FaceAttend Server Running!' });
});

// Connect to MongoDB Atlas, then start server
const PORT = process.env.PORT || 5000;
connectDB()
  .then(() => {
    app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
  })
  .catch((err) => {
    console.error('❌ MongoDB connection failed:', err.message);
    process.exit(1);
  });
