import { participants, polls, votes } from "./state";
import type { Poll, Results } from "./types";

export function getMembers(room: string): string[] {
  return Array.from(participants.values())
    .filter((participant) => participant.room === room)
    .map((participant) => participant.pseudo)
    .sort();
}

export function getOpenPoll(room: string): Poll | null {
  return polls.find((poll) => poll.room === room && poll.open) ?? null;
}

export function getCurrentPoll(room: string): Poll | null {
  const openPoll = getOpenPoll(room);
  if (openPoll !== null) return openPoll;

  for (let index = polls.length - 1; index >= 0; index -= 1) {
    if (polls[index].room === room) return polls[index];
  }

  return null;
}

export function computeResults(poll: Poll): Results {
  const results: Results = {};

  for (const choice of poll.choices) {
    results[choice] = 0;
  }

  const pollVotes = votes.get(poll.id);
  if (pollVotes !== undefined) {
    for (const vote of pollVotes.values()) {
      if (Object.prototype.hasOwnProperty.call(results, vote.choice)) {
        results[vote.choice] += 1;
      }
    }
  }

  return results;
}

export function countVoted(poll: Poll, room: string): number {
  const members = getMembers(room);
  const pollVotes = votes.get(poll.id);
  if (pollVotes === undefined) return 0;

  return members.filter((pseudo) => pollVotes.has(pseudo)).length;
}

export function roomKey(room: string): string {
  return `room:${room}`;
}
