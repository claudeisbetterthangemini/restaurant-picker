import type { Place } from './scoring.ts';

// Made-up restaurants, used only until the Google Places key is set up, so
// tables can be tested end to end. The app labels them as samples.
const base = {
  closes_in_min: null,
  dine_in: true,
  takeout: true,
  maps_uri: null,
  website_uri: null,
  phone: null,
  address: null,
};

export const SAMPLE_PLACES: Place[] = [
  { ...base, place_id: 'sample-green-bowl', name: 'Green Bowl Kitchen', types: ['mediterranean_restaurant', 'restaurant'], primary_type: 'mediterranean_restaurant', price_level: 2, rating: 4.6, rating_count: 410, distance_m: 640, serves_vegetarian: true },
  { ...base, place_id: 'sample-casa-mirador', name: 'Casa Mirador', types: ['mexican_restaurant', 'restaurant'], primary_type: 'mexican_restaurant', price_level: 2, rating: 4.4, rating_count: 820, distance_m: 1930, serves_vegetarian: true },
  { ...base, place_id: 'sample-orchid-thai', name: 'Orchid Thai House', types: ['thai_restaurant', 'restaurant'], primary_type: 'thai_restaurant', price_level: 1, rating: 4.5, rating_count: 260, distance_m: 3380, serves_vegetarian: true, closes_in_min: 50 },
  { ...base, place_id: 'sample-brick-oven', name: 'Brick Lane Pizza Co.', types: ['pizza_restaurant', 'restaurant'], primary_type: 'pizza_restaurant', price_level: 1, rating: 4.3, rating_count: 1150, distance_m: 900, serves_vegetarian: true },
  { ...base, place_id: 'sample-copper-steer', name: 'The Copper Steer', types: ['steak_house', 'restaurant'], primary_type: 'steak_house', price_level: 3, rating: 4.7, rating_count: 530, distance_m: 5200, serves_vegetarian: false, takeout: false },
  { ...base, place_id: 'sample-sakura', name: 'Sakura Sushi Bar', types: ['sushi_restaurant', 'japanese_restaurant', 'restaurant'], primary_type: 'sushi_restaurant', price_level: 2, rating: 4.5, rating_count: 380, distance_m: 2400, serves_vegetarian: null },
  { ...base, place_id: 'sample-saffron', name: 'Saffron Table', types: ['indian_restaurant', 'restaurant'], primary_type: 'indian_restaurant', price_level: 2, rating: 4.6, rating_count: 690, distance_m: 4100, serves_vegetarian: true },
  { ...base, place_id: 'sample-hickory', name: 'Hickory Pit BBQ', types: ['barbecue_restaurant', 'restaurant'], primary_type: 'barbecue_restaurant', price_level: 2, rating: 4.2, rating_count: 940, distance_m: 7600, serves_vegetarian: null },
  { ...base, place_id: 'sample-little-pho', name: 'Little Pho Station', types: ['vietnamese_restaurant', 'restaurant'], primary_type: 'vietnamese_restaurant', price_level: 1, rating: 4.4, rating_count: 300, distance_m: 1500, serves_vegetarian: true },
  { ...base, place_id: 'sample-maple-diner', name: 'Maple Street Diner', types: ['american_restaurant', 'diner', 'restaurant'], primary_type: 'american_restaurant', price_level: 1, rating: 4.1, rating_count: 770, distance_m: 450, serves_vegetarian: true },
  { ...base, place_id: 'sample-trattoria', name: 'Trattoria Nonna Lu', types: ['italian_restaurant', 'restaurant'], primary_type: 'italian_restaurant', price_level: 3, rating: 4.8, rating_count: 210, distance_m: 2900, serves_vegetarian: true, takeout: false },
  { ...base, place_id: 'sample-seoul-grill', name: 'Seoul Grill', types: ['korean_restaurant', 'restaurant'], primary_type: 'korean_restaurant', price_level: 2, rating: 4.5, rating_count: 450, distance_m: 6100, serves_vegetarian: null },
];
