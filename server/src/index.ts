import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  transports: ["websocket"],
  cors: {
    origin: process.env.CORS_ORIGIN || "http://localhost:3000"
  }
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const port = Number(process.env.PORT) || 3001;
httpServer.listen(port);
