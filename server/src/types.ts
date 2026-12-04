type Participant = {
  pseudo: string;
  room: string | null;
};
type Poll = {
  id: number;
  room: string;
  question: string;
  choices: string[];
  open: boolean;
};
type Vote = {
  pollId: Poll["id"];
  pseudo: Participant["pseudo"];
  choice: string;
};
