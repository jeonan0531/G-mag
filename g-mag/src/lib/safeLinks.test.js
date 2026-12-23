import { safeLink, validateLinks, avatarSource, articleLink } from "./safeLinks";

const scriptUrls = ["javascript", "vbscript"].map(scheme => `${scheme}:alert(1)`);
test("only article citations may use HTTP", () => {
  expect(articleLink("http://spaceipsum.com/")).toBe("http://spaceipsum.com/");
  expect(safeLink("http://spaceipsum.com/")).toBeNull();
  for (const value of [...scriptUrls, "//bad.test", "data:text/html,hi"]) expect(articleLink(value)).toBeNull();
});
test.each(["http://bad.test", "//bad.test", ...scriptUrls, "data:text/html,hi", "https:/bad",
  "https://", "https://user@bad.test", "mail\nto:x@y", "mailto:", "mailto:a@b%0Abcc:x@y", null, {}, 34
])("rejects %p on display and save", value => {
  expect(safeLink(value)).toBeNull();
  expect(() => validateLinks({ website: value })).toThrow();
});

test("normalizes bare email only when saving the email field", () => {
  const email = "writer+mag@example.com";
  expect(validateLinks({ email })).toEqual({ email: "mailto:" + email });
  expect(validateLinks({ email: "mailto:" + email })).toEqual({ email: "mailto:" + email });
  expect(safeLink(email)).toBeNull();
  expect(() => validateLinks({ website: email })).toThrow();
  for (const invalid of ["//user@example.com", "data:x@y", "http://a@b", "a\nb@c", "a@@b", "a@b%0dBcc:x@y"]) {
    expect(() => validateLinks({ email: invalid })).toThrow();
  }
});

test("keeps HTTPS and mailto links and removes empty fields", () => {
  expect(validateLinks({ website: "HTTPS://example.org", email: "mailto:a@b.de", instagram: "" }))
    .toEqual({ website: "https://example.org/", email: "mailto:a@b.de" });
  expect(avatarSource("mailto:a@b.de")).toBeNull();
  expect(avatarSource("http://127.0.0.1:54321/avatar.png")).toBeTruthy();
  expect(avatarSource("http://localhost.bad.test/a")).toBeNull();
});
