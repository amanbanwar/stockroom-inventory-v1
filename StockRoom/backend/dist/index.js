"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.io = exports.server = exports.app = void 0;
const express_1 = __importDefault(require("express"));
const http_1 = __importDefault(require("http"));
const socket_io_1 = require("socket.io");
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const cors_1 = __importDefault(require("cors"));
const multer_1 = __importDefault(require("multer"));
const api_1 = __importDefault(require("./routes/api"));
const importRoutes_1 = __importDefault(require("./routes/importRoutes"));
require("./workers/stockLoadWorker"); // Start BullMQ background worker
const configuredOrigins = (process.env.FRONTEND_URL ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
const isAllowedOrigin = (origin) => {
    if (!origin)
        return true;
    const normalizedOrigin = origin.replace(/\/+$/, '');
    return configuredOrigins.includes(normalizedOrigin)
        || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin);
};
const app = (0, express_1.default)();
exports.app = app;
const server = http_1.default.createServer(app);
exports.server = server;
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET)
    throw new Error('JWT_SECRET is required');
// Socket.io setup with JWT authentication and company room isolation
const io = new socket_io_1.Server(server, {
    cors: {
        origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
    },
});
exports.io = io;
io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string') {
        next(new Error('Authentication required'));
        return;
    }
    try {
        const decoded = jsonwebtoken_1.default.verify(token, JWT_SECRET);
        if (typeof decoded === 'string' || typeof decoded.companyId !== 'string') {
            next(new Error('Invalid authentication token'));
            return;
        }
        socket.data.companyId = decoded.companyId;
        next();
    }
    catch {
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
app.use((0, cors_1.default)({
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
}));
app.use(express_1.default.json());
app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
});
// Mount feature routers
app.use('/api/v1/imports', importRoutes_1.default);
app.use('/api/v1', api_1.default);
// Central error handler so Multer/file validation errors return clean JSON
app.use((err, _req, res, _next) => {
    if (err instanceof multer_1.default.MulterError) {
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
