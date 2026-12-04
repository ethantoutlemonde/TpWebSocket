import express from "express";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import { getMembers, roomKey } from "./helpers";
import { participants, ROOMS } from "./state";
import type { ClientToServerEvents, RoomJoinAck, ServerToClientEvents, SocketData } from "./types";
import { isJoinRoomPayload } from "./types";

const hostToken = process.env.HOST_TOKEN?.trim();
if (!hostToken) {
  throw new Error("HOST_TOKEN est requis");
}

const app = express();
const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(httpServer, {
  transports: ["websocket"],
  cors: {
    origin: process.env.CORS_ORIGIN || "http://localhost:3000"
  }
});

const hostNamespace = io.of("/host");

hostNamespace.use((socket, next) => {
  if (socket.handshake.auth.token !== hostToken) {
    next(new Error("Token invalide"));
    return;
  }

  next();
});

hostNamespace.on("connection", (socket) => {
  void socket.join("hosts");
});

io.on("connection", (socket: Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>) => {
  socket.data.pseudo = "";
  socket.emit("rooms:list", ROOMS);

  socket.on("room:join", (payload: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;

    const respond = ack as (response: RoomJoinAck) => void;
    if (!isJoinRoomPayload(payload) || !ROOMS.some((room) => room === payload.room)) {
      respond({ ok: false, reason: "Salle inconnue" });
      return;
    }

    const pseudo = payload.pseudo;
    socket.data.pseudo = pseudo;

    const existing = participants.get(pseudo);
    if (existing?.room === payload.room) {
      socket.emit("room:members", { room: payload.room, members: getMembers(payload.room) });
      respond({ ok: true, room: payload.room });
      return;
    }

    const oldRoom = existing?.room ?? null;
    if (oldRoom !== null) {
      void socket.leave(roomKey(oldRoom));
    }

    participants.set(pseudo, { pseudo, room: payload.room });
    void socket.join(roomKey(payload.room));

    respond({ ok: true, room: payload.room });

    io.to(roomKey(payload.room)).emit("room:members", {
      room: payload.room,
      members: getMembers(payload.room)
    });

    if (oldRoom !== null) {
      io.to(roomKey(oldRoom)).emit("room:members", {
        room: oldRoom,
        members: getMembers(oldRoom)
      });
    }
  });

  socket.on("disconnect", () => {
    const pseudo = socket.data.pseudo;
    if (pseudo === "") return;

    const participant = participants.get(pseudo);
    if (participant === undefined) return;

    const room = participant.room;
    participants.delete(pseudo);

    if (room !== null) {
      io.to(roomKey(room)).emit("room:members", {
        room,
        members: getMembers(room)
      });
    }
  });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const port = Number(process.env.PORT) || 3001;
httpServer.listen(port);
