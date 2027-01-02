import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isWeakSixDigitPin, validateStrictSixDigitPin } from "./pinPolicy.ts";

describe("pinPolicy", () => {
  it("rejects non-6-digit values", () => {
    assert.equal(validateStrictSixDigitPin("1234").ok, false);
    assert.equal(validateStrictSixDigitPin("12345").ok, false);
    assert.equal(validateStrictSixDigitPin("1234567").ok, false);
    assert.equal(validateStrictSixDigitPin("abcdef").ok, false);
  });

  it("rejects trivial and repeated weak PINs", () => {
    for (const weak of [
      "000000",
      "111111",
      "999999",
      "123456",
      "654321",
      "012345",
      "121212",
      "123123",
      "112233",
      "456456",
    ]) {
      assert.equal(isWeakSixDigitPin(weak), true, `${weak} should be weak`);
      assert.equal(validateStrictSixDigitPin(weak).ok, false);
    }
  });

  it("accepts non-trivial 6-digit PINs", () => {
    for (const valid of ["482913", "908070", "592847", "246810", "738294"]) {
      assert.equal(isWeakSixDigitPin(valid), false, `${valid} should be valid`);
      assert.equal(validateStrictSixDigitPin(valid).ok, true);
    }
  });
});
