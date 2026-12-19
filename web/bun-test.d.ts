// Type declarations for the subset of "bun:test" this suite uses.
// `bun test` transpiles without typechecking and @types/bun/bun-types is not an
// installed dependency, so without this file `tsc --noEmit` cannot resolve
// "bun:test" (TS2307 in every test file). Delete this file in favour of
// @types/bun if that package is ever added. Extend the matchers below as
// tests adopt more of the Bun test API.
declare module "bun:test" {
  export type TestFunction = () => void | Promise<void>;

  export function describe(name: string, fn: () => void): void;
  export function test(name: string, fn: TestFunction, timeout?: number): void;
  export function it(name: string, fn: TestFunction, timeout?: number): void;
  export function beforeAll(fn: TestFunction): void;
  export function beforeEach(fn: TestFunction): void;
  export function afterAll(fn: TestFunction): void;
  export function afterEach(fn: TestFunction): void;

  export interface Matchers<T> {
    toBe(expected: T): void;
    toEqual(expected: T): void;
    toContain(
      expected: T extends readonly (infer E)[] ? E : T extends string ? string : unknown,
    ): void;
    toMatch(expected: string | RegExp): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toBeDefined(): void;
    toBeGreaterThan(expected: number | bigint | Date): void;
    toThrow(expected?: string | RegExp | Error | ErrorConstructor): void;
    readonly not: Matchers<T>;
    readonly rejects: PromiseMatchers;
    readonly resolves: PromiseMatchers;
  }

  export interface PromiseMatchers {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toContain(expected: unknown): void;
    toMatch(expected: string | RegExp): void;
    toBeNull(): void;
    toBeUndefined(): void;
    toBeDefined(): void;
    toBeGreaterThan(expected: number | bigint | Date): void;
    toThrow(expected?: string | RegExp | Error | ErrorConstructor): void;
    readonly not: PromiseMatchers;
  }

  export function expect<T>(actual: T): Matchers<T>;
}
