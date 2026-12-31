import { dailyOrder, dailyPicks, kstDay, nextPicks, untilNextKstDay } from "./dailyPicks";

const post = id => ({ id, isLegacyStatic: false });
const ids = posts => posts.map(({ id }) => id);

test("the day changes at midnight in Korea, not in UTC", () => {
  expect(kstDay(Date.parse("2026-12-31T14:59:59Z"))).toBe("2026-12-31");
  expect(kstDay(Date.parse("2026-12-31T15:00:00Z"))).toBe("2027-01-01");
});

test("the wait for the next Korean day ends exactly at midnight", () => {
  expect(untilNextKstDay(Date.parse("2026-12-31T14:59:59.999Z"))).toBe(1);
  expect(untilNextKstDay(Date.parse("2026-12-31T15:00:00Z"))).toBe(24 * 60 * 60 * 1000);
  expect(untilNextKstDay(Date.parse("2026-12-31T03:00:00Z"))).toBe(12 * 60 * 60 * 1000);
});

test("the order depends on the seed and the articles, not on the order they arrive in", () => {
  const posts = Array.from({ length: 20 }, (_, index) => post(index + 1));
  const order = ids(dailyOrder(posts, "2026-12-31:all"));
  expect([...order].sort((a, b) => a - b)).toEqual(ids(posts));
  expect(ids(dailyOrder([...posts].reverse(), "2026-12-31:all"))).toEqual(order);
  expect(ids(dailyOrder(posts, "2027-01-01:all"))).not.toEqual(order);
  expect(ids(dailyOrder(posts, "2026-12-31:arts"))).not.toEqual(order);
});

// Neighbouring ids are often one writer's series. A weak hash keeps them side by side every day.
test("articles with neighbouring ids are not recommended together every day", () => {
  const posts = Array.from({ length: 60 }, (_, index) => post(index + 10));
  let neighbours = 0;
  for (let day = 0; day < 200; day += 1) {
    const [a, b, c] = ids(dailyOrder(posts, `day-${day}:all`)).slice(0, 3).sort((x, y) => x - y);
    if (b - a === 1 || c - b === 1) neighbours += 1;
  }
  // By chance about 10% of the days, so 20 of 200.
  expect(neighbours).toBeLessThan(40);
});

const order = [1, 2, 3, 4, 5, 6, 7].map(post);

test("a round takes the next three and continues from the start", () => {
  expect(ids(dailyPicks(order, 3))).toEqual([1, 2, 3]);
  expect(ids(dailyPicks(order, 3, { round: 1, keys: [] }))).toEqual([4, 5, 6]);
  expect(ids(dailyPicks(order, 3, { round: 2, keys: [] }))).toEqual([7, 1, 2]);
  expect(ids(dailyPicks(order.slice(0, 2), 3))).toEqual([1, 2]);
  expect(dailyPicks([], 3, { round: 2, keys: ["1"] })).toEqual([]);
});

test("articles already shown keep their places and only a gap is filled from the round", () => {
  expect(ids(dailyPicks(order, 3, { round: 0, keys: ["6", "2", "5"] }))).toEqual([6, 2, 5]);
  expect(ids(dailyPicks(order, 3, { round: 1, keys: ["6", "99", "4"] }))).toEqual([6, 5, 4]);
  expect(ids(dailyPicks(order, 3, { round: 0, keys: ["1"] }))).toEqual([1, 2, 3]);
});

test("the next round avoids what is shown unless too few articles are left", () => {
  expect(ids(nextPicks(order, 3, 1, [2, 3, 4].map(id => order[id - 1])))).toEqual([5, 6, 7]);
  expect(ids(nextPicks(order.slice(0, 4), 3, 1, order.slice(0, 3)))).toEqual([4, 1, 2]);
});
