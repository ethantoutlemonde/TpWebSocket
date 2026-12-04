import express from "express";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import { computeResults, getCurrentPoll, getMembers, getOpenPoll, roomKey, countVoted } from "./helpers";
import { participants, polls, pollEndsAt, pollTimers, ROOMS, takeNextPollId, votes } from "./state";
import type { ClientToServerEvents, Poll, PollCloseAck, PollOpenAck, RoomJoinAck, RoomStats, ServerToClientEvents, SocketData, VoteCastAck } from "./types";
import { isJoinRoomPayload, isPollClosePayload, isPollOpenPayload, isVotePayload } from "./types";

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

function getRemainingMs(poll: Poll): number | null {
  const endsAt = pollEndsAt.get(poll.id);
  if (endsAt === undefined) return null;
  return Math.max(0, endsAt - Date.now());
}

function buildRoomStats(room: string): RoomStats {
  const poll = getCurrentPoll(room);
  return {
    room,
    presents: getMembers(room).length,
    voted: poll ? countVoted(poll, room) : null,
    poll,
    results: poll ? computeResults(poll) : null,
    remainingMs: poll?.open ? getRemainingMs(poll) : null
  };
}

function emitRoomStats(room: string): void {
  hostNamespace.to("hosts").emit("host:room-stats", buildRoomStats(room));
}

function closePoll(poll: Poll): boolean {
  if (!poll.open) return false;

  const timer = pollTimers.get(poll.id);
  if (timer !== undefined) clearTimeout(timer);
  pollTimers.delete(poll.id);
  pollEndsAt.delete(poll.id);

  poll.open = false;
  io.to(roomKey(poll.room)).emit("poll:closed", {
    poll,
    results: computeResults(poll)
  });

  emitRoomStats(poll.room);
  return true;
}

hostNamespace.use((socket, next) => {
  if (socket.handshake.auth.token !== hostToken) {
    next(new Error("Token invalide"));
    return;
  }

  next();
});

hostNamespace.on("connection", (socket) => {
  void socket.join("hosts");
  socket.emit("host:snapshot", ROOMS.map(buildRoomStats));

  socket.on("poll:open", (payload: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;

    const respond = ack as (response: PollOpenAck) => void;

    if (!isPollOpenPayload(payload)) {
      respond({ ok: false, reason: "Payload invalide" });
      return;
    }

    if (!ROOMS.some((room) => room === payload.room)) {
      respond({ ok: false, reason: "Salle inconnue" });
      return;
    }

    const question = payload.question.trim();
    if (question === "") {
      respond({ ok: false, reason: "Question vide" });
      return;
    }

    const choices = payload.choices.map((choice) => choice.trim());
    if (choices.length < 2 || choices.length > 4) {
      respond({ ok: false, reason: "Choix: entre 2 et 4 éléments requis" });
      return;
    }

    if (choices.some((choice) => choice === "")) {
      respond({ ok: false, reason: "Choix invalide" });
      return;
    }

    if (new Set(choices).size !== choices.length) {
      respond({ ok: false, reason: "Choix dupliqués" });
      return;
    }

    if (getOpenPoll(payload.room) !== null) {
      respond({ ok: false, reason: "Sondage déjà ouvert" });
      return;
    }

    let durationSec: number | null = null;
    if (payload.durationSec !== undefined && payload.durationSec !== null) {
      if (typeof payload.durationSec !== "number"
        || !Number.isInteger(payload.durationSec)
        || payload.durationSec < 1
        || payload.durationSec > 3600) {
        respond({ ok: false, reason: "Durée invalide: entier entre 1 et 3600 requis" });
        return;
      }
      durationSec = payload.durationSec;
    }

    const poll = {
      id: takeNextPollId(),
      room: payload.room,
      question,
      choices,
      open: true
    };

    polls.push(poll);

    if (durationSec !== null) {
      pollEndsAt.set(poll.id, Date.now() + durationSec * 1000);
      const timer = setTimeout(() => {
        closePoll(poll);
      }, durationSec * 1000);
      pollTimers.set(poll.id, timer);
    }

    respond({ ok: true, poll });

    io.to(roomKey(payload.room)).emit("poll:opened", {
      poll,
      results: computeResults(poll),
      remainingMs: getRemainingMs(poll)
    });

    emitRoomStats(payload.room);
  });

  socket.on("poll:close", (payload: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;

    const respond = ack as (response: PollCloseAck) => void;

    if (!isPollClosePayload(payload)) {
      respond({ ok: false, reason: "Payload invalide" });
      return;
    }

    if (!ROOMS.some((room) => room === payload.room)) {
      respond({ ok: false, reason: "Salle inconnue" });
      return;
    }

    const poll = getOpenPoll(payload.room);
    if (poll === null) {
      respond({ ok: false, reason: "Aucun sondage ouvert" });
      return;
    }

    closePoll(poll);
    respond({ ok: true });
  });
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
      respond({ ok: true, room: payload.room });
      socket.emit("room:members", { room: payload.room, members: getMembers(payload.room) });

      const currentPoll = getCurrentPoll(payload.room);
      if (currentPoll !== null) {
        if (currentPoll.open) {
          socket.emit("poll:opened", {
            poll: currentPoll,
            results: computeResults(currentPoll),
            remainingMs: getRemainingMs(currentPoll)
          });
        } else {
          socket.emit("poll:closed", {
            poll: currentPoll,
            results: computeResults(currentPoll)
          });
        }
      }
      emitRoomStats(payload.room);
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

    // Send current open or closed poll to the socket
    const currentPoll = getCurrentPoll(payload.room);
    if (currentPoll !== null) {
      if (currentPoll.open) {
        socket.emit("poll:opened", {
          poll: currentPoll,
          results: computeResults(currentPoll),
          remainingMs: getRemainingMs(currentPoll)
        });
      } else {
        socket.emit("poll:closed", {
          poll: currentPoll,
          results: computeResults(currentPoll)
        });
      }
    }

    emitRoomStats(payload.room);
    if (oldRoom !== null) {
      emitRoomStats(oldRoom);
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
      emitRoomStats(room);
    }
  });

  socket.on("vote:cast", (payload: unknown, ack: unknown) => {
    if (typeof ack !== "function") return;

    const respond = ack as (response: VoteCastAck) => void;

    if (!isVotePayload(payload) || !Number.isFinite(payload.pollId)) {
      respond({ ok: false, reason: "Requête invalide" });
      return;
    }

    const poll = polls.find((item) => item.id === payload.pollId);
    if (poll === undefined) {
      respond({ ok: false, reason: "Sondage introuvable" });
      return;
    }

    const participant = participants.get(socket.data.pseudo);
    if (participant === undefined || participant.room !== poll.room) {
      respond({ ok: false, reason: "Participant hors de la salle" });
      return;
    }

    if (!poll.open) {
      respond({ ok: false, reason: "Sondage clos" });
      return;
    }

    if (poll.choices.includes(payload.choice) === false) {
      respond({ ok: false, reason: "Choix inconnu" });
      return;
    }

    let pollVotes = votes.get(poll.id);
    if (pollVotes?.has(participant.pseudo)) {
      respond({ ok: false, reason: "Vote déjà fait" });
      return;
    }

    if (pollVotes === undefined) {
      pollVotes = new Map();
      votes.set(poll.id, pollVotes);
    }

    pollVotes.set(participant.pseudo, {
      pollId: poll.id,
      pseudo: participant.pseudo,
      choice: payload.choice
    });

    respond({ ok: true });

    io.to(roomKey(poll.room)).emit("poll:results", {
      pollId: poll.id,
      results: computeResults(poll)
    });

    emitRoomStats(poll.room);
  });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const port = Number(process.env.PORT) || 3001;
httpServer.listen(port);
