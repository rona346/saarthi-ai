export default function Home() {
  return (
    <main className="bg-background grid min-h-dvh place-items-center px-6">
      <section className="bg-card w-full max-w-lg rounded-xl border p-8 shadow-sm sm:p-10">
        <p className="text-primary text-sm font-semibold tracking-[0.18em] uppercase">
          Saarthi AI 2.0
        </p>
        <h1 className="text-foreground mt-4 text-3xl font-semibold tracking-tight">
          Foundation initialized.
        </h1>
        <p className="text-muted-foreground mt-3 leading-7">
          The product experience will be built incrementally, beginning with the
          approved Career Sprint workflow.
        </p>
      </section>
    </main>
  );
}
