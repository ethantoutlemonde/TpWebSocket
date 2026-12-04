import express from "express";
import { createServer } from "http";
import { Server, Socket } from "socket.io";
import { computeResults, getCurrentPoll, getMembers, getOpenPoll, roomKey } from "./helpers";
import { participants, polls, ROOMS, takeNextPollId, votes } from "./state";
import type { ClientToServerEvents, Poll, PollCloseAck, PollOpenAck, RoomJoinAck, ServerToClientEvents, SocketData, VoteCastAck } from "./types";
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

function closePoll(poll: Poll): boolean {
  if (!poll.open) return false;

  poll.open = false;
  io.to(roomKey(poll.room)).emit("poll:closed", {
    poll,
    results: computeResults(poll)
  });

  // TODO étape 11: emitRoomStats(poll.room)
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

    const poll = {
      id: takeNextPollId(),
      room: payload.room,
      question,
      choices,
      open: true
    };

    polls.push(poll);
    respond({ ok: true, poll });

    io.to(roomKey(payload.room)).emit("poll:opened", {
      poll,
      results: computeResults(poll),
      remainingMs: null
    });

    // TODO étape 11: emitRoomStats(room)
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
            remainingMs: null
          });
        } else {
          socket.emit("poll:closed", {
            poll: currentPoll,
            results: computeResults(currentPoll)
          });
        }
      }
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
          remainingMs: null
        });
      } else {
        socket.emit("poll:closed", {
          poll: currentPoll,
          results: computeResults(currentPoll)
        });
      }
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

    if (!poll.choices.includes(payload.choice)) {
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
  });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const port = Number(process.env.PORT) || 3001;
httpServer.listen(port);
