import express, { Request, Response, NextFunction } from 'express';
import http from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import cors from 'cors';
import multer from 'multer';
import apiRoutes from './routes/api';
import importRoutes from './routes/importRoutes';
import './workers/stockLoadWorker'; // Start BullMQ background worker

const configuredOrigins = (process.env.FRONTEND_URL ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const isAllowedOrigin = (origin?: string) => {
  if (!origin) return true;
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return configuredOrigins.includes(normalizedOrigin)
    || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin);
};

const app = express();
const server = http.createServer(app);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET is required');

// Socket.io setup with JWT authentication and company room isolation
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  },
});

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== 'string') {
    next(new Error('Authentication required'));
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (typeof decoded === 'string' || typeof decoded.companyId !== 'string') {
      next(new Error('Invalid authentication token'));
      return;
    }

    socket.data.companyId = decoded.companyId;
    next();
  } catch {
    next(new Error('Invalid or expired token'));
  }
});

io.on('connection', (socket) => {
  const companyId = socket.data.companyId;
  if (typeof companyId === 'string') {
    socket.join(companyId);
  }
});

// Make Socket.io accessible inside route handlers via req.app.get('io')
app.set('io', io);

// Global middleware
app.use(cors({
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
}));
app.use(express.json());

app.get('/api/v1/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Mount feature routers
app.use('/api/v1/imports', importRoutes);
app.use('/api/v1', apiRoutes);

// Central error handler so Multer/file validation errors return clean JSON
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `Upload error: ${err.message}` });
    return;
  }
  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = Number(process.env.PORT) || 4000;
server.listen(PORT, () => {
  console.log(`StockRoom API & Socket server running on port ${PORT}`);
});

export { app, server, io };