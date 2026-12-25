import { expect, it } from "vitest";
import { pageNumbers } from "./pageNumbers.ts";

it("lists every page while they fit", () => {
  expect(pageNumbers(2, 3)).toEqual([1, 2, 3]);
  expect(pageNumbers(7, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

it("keeps first, last and the neighbors of the current page", () => {
  expect(pageNumbers(1, 12)).toEqual([1, 2, 3, 4, 5, null, 12]);
  expect(pageNumbers(6, 12)).toEqual([1, null, 5, 6, 7, null, 12]);
  expect(pageNumbers(9, 12)).toEqual([1, null, 8, 9, 10, 11, 12]);
});
