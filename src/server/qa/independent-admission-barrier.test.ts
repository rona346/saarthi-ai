import { beforeAll, describe, expect, it } from "vitest";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

type FakeChild = {
  sent: Array<Record<string, unknown>>;
  send(message: Record<string, unknown>): void;
  next(type: string): Promise<{ type: string; pid?: number }>;
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("independent admission release barrier", () => {
  let releaseAfterGo: typeof import("../../../scripts/ci/independent-admission-process-test").releaseAfterGo;

  beforeAll(async () => {
    process.env.CI_ADMISSION_DATABASE_URL =
      "postgresql://ci_runner:ci_runner@127.0.0.1:5432/saarthi_ci";
    ({ releaseAfterGo } =
      await import("../../../scripts/ci/independent-admission-process-test"));
  });

  it("does not send run after only the first go acknowledgement", async () => {
    const first = deferred<{ type: string; pid: number }>();
    const second = deferred<{ type: string; pid: number }>();
    const children: FakeChild[] = [
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: () => first.promise,
      },
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: () => second.promise,
      },
    ];

    const release = releaseAfterGo(children, "admit", {}, [11, 22]);
    expect(
      children.flatMap((child) => child.sent).map((message) => message.type),
    ).toEqual(["go", "go"]);
    first.resolve({ type: "go", pid: 11 });
    await flush();
    expect(
      children.flatMap((child) => child.sent).some((message) => message.type === "run"),
    ).toBe(false);

    second.resolve({ type: "go", pid: 22 });
    await release;
    expect(
      children
        .flatMap((child) => child.sent)
        .filter((message) => message.type === "run"),
    ).toHaveLength(2);
  });

  it("rejects duplicate or unexpected acknowledgements without releasing run", async () => {
    const children: FakeChild[] = [
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: async () => ({ type: "go", pid: 11 }),
      },
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: async () => ({ type: "go", pid: 11 }),
      },
    ];

    await expect(releaseAfterGo(children, "admit", {}, [11, 22])).rejects.toThrow(
      "duplicate or missing worker release acknowledgement",
    );
    expect(
      children.flatMap((child) => child.sent).some((message) => message.type === "run"),
    ).toBe(false);
  });

  it("rejects an acknowledgement from an unexpected worker", async () => {
    const children: FakeChild[] = [
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: async () => ({ type: "go", pid: 11 }),
      },
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: async () => ({ type: "go", pid: 99 }),
      },
    ];

    await expect(releaseAfterGo(children, "admit", {}, [11, 22])).rejects.toThrow(
      "worker release acknowledgement identity mismatch",
    );
    expect(
      children.flatMap((child) => child.sent).some((message) => message.type === "run"),
    ).toBe(false);
  });

  it("fails closed when a go acknowledgement rejects", async () => {
    const children: FakeChild[] = [
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: async () => ({ type: "go", pid: 11 }),
      },
      {
        sent: [],
        send(message: Record<string, unknown>) {
          this.sent.push(message);
        },
        next: async () => {
          throw new Error("worker exited");
        },
      },
    ];

    await expect(releaseAfterGo(children, "admit", {}, [11, 22])).rejects.toThrow(
      "worker exited",
    );
    expect(
      children.flatMap((child) => child.sent).some((message) => message.type === "run"),
    ).toBe(false);
  });
});
