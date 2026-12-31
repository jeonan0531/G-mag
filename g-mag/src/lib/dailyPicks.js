import { articleDirectory } from "../articlePaths";

const HOUR = 60 * 60 * 1000;
const KST_OFFSET = 9 * HOUR;

// The calendar day in Korea as YYYY-MM-DD, whatever time zone the reader is in.
export function kstDay(now) {
  return new Date(now + KST_OFFSET).toISOString().slice(0, 10);
}

// Milliseconds left until the calendar day in Korea changes.
export function untilNextKstDay(now) {
  return 24 * HOUR - ((now + KST_OFFSET) % (24 * HOUR));
}

// 32-bit FNV-1a, then MurmurHash3's final mix: without it, keys that differ only in the
// last digit get close values, so one writer's neighbouring articles would always sort together.
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

// The same seed and the same posts give every reader the same order.
export function dailyOrder(posts, seed) {
  return posts
    .map(post => ({ post, rank: hash(`${seed}:${articleDirectory(post)}`) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ post }) => post);
}

// The order seen from the first post of a round. It continues past the end from the start.
function fromRound(order, count, round) {
  const start = (round * count) % (order.length || 1);
  return [...order.slice(start), ...order.slice(0, start)];
}

// The posts of a round. Those already shown (`keys`) keep their places while they are still in
// the order, and only the gaps are filled.
export function dailyPicks(order, count, saved) {
  const { round, keys } = saved && typeof saved === "object" ? saved : {};
  const safeKeys = Array.isArray(keys) ? keys : [];
  const safeRound = Number.isInteger(round) && round >= 0 ? round : 0;
  const kept = safeKeys.map(key => order.find(post => articleDirectory(post) === key));
  const spare = fromRound(order, count, safeRound).filter(post => !kept.includes(post));
  return Array.from({ length: count }, (_, place) => kept[place] ?? spare.shift()).filter(Boolean);
}

// A new round. What is shown now comes back only when too few other posts are left.
export function nextPicks(order, count, round, shown) {
  const posts = fromRound(order, count, round);
  return [
    ...posts.filter(post => !shown.includes(post)), ...posts.filter(post => shown.includes(post)),
  ].slice(0, count);
}
