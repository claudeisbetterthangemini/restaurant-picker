// The built-in quick tags. Shared by the app (src/feedback.ts) and the
// monthly tag job (supabase/functions/admin-jobs), so both use the same ids.
// No imports here: this file has to work in both the browser and Deno.

export type TagMode = 'dine_in' | 'takeout';
export type Tag = { id: string; label: string };
export type TagGroup = { title: string; tags: Tag[] };

export const tagId = (label: string) =>
  label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

const tag = (label: string): Tag => ({ id: tagId(label), label });

const FOOD = [
  'Good gluten-free options', 'Good dairy-free options', 'Vegetarian-friendly', 'Vegan-friendly',
  'Big portions', 'Small portions', 'Properly spicy', 'Plenty of mild dishes', 'Healthy options',
  'Fresh ingredients', 'Good sides', 'Great desserts', 'Greasy', 'Too salty', 'Bland', 'Inconsistent',
].map(tag);
const PRACTICAL = ['Good value', 'Pricey', 'Easy parking', 'Hard to park'].map(tag);

export const BUILT_IN_TAGS: Record<TagMode, TagGroup[]> = {
  dine_in: [
    { title: 'Food', tags: FOOD },
    { title: 'Service', tags: ['Fast service', 'Slow service', 'Friendly staff', 'Long wait for a table', 'Book ahead'].map(tag) },
    { title: 'Atmosphere', tags: ['Quiet', 'Loud', 'Good for groups', 'Good for kids', 'Cozy', 'Clean', 'Dirty', 'Outdoor seating'].map(tag) },
    { title: 'Practical', tags: PRACTICAL },
  ],
  takeout: [
    { title: 'Food', tags: FOOD },
    { title: 'Order and pickup', tags: ['Order was correct', 'Missing items', 'Ready on time', 'Long wait at pickup', 'Easy to order'].map(tag) },
    { title: 'Packaging', tags: ['Travels well', 'Arrived soggy', 'Still hot at home', 'Sturdy packaging'].map(tag) },
    { title: 'Practical', tags: PRACTICAL },
  ],
};

export type CustomTag = { tag_id: string; label: string; grp: string; modes: 'dine_in' | 'takeout' | 'both' };

// The built-in groups for a mode with the approved new tags added in.
export function tagGroups(mode: TagMode, custom: CustomTag[] = []): TagGroup[] {
  const groups = BUILT_IN_TAGS[mode].map((g) => ({ title: g.title, tags: [...g.tags] }));
  for (const c of custom) {
    if (c.modes !== 'both' && c.modes !== mode) continue;
    let g = groups.find((x) => x.title === c.grp);
    if (!g) { g = { title: c.grp, tags: [] }; groups.push(g); }
    if (!g.tags.some((t) => t.id === c.tag_id || t.label.toLowerCase() === c.label.toLowerCase())) {
      g.tags.push({ id: c.tag_id, label: c.label });
    }
  }
  return groups;
}
