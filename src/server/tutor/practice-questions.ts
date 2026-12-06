import "server-only";

import { z } from "zod";
import { careerRoleCatalogV1 } from "@/server/career-intelligence/role-catalog";

export const practiceRegistryVersion = 1;
const text = (max: number) => z.string().trim().min(1).max(max);
const copy = z.strictObject({
  prompt: text(1200),
  options: z
    .array(text(240))
    .length(4)
    .refine(
      (options) => new Set(options.map((label) => label.toLowerCase())).size === 4,
      "Practice labels must be distinct.",
    ),
  hint: text(480),
  correct: text(1200),
  incorrect: text(1200),
  nextStep: text(480),
});
const question = z.strictObject({
  id: z
    .string()
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  version: z.int().positive(),
  skillSlug: z.string().max(80),
  correctIndex: z.int().min(0).max(3),
  en: copy,
  hinglish: copy,
});
const catalogSkills = new Set<string>(
  careerRoleCatalogV1.roles.flatMap(({ skills }) =>
    skills.map(({ skillSlug }) => skillSlug),
  ),
);
const registry = z
  .array(question)
  .min(1)
  .refine(
    (questions) =>
      new Set(questions.map(({ id, version }) => `${id}:${version}`)).size ===
        questions.length &&
      questions.every(({ skillSlug }) => catalogSkills.has(skillSlug)),
    "Practice questions need unique versioned IDs and catalog skills.",
  )
  .parse([
    {
      id: "html-label-association",
      version: 1,
      skillSlug: "html",
      correctIndex: 1,
      en: {
        prompt:
          'An input has id="email". Which markup explicitly connects its visible label to it?',
        options: [
          '<label id="email">Email</label>',
          '<label for="email">Email</label>',
          '<span for="email">Email</span>',
          '<label name="email">Email</label>',
        ],
        hint: "Look for the label attribute that points to the control’s ID.",
        correct: "A label’s for attribute targets the unique ID of its form control.",
        incorrect:
          "Match the label’s for value to the input’s id. A name or an ID on the label does not make that connection.",
        nextStep: "Try labelling both an email field and a checkbox.",
      },
      hinglish: {
        prompt:
          'Input ka id="email" hai. Kaunsa markup visible label ko us input se explicitly jodta hai?',
        options: [
          '<label id="email">Email</label>',
          '<label for="email">Email</label>',
          '<span for="email">Email</span>',
          '<label name="email">Email</label>',
        ],
        hint: "Label ka woh attribute dekho jo input ki ID ko point karta hai.",
        correct:
          "Label ke for attribute ki value form control ki unique ID se match karti hai.",
        incorrect:
          "Label ke for ko input ke id se match karo. Sirf label par name ya id rakhne se connection nahi banta.",
        nextStep: "Ek email input aur ek checkbox ko label karke dekho.",
      },
    },
    {
      id: "html-button-type",
      version: 1,
      skillSlug: "html",
      correctIndex: 3,
      en: {
        prompt:
          "Inside a form, a button should open a help panel without submitting the form. Which explicit type should it have?",
        options: ['type="submit"', 'type="reset"', 'type="help"', 'type="button"'],
        hint: "Choose the standard button type with no default form action.",
        correct:
          'A button with type="button" has no default submission or reset action.',
        incorrect:
          'Use type="button" for actions handled by your own code. Submit sends the form and reset restores initial values.',
        nextStep: "Add separate help and submit buttons to a sample form.",
      },
      hinglish: {
        prompt:
          "Form ke andar ek button ko help panel kholna hai, form submit nahi karna. Kaunsa explicit type use karoge?",
        options: ['type="submit"', 'type="reset"', 'type="help"', 'type="button"'],
        hint: "Woh standard type chuno jiska koi default form action nahi hai.",
        correct: 'type="button" se button ka default submit ya reset action nahi hota.',
        incorrect:
          'Apne code se handle hone wale action ke liye type="button" use karo. Submit form bhejta hai aur reset shuru ki values wapas laata hai.',
        nextStep: "Ek sample form mein help aur submit ke alag buttons banao.",
      },
    },
    {
      id: "css-padding",
      version: 1,
      skillSlug: "css",
      correctIndex: 0,
      en: {
        prompt:
          "Which CSS property adds space between a card’s content and its border?",
        options: ["padding", "margin", "border-width", "font-size"],
        hint: "The space belongs inside the border.",
        correct: "Padding is inside the border and surrounds the content.",
        incorrect:
          "Use padding for space between content and its border. Margin sits outside the border.",
        nextStep:
          "Change padding and margin separately on a bordered card and compare them.",
      },
      hinglish: {
        prompt:
          "Card ke content aur border ke beech space badhane ke liye kaunsi CSS property use hoti hai?",
        options: ["padding", "margin", "border-width", "font-size"],
        hint: "Space border ke andar chahiye.",
        correct:
          "Padding border ke andar hoti hai aur content ke aas-paas space deti hai.",
        incorrect:
          "Content aur border ke beech padding use karo. Margin border ke bahar hoti hai.",
        nextStep:
          "Border wale card par padding aur margin alag-alag badal kar farq dekho.",
      },
    },
    {
      id: "css-class-selector",
      version: 1,
      skillSlug: "css",
      correctIndex: 2,
      en: {
        prompt: 'Which selector matches every element that has the class "card"?',
        options: ["#card", "card", ".card", "*"],
        hint: "An ID and a class use different prefixes in CSS.",
        correct: ".card matches elements whose class list contains card.",
        incorrect:
          "Use .card for a class. A hash targets an ID and a bare name targets an element type.",
        nextStep:
          "Give two different elements the card class and style both with one rule.",
      },
      hinglish: {
        prompt: 'Kaunsa selector har element ko match karega jiski class "card" hai?',
        options: ["#card", "card", ".card", "*"],
        hint: "CSS mein ID aur class ke prefixes alag hote hain.",
        correct: ".card un elements ko match karta hai jinki class list mein card hai.",
        incorrect:
          "Class ke liye .card use karo. Hash ID ko target karta hai aur bina prefix ka naam element type ko.",
        nextStep:
          "Do alag elements ko card class do aur ek hi rule se dono ko style karo.",
      },
    },
  ]);

export function practiceQuestionsFor(skillSlug: string) {
  return registry.filter((entry) => entry.skillSlug === skillSlug);
}
