import { describe, expect, it } from "vitest";
import pkg from "@/package.json";

describe("sanity", () => {
  it('resolves the "@/" alias to the project root', () => {
    expect(pkg.name).toBe("factguard");
  });
});
