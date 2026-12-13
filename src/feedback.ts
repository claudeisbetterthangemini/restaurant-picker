import { supabase } from './supabase';
import type { Mode } from './tables';
import { BUILT_IN_TAGS, tagGroups, type CustomTag, type Tag, type TagGroup } from '../supabase/functions/_shared/tagList';

export type { Tag, TagGroup, CustomTag };
export const TAGS: Record<Mode, TagGroup[]> = BUILT_IN_TAGS;
export { tagGroups };

// Tags approved from the monthly tag job. Fetched once per app load.
let customCache: Promise<CustomTag[]> | null = null;
export function customTags(): Promise<CustomTag[]> {
  if (!customCache) {
    customCache = Promise.resolve(supabase.from('custom_tags').select('tag_id, label, grp, modes'))
      .then(({ data, error }) => {
        if (error) { customCache = null; return []; }
        return (data ?? []) as CustomTag[];
      })
      .catch(() => { customCache = null; return []; });
  }
  return customCache;
}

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

export type MyMeal = MealToRate & { rated: boolean; place_id: string | null };

export async function myMeals(): Promise<MyMeal[]> {
  const { data, error } = await supabase.rpc('my_meals');
  if (error) throw new Error("We couldn't load your meals. Try again.");
  return (data ?? []) as MyMeal[];
}

export async function deleteMeal(tableId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_my_meal', { p_table: tableId });
  if (error) throw new Error("We couldn't delete that meal. Try again.");
}
