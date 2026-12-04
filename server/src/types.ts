export type Participant = {
  pseudo: string;
  room: string | null;
};

export type Poll = {
  id: number;
  room: string;
  question: string;
  choices: string[];
  open: boolean;
};

export type Vote = {
  pollId: Poll["id"];
  pseudo: Participant["pseudo"];
  choice: string;
};

export type Results = Record<string, number>;

export type RoomStats = {
  room: string;
  presents: number;
  voted: number | null;
  poll: Poll | null;
  results: Record<string, number> | null;
  remainingMs: number | null;
};

export type SocketData = {
  pseudo: string;
};

export type JoinRoomPayload = {
  room: string;
  pseudo: string;
};

export type CreatePollPayload = {
  room: string;
  question: string;
  choices: string[];
};

export type VotePayload = {
  pollId: number;
  choice: string;
};

export type ClosePollPayload = {
  room: string;
  pollId: number;
};

export type PollOpenPayload = {
  room: string;
  question: string;
  choices: string[];
  durationSec?: unknown;
};

export type PollOpenAck =
  | { ok: true; poll: Poll }
  | { ok: false, reason: string };

export type PollOpenedData = {
  poll: Poll;
  results: Results;
  remainingMs: number | null;
};

export type PollClosePayload = {
  room: string;
};

export type PollCloseAck =
  | { ok: true }
  | { ok: false, reason: string };

export type PollClosedData = {
  poll: Poll;
  results: Results;
};

export type RoomJoinAck =
  | { ok: true; room: string }
  | { ok: false, reason: "Salle inconnue" };

export type RoomMembersData = {
  room: string;
  members: string[];
};

export type VoteCastAck =
  | { ok: true }
  | { ok: false, reason: string };

export type PollResultsData = {
  pollId: number;
  results: Results;
};

export interface ClientToServerEvents {
  "room:join"(payload: unknown, ack: (response: RoomJoinAck) => void): void;
  "poll:open"(payload: unknown, ack: (response: PollOpenAck) => void): void;
  "poll:close"(payload: unknown, ack: (response: PollCloseAck) => void): void;
  "vote:cast"(payload: unknown, ack: (response: VoteCastAck) => void): void;
  joinRoom(payload: unknown): void;
  leaveRoom(payload: unknown): void;
  createPoll(payload: unknown): void;
  vote(payload: unknown): void;
  closePoll(payload: unknown): void;
}

export interface ServerToClientEvents {
  "rooms:list"(rooms: readonly string[]): void;
  "room:members"(data: RoomMembersData): void;
  "poll:opened"(data: PollOpenedData): void;
  "poll:closed"(data: PollClosedData): void;
  "poll:results"(data: PollResultsData): void;
  roomStats(stats: RoomStats): void;
  pollCreated(poll: Poll): void;
  pollClosed(results: Results): void;
  error(message: string): void;
  "host:snapshot"(stats: RoomStats[]): void;
  "host:room-stats"(stats: RoomStats): void;
}

export function isPollClosePayload(payload: unknown): payload is PollClosePayload {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.room === "string";
}

export function isJoinRoomPayload(payload: unknown): payload is JoinRoomPayload {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.room === "string" && typeof value.pseudo === "string";
}

export function isPollOpenPayload(payload: unknown): payload is PollOpenPayload {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.room === "string"
    && typeof value.question === "string"
    && Array.isArray(value.choices)
    && value.choices.every((choice) => typeof choice === "string");
}

export function isCreatePollPayload(payload: unknown): payload is CreatePollPayload {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.room === "string"
    && typeof value.question === "string"
    && Array.isArray(value.choices)
    && value.choices.every((choice) => typeof choice === "string");
}

export function isVotePayload(payload: unknown): payload is VotePayload {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.pollId === "number"
    && typeof value.choice === "string";
}

export function isClosePollPayload(payload: unknown): payload is ClosePollPayload {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.room === "string" && typeof value.pollId === "number";
}

export function isPollOpenAck(payload: unknown): payload is PollOpenAck {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return (value.ok === true && typeof value.poll === "object")
    || (value.ok === false && typeof value.reason === "string");
}

export function isPollOpenedData(payload: unknown): payload is PollOpenedData {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.poll === "object"
    && typeof value.results === "object"
    && (typeof value.remainingMs === "number" || value.remainingMs === null);
}

export function isPollCloseAck(payload: unknown): payload is PollCloseAck {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return (value.ok === true)
    || (value.ok === false && typeof value.reason === "string");
}

export function isPollClosedData(payload: unknown): payload is PollClosedData {
  if (typeof payload !== "object" || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return typeof value.poll === "object"
    && typeof value.results === "object";
}
