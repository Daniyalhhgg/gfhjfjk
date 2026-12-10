const { isAllowedOrigin, describeOriginConfig } = require("../config/allowedOrigins");
const logger = require("../utils/logger");
// realtime/socket.js
const { Server } = require("socket.io");

let io;

/**
 * Initialize Socket.IO. Origins are checked with config/allowedOrigins.js (the single source of truth).
 */
const initSocket = (server) => {
  logger.debug(`🔌 Socket.IO initialisation. ${describeOriginConfig()}`);

  io = new Server(server, {
    cors: {
      origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps, Postman, etc.)
        if (!origin) return callback(null, true);
        
        if (isAllowedOrigin(origin)) {
          callback(null, true);
        } else {
          logger.warn(`🚫 CORS Blocked Origin: ${origin}`);
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"]
    },
    path: "/socket.io/",
    pingTimeout: 60000,
    pingInterval: 25000,
    transports: ["polling", "websocket"],
    maxHttpBufferSize: 1e6,
  });

  // ==================== CONNECTION HANDLERS ====================
  io.on("connection", (socket) => {
    logger.debug(`✅ NEW SOCKET CONNECTION | ID: ${socket.id}`);

    socket.on("join-chat-admins", () => {
      socket.join("chat-admins");
      const roomSize = io.sockets.adapter.rooms.get("chat-admins")?.size || 0;
      logger.debug(`👥 Admin joined chat-admins room. Total: ${roomSize}`);
    });

    socket.on("join-customer-room", (phone) => {
      if (phone) {
        socket.join(`customer-${phone}`);
        logger.debug(`📱 Customer room joined: customer-${phone}`);
      }
    });

    socket.on("disconnect", () => {
      logger.debug(`❌ Socket disconnected: ${socket.id}`);
    });

    socket.on("error", (error) => {
      logger.error(`🔴 Socket Error [${socket.id}]:`, error);
    });
  });

  logger.debug("✅ Socket.IO initialized successfully with strict CORS");
  return io;
};

/**
 * Get Socket.IO instance
 */
const getIO = () => {
  if (!io) {
    logger.error("❌ Socket.IO not initialized yet!");
    return null;
  }
  return io;
};

module.exports = { initSocket, getIO };