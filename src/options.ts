export const DIETARY = [
  'Vegetarian', 'Vegan', 'Pescatarian', 'Gluten-free', 'Dairy-free', 'Egg-free',
  'Nut allergy', 'Shellfish allergy', 'Diabetic-friendly', 'Halal', 'Kosher', 'Low-carb',
];

export const CUISINES = [
  'American', 'Arabian', 'BBQ', 'Brazilian', 'British', 'Brunch', 'Burgers', 'Caribbean',
  'Chinese', 'Deli', 'Dim Sum & Dumplings', 'Ethiopian', 'Filipino', 'French',
  'Fried Chicken', 'Greek', 'Indian', 'Italian', 'Japanese', 'Korean', 'Lebanese',
  'Malaysian', 'Mediterranean', 'Mexican', 'Middle Eastern', 'Pakistani', 'Persian',
  'Peruvian', 'Pizza', 'Ramen', 'Sandwiches', 'Seafood', 'Shawarma & Kebab', 'Spanish',
  'Steakhouse', 'Sushi', 'Tapas', 'Thai', 'Turkish', 'Vietnamese', 'West African', 'Wings',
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
