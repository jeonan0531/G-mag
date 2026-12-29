import { render, screen } from "@testing-library/react";
import Footer from "./Footer";

test("the footer links only to the magazine's Instagram in a safe new tab", () => {
  render(<Footer />);
  const instagram = screen.getByRole("link", { name: "젊은 매거진 인스타그램" });
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(instagram.href).toBe("https://www.instagram.com/gmag_mag/");
  expect(instagram.target).toBe("_blank");
  expect(instagram.relList.contains("noopener")).toBe(true);
  expect(instagram.relList.contains("noreferrer")).toBe(true);
});
