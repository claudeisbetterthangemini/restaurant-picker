import { supabase } from './supabase';
import type { Mode } from './tables';

export type Tag = { id: string; label: string };
export type TagGroup = { title: string; tags: Tag[] };

const tag = (label: string): Tag => ({
  id: label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
  label,
});

const FOOD = [
  'Good gluten-free options', 'Good dairy-free options', 'Vegetarian-friendly', 'Vegan-friendly',
  'Big portions', 'Small portions', 'Properly spicy', 'Plenty of mild dishes', 'Healthy options',
  'Fresh ingredients', 'Good sides', 'Great desserts', 'Greasy', 'Too salty', 'Bland', 'Inconsistent',
].map(tag);
const PRACTICAL = ['Good value', 'Pricey', 'Easy parking', 'Hard to park'].map(tag);

export const TAGS: Record<Mode, TagGroup[]> = {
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

export type Dish = { id: number; name: string; ratings: number; people?: number };
export type DishEntry = { name: string; rating: number | null };

export type Feedback = {
  id: string;
  food: number;
  experience: number | null;
  go_again: 'yes' | 'sometimes' | 'never' | null;
  options_good: 'yes' | 'mixed' | 'no' | null;
  tags: string[];
  note: string | null;
};

export async function placeDishes(placeId: string): Promise<Dish[]> {
  const { data, error } = await supabase.rpc('place_dish_list', { p_place: placeId });
  if (!error) return (data ?? []) as Dish[];
  const old = await supabase.rpc('place_dishes', { p_place: placeId });
  return old.error ? [] : (old.data ?? []) as Dish[];
}

export async function myFeedback(tableId: string, userId: string): Promise<{ feedback: Feedback; dishes: DishEntry[] } | null> {
  const { data } = await supabase.from('meal_feedback').select('*').eq('table_id', tableId).eq('user_id', userId).maybeSingle();
  if (!data) return null;
  const { data: rated } = await supabase.from('dish_ratings').select('rating, dishes(name)').eq('feedback_id', data.id);
  const dishes = ((rated ?? []) as unknown as { rating: number; dishes: { name: string } | null }[])
    .map((r) => ({ name: r.dishes?.name ?? '', rating: r.rating }))
    .filter((d) => d.name);
  return { feedback: data as Feedback, dishes };
}

export async function saveFeedback(tableId: string, f: Omit<Feedback, 'id'>, dishes: DishEntry[]) {
  const { error } = await supabase.rpc('save_feedback', {
    p_table: tableId,
    p_food: f.food,
    p_experience: f.experience,
    p_go_again: f.go_again,
    p_options_good: f.options_good,
    p_tags: f.tags,
    p_note: f.note,
    p_dishes: dishes.filter((d) => d.name.trim() && d.rating).map((d) => ({ name: d.name.trim(), rating: d.rating })),
  });
  if (error) {
    const m = error.message ?? '';
    throw new Error(!m || /fetch|network|Failed/i.test(m) ? "We couldn't save your feedback. Check your connection and try again." : m.endsWith('.') ? m : `${m}.`);
  }
}

export type MealToRate = { table_id: string; place_name: string | null; mode: Mode; decided_at: string };

export async function mealsToRate(): Promise<MealToRate[]> {
  const { data } = await supabase.rpc('meals_to_rate');
  return (data ?? []) as MealToRate[];
}

export type Reminder = { minutes: number; remind_at: string | null; sent_at: string | null; sent_by: string | null };

export async function myReminder(tableId: string, userId: string): Promise<Reminder | null> {
  const { data } = await supabase.from('meal_reminders').select('minutes, remind_at, sent_at, sent_by')
    .eq('table_id', tableId).eq('user_id', userId).maybeSingle();
  return (data as Reminder | null) ?? null;
}

export async function setReminder(tableId: string, minutes: number): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_reminder', { p_table: tableId, p_minutes: minutes });
  if (error) throw new Error("We couldn't change your reminder. Try again.");
  return (data as string | null) ?? null;
}

export { matchDishes, sameDish } from './dishmatch';
