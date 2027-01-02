import { expect, it } from "vitest";
import { historyAge } from "./historyPresentation";

const now = new Date(2027, 0, 2, 13, 30).getTime();
const age = (...at: [number, number, number, number, number, number?]) => historyAge(new Date(...at), now);

it("counts minutes and hours within the day, then says yesterday", () => {
  expect(age(2027, 0, 2, 13, 29, 30)).toBe("just now");
  expect(age(2027, 0, 2, 13, 29)).toBe("1 min ago");
  expect(age(2027, 0, 2, 12, 30, 1)).toBe("59 min ago");
  expect(age(2027, 0, 2, 12, 30)).toBe("1 h ago");
  expect(age(2027, 0, 2, 0, 0)).toBe("13 h ago");
  expect(age(2027, 0, 1, 23, 59)).toBe("yesterday");
  expect(age(2027, 0, 1, 0, 0)).toBe("yesterday");
});

it("keeps minutes across midnight and uses calendar days after that", () => {
  const afterMidnight = new Date(2027, 0, 2, 0, 20).getTime();
  expect(historyAge(new Date(2027, 0, 1, 23, 50), afterMidnight)).toBe("30 min ago");
  expect(historyAge(new Date(2027, 0, 1, 22, 0), afterMidnight)).toBe("yesterday");
});

it("shows older and future times as dates, with the year only when it differs", () => {
  const sameYear = new Date(2027, 5, 20, 9).getTime();
  const date = (at: Date, year?: "numeric") => at.toLocaleDateString(undefined, { day: "numeric", month: "short", year });
  expect(historyAge(new Date(2027, 2, 12), sameYear)).toBe(date(new Date(2027, 2, 12)));
  expect(age(2026, 11, 31, 12, 0)).toBe(date(new Date(2026, 11, 31), "numeric"));
  expect(age(2027, 0, 2, 16, 0)).toBe(date(new Date(2027, 0, 2)));
  expect(historyAge(new Date(now + 20_000), now)).toBe("just now");
});
