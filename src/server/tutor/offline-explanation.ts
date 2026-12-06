import "server-only";

import { resolveBoundTutorContext } from "./context";
import {
  tutorContractVersion,
  tutorError,
  type TutorRequest,
  type TutorResponse,
} from "./contract";

type Language = Extract<TutorRequest, { operation: "explain" }>["language"];
type LessonCopy = {
  questions: readonly [string, ...string[]];
  explanation: string;
  example: string;
  takeaway: string;
};

const lessons: readonly ({ skill: "html" | "css" } & Record<Language, LessonCopy>)[] = [
  {
    skill: "html",
    en: {
      questions: [
        "How do I link a label to an input?",
        "What is an HTML label?",
        "Why use a label?",
      ],
      explanation:
        "An HTML label names a form control. To connect a separate label to an input, set the label's for attribute to the input's unique id. This gives assistive technology a name for the control and lets users click the label to focus the input.",
      example: '<label for="city">City</label>\n<input id="city" name="city">',
      takeaway: "Match the label's for value to the input's id, not its name.",
    },
    hinglish: {
      questions: ["HTML label ko input se kaise jodein?", "HTML label kya hai?"],
      explanation:
        "HTML label form control ka naam batata hai. Alag label ko input se jodne ke liye label ka for input ki unique id se match karo. Isse screen reader ko control ka naam milta hai aur user label par click karke input focus kar sakta hai.",
      example: '<label for="city">Shehar</label>\n<input id="city" name="city">',
      takeaway:
        "Label ka for input ki id se match karo. Input ka name alag kaam karta hai.",
    },
  },
  {
    skill: "html",
    en: {
      questions: [
        'What does type="button" do?',
        "How do I stop a button from submitting a form?",
      ],
      explanation:
        'A button inside a form normally submits it when its type is omitted. Use type="button" for a control that performs a separate action, such as opening help. The button does not open help on its own. Your code must handle that action.',
      example:
        '<button type="button">Show help</button>\n<button type="submit">Save</button>',
      takeaway:
        'Use type="button" for a non-submit action and type="submit" to submit the form.',
    },
    hinglish: {
      questions: [
        'type="button" kya karta hai?',
        "Button ko form submit karne se kaise rokein?",
      ],
      explanation:
        'Form ke andar button ka type na likho to woh aam taur par form submit karta hai. Help kholne jaise alag action ke liye type="button" likho. Help kholne ka kaam aapke code ko karna hoga.',
      example:
        '<button type="button">Help dekho</button>\n<button type="submit">Save</button>',
      takeaway:
        'Form submit karne ke liye type="submit" aur alag action ke liye type="button" use karo.',
    },
  },
  {
    skill: "css",
    en: {
      questions: [
        "What is the difference between padding and margin?",
        "What is CSS padding?",
      ],
      explanation:
        "Padding is the space between an element's content and its border. Margin is the space outside the border. On a card, padding moves text away from the edge, while margin separates the card from nearby elements.",
      example: ".notice {\n  border: 1px solid;\n  padding: 12px;\n  margin: 16px;\n}",
      takeaway:
        "Use padding for space inside the border and margin for space outside it.",
    },
    hinglish: {
      questions: ["Padding aur margin mein kya farq hai?", "CSS padding kya hai?"],
      explanation:
        "Padding content aur border ke beech ki jagah hai. Margin border ke bahar ki jagah hai. Card mein padding text ko kinare se door rakhti hai, aur margin card aur paas ke elements ke beech jagah deti hai.",
      example: ".notice {\n  border: 1px solid;\n  padding: 12px;\n  margin: 16px;\n}",
      takeaway:
        "Border ke andar space chahiye to padding, aur bahar space chahiye to margin use karo.",
    },
  },
  {
    skill: "css",
    en: {
      questions: [
        "What is a CSS class selector?",
        "How do I select elements by class in CSS?",
      ],
      explanation:
        "A class selector starts with a dot followed by the class name. It matches every element whose class list contains that name. You can put the class on more than one element.",
      example:
        '<p class="notice">Read this first.</p>\n\n.notice { font-weight: bold; }',
      takeaway:
        "Write the dot in the CSS selector. Leave it out of the HTML class attribute.",
    },
    hinglish: {
      questions: [
        "CSS class selector kya hai?",
        "CSS mein class se elements kaise select karein?",
      ],
      explanation:
        "Class selector mein pehle dot, phir class ka naam aata hai. Yeh har us element ko match karta hai jiski class list mein woh naam hai. Ek hi class kai elements par laga sakte ho.",
      example:
        '<p class="notice">Pehle yeh padho.</p>\n\n.notice { font-weight: bold; }',
      takeaway:
        "Dot sirf CSS selector mein lagao. HTML ke class attribute mein naam bina dot ke likho.",
    },
  },
];

export function offlineExampleQuestions(skillSlug: string): Record<Language, string[]> {
  const supported = lessons.filter(({ skill }) => skill === skillSlug);
  return {
    en: supported.map(({ en }) => en.questions[0]),
    hinglish: supported.map(({ hinglish }) => hinglish.questions[0]),
  };
}

const normalize = (question: string) =>
  question.trim().toLowerCase().replace(/\s+/g, " ").replace(/[?.]$/, "").trimEnd();

export async function explainTutorOffline(
  request: TutorRequest,
): Promise<TutorResponse> {
  const envelope = {
    version: tutorContractVersion,
    requestId: request.requestId,
  } as const;
  if (request.operation !== "explain") {
    return { ...envelope, ok: false, error: tutorError("invalid-input") };
  }

  const bound = await resolveBoundTutorContext(request.target);
  if (!bound.ok) {
    return { ...envelope, ok: false, error: bound.error, guidance: bound.guidance };
  }

  const question = normalize(request.question);
  const lesson = lessons.find(
    ({ skill, en, hinglish }) =>
      skill === bound.context.skillSlug &&
      [...en.questions, ...hinglish.questions].some(
        (alias) => normalize(alias) === question,
      ),
  );
  if (!lesson) {
    return { ...envelope, ok: false, error: tutorError("unsupported-question") };
  }

  const { explanation, example, takeaway } = lesson[request.language];
  return {
    ...envelope,
    ok: true,
    payload: {
      kind: "offline-explanation",
      source: "offline",
      contextBasis: bound.context.basis,
      explanation,
      example,
      takeaway,
    },
  };
}
