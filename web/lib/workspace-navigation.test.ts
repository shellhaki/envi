import { expect, test } from "bun:test";
import { navigateWorkspace } from "./workspace-navigation";

test("project navigation keeps query parameters and leaves full routes to Next", () => {
  const calls: string[] = [];
  const mock = {
    history: { pushState: (_state: unknown, _title: string, href: string) => calls.push(href) },
    scrollTo() {},
  };
  const old = ["window", "location"].map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: mock });
    Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://example.org/dashboard/secrets?project=a") });
    const event = { preventDefault: () => calls.push("handled") };
    navigateWorkspace("/dashboard/sharing?project=b", event);
    navigateWorkspace("/dashboard/agents?scope=project&project=b", event);
    expect(calls).toEqual(["handled", "/dashboard/sharing?project=b"]);
  } finally {
    ["window", "location"].forEach((key, i) => {
      const descriptor = old[i];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
