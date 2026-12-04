import type { Participant, Poll, Vote } from "./types";

export const ROOMS = ["Salle A", "Salle B", "Salle C"] as const;

export const participants = new Map<string, Participant>();
export const polls: Poll[] = [];
export let nextPollId = 1;
export const votes = new Map<number, Map<string, Vote>>();
export const pollEndsAt = new Map<number, number>();
export const pollTimers = new Map<number, NodeJS.Timeout>();

export function takeNextPollId(): number {
  const id = nextPollId;
  nextPollId += 1;
  return id;
}
