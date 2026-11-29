export const DIETARY = [
  'Vegetarian', 'Vegan', 'Pescatarian', 'Gluten-free', 'Dairy-free', 'Egg-free',
  'Nut allergy', 'Shellfish allergy', 'Diabetic-friendly', 'Halal', 'Kosher', 'Low-carb',
];

export const CUISINES = [
  'American', 'BBQ', 'Brunch', 'Burgers', 'Caribbean', 'Chinese', 'Deli', 'Ethiopian',
  'French', 'Greek', 'Indian', 'Italian', 'Japanese', 'Korean', 'Mediterranean', 'Mexican',
  'Middle Eastern', 'Pakistani', 'Pizza', 'Ramen', 'Seafood', 'Steakhouse', 'Sushi', 'Tapas',
  'Thai', 'Vietnamese', 'Wings',
];

export type Choice = { value: string; label: string; ariaLabel?: string };

export const PICKINESS: Choice[] = [
  { value: 'not_picky', label: 'Not picky' },
  { value: 'somewhat', label: 'Somewhat' },
  { value: 'very_picky', label: 'Very picky' },
];
export const SPICE: Choice[] = [
  { value: 'mild', label: 'Mild' },
  { value: 'medium', label: 'Medium' },
  { value: 'hot', label: 'Hot' },
];
export const FAMILIARITY: Choice[] = [
  { value: 'known', label: 'Ones I know' },
  { value: 'mix', label: 'A mix' },
  { value: 'new', label: 'New to me' },
];
export const DISTANCE: Choice[] = [
  { value: 'walkable', label: 'Walkable' },
  { value: 'short_drive', label: 'Short drive' },
  { value: 'anywhere', label: 'Anywhere' },
];
export const LEAN: Choice[] = [
  { value: 'healthy', label: 'Healthy' },
  { value: 'comfort', label: 'Comfort' },
  { value: 'either', label: 'Either' },
];
export const BUDGET: Choice[] = [
  { value: '1', label: '$', ariaLabel: 'Budget: low' },
  { value: '2', label: '$$', ariaLabel: 'Budget: medium' },
  { value: '3', label: '$$$', ariaLabel: 'Budget: high' },
];
