import type { Dish } from './feedback';

// Typo-tolerant matching for the dish box: "chicken shaw" finds
// "Chicken shawarma bowl", and "chiken shawarma" still finds it.
function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// How well a typed word matches a word of the dish name (0 = no match).
function wordScore(typed: string, word: string) {
  if (word.startsWith(typed)) return 3;
  const allowed = typed.length >= 7 ? 2 : typed.length >= 4 ? 1 : 0;
  if (!allowed) return 0;
  if (editDistance(typed, word.slice(0, typed.length), allowed) <= allowed) return 2;
  if (editDistance(typed, word, allowed) <= allowed) return 2;
  return 0;
}

export function matchDishes(query: string, dishes: Dish[], limit = 4) {
  const q = norm(query);
  if (!q) return [];
  const typed = q.split(' ');
  return dishes
    .map((d) => {
      const words = norm(d.name).split(' ');
      let score = 0;
      for (const t of typed) {
        const s = Math.max(0, ...words.map((w) => wordScore(t, w)));
        if (!s) return { d, score: 0 };
        score += s;
      }
      if (norm(d.name) === q) score += 10;
      return { d, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.d.ratings - a.d.ratings)
    .slice(0, limit)
    .map((x) => x.d);
}

export function sameDish(a: string, b: string) {
  return norm(a) === norm(b);
}
