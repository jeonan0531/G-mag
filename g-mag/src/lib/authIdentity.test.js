import { normalizeUsername, validateUsername, usernameToEmail, isGmagEmail } from "./authIdentity";

test("normalizes issued usernames before mapping them to the internal domain", () => {
  expect(normalizeUsername("  WooBin_4-A ")).toBe("woobin_4-a");
  expect(usernameToEmail("  WooBin_4-A ")).toBe("woobin_4-a@gmag.local");
  expect(isGmagEmail("WooBin_4-A@GMAG.LOCAL")).toBe(true);
  expect(validateUsername("abc")).toBe(true);
  expect(validateUsername("a".repeat(32))).toBe(true);
});

test.each([undefined, null, 123, "", "  ", "ab", "a".repeat(33), "-abc", "홍길동", "a b", "abc@other.test", "../abc"])(
  "rejects invalid username %p before constructing an email",
  (input) => {
    expect(validateUsername(input)).toBe(false);
    expect(() => usernameToEmail(input)).toThrow();
  }
);

test.each([null, "abc", "abc@other.test", "abc@gmag.local.test", "a@b@gmag.local", "abc @gmag.local", "@gmag.local"])(
  "rejects malformed or external email %p",
  (input) => expect(isGmagEmail(input)).toBe(false)
);
