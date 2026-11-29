type SprintTask = {
  title: string;
  description: string;
  minutes: number;
  completed: boolean;
};

export const demoSprint = {
  targetRole: "Frontend Developer",
  dailyMinutes: 30,
  tasks: [
    {
      title: "Structure a page with HTML",
      description: "Use headings and semantic elements to organize a profile page.",
      minutes: 25,
      completed: true,
    },
    {
      title: "Style the page with CSS",
      description: "Apply spacing, typography, and colors to create a clear hierarchy.",
      minutes: 30,
      completed: true,
    },
    {
      title: "Practice Flexbox layouts",
      description: "Align and wrap a row of items on a narrow screen.",
      minutes: 30,
      completed: true,
    },
    {
      title: "Build a responsive card",
      description:
        "Create a project card that works on phones and laptops. Check the layout at two widths.",
      minutes: 30,
      completed: false,
    },
    {
      title: "Add a JavaScript interaction",
      description: "Wire a button to show and hide details about your project.",
      minutes: 30,
      completed: false,
    },
    {
      title: "Check keyboard accessibility",
      description:
        "Tab through the page and check that focus is visible on every control.",
      minutes: 25,
      completed: false,
    },
    {
      title: "Review your portfolio card",
      description:
        "Write a short summary of what you built and one improvement you would make.",
      minutes: 30,
      completed: false,
    },
  ] satisfies SprintTask[],
};

export function summarizeSprint(tasks: readonly SprintTask[]) {
  const total = tasks.length;
  const completed = tasks.filter((task) => task.completed).length;
  const nextIndex = tasks.findIndex((task) => !task.completed);

  return {
    total,
    completed,
    percent: total === 0 ? 0 : Math.round((completed / total) * 100),
    next: nextIndex < 0 ? null : { day: nextIndex + 1, ...tasks[nextIndex] },
  };
}
