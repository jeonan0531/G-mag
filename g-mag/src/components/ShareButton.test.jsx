import { fireEvent, render, screen } from "@testing-library/react";
import ShareButton from "./ShareButton";
import { trackEvent } from "../analytics";

jest.mock("../analytics", () => ({ trackEvent: jest.fn() }));

const originalClipboard = navigator.clipboard;

afterEach(() => {
  navigator.clipboard = originalClipboard;
  window.history.replaceState(null, "", "/");
  jest.clearAllMocks();
});

test("copies only the origin and path without analytics settings, campaign parameters or fragments", async () => {
  window.history.replaceState(null, "", "/post/42?ga=off&utm_source=instagram#part");
  navigator.clipboard = { writeText: jest.fn().mockResolvedValue() };
  render(<ShareButton />);
  fireEvent.click(screen.getByRole("button", { name: "기사 링크 복사" }));
  expect((await screen.findByRole("status")).textContent).toBe("기사 주소를 복사했습니다.");
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(window.location.origin + "/post/42");
  expect(trackEvent).toHaveBeenCalledWith("article_share", { method: "copy_link", article_path: "/post/42" });
});

test.each(["missing", "denied"])("manual copy guidance when clipboard access is %s", async mode => {
  navigator.clipboard = mode === "missing" ? undefined : { writeText: jest.fn().mockRejectedValue(new Error()) };
  render(<ShareButton />);
  fireEvent.click(screen.getByRole("button"));
  expect((await screen.findByRole("status")).textContent).toBe("주소를 복사하지 못했습니다. 주소창에서 직접 복사해 주세요.");
  expect(trackEvent).not.toHaveBeenCalled();
});
