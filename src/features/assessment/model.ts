export type QuestionKind = "mcq" | "code" | "practical";

export type QuestionField =
  | {
      id: string;
      label: string;
      type: "choice";
      options: readonly { id: string; label: string }[];
    }
  | { id: string; label: string; type: "text" };

export type QuestionPrompt = {
  id: string;
  kind: QuestionKind;
  title: string;
  prompt: string;
  code?: string;
  fields: QuestionField[];
};

export type AnswerSet = Record<string, Record<string, string>>;

export type FieldFeedback = {
  label: string;
  answer: string;
  awarded: number;
  maximum: number;
  explanation: string;
};

export const questionKinds: Record<QuestionKind, string> = {
  mcq: "Multiple choice",
  code: "Code reading and debugging",
  practical: "Practical response",
};
