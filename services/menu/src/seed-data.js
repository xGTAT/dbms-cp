/** Seed: one restaurant with polymorphic items (pizza / drink / parcel add-on). */
export const RESTAURANT_ID = 'rest_42';

import { listedMenuItems } from './seed-menus.js';

export const menuItems = [
  {
    _id: 'item_margherita',
    restaurantId: RESTAURANT_ID,
    type: 'pizza',
    name: 'Margherita',
    basePrice: 29900,
    currency: 'INR',
    available: true,
    tags: ['veg', 'bestseller'],
    stockKey: 'pizza_base',
    modifierGroups: [
      {
        name: 'Crust', required: true, min: 1, max: 1,
        options: [
          { id: 'thin', label: 'Thin', priceDelta: 0 },
          { id: 'gf', label: 'Gluten-free', priceDelta: 6000, stockKey: 'gf_base' },
        ],
      },
      {
        name: 'Toppings', required: false, min: 0, max: 3,
        options: [
          { id: 'xcheese', label: 'Extra cheese', priceDelta: 4000, stockKey: 'cheese' },
          { id: 'pep_half_left', label: 'Half pepperoni (left)', priceDelta: 5000, portion: 'LEFT', stockKey: 'pepperoni' },
        ],
      },
    ],
  },
  {
    _id: 'item_farmhouse',
    restaurantId: RESTAURANT_ID,
    type: 'pizza',
    name: 'Farmhouse',
    basePrice: 39900,
    currency: 'INR',
    available: true,
    tags: ['veg'],
    stockKey: 'pizza_base',
    modifierGroups: [
      {
        name: 'Crust', required: true, min: 1, max: 1,
        options: [
          { id: 'thin', label: 'Thin', priceDelta: 0 },
          { id: 'gf', label: 'Gluten-free', priceDelta: 6000, stockKey: 'gf_base' },
        ],
      },
    ],
  },
  {
    _id: 'item_cola',
    restaurantId: RESTAURANT_ID,
    type: 'drink',
    name: 'Cola',
    sizes: [{ ml: 330, price: 4000 }, { ml: 500, price: 6000 }],
    available: true,
  },
  {
    _id: 'svc_parcel_small',
    restaurantId: RESTAURANT_ID,
    type: 'parcel_service',
    name: 'Small parcel',
    maxWeightKg: 5,
    dimensionsCm: [30, 20, 15],
    basePrice: 7900,
    available: true,
  },
  // --- Full catalog: a real kitchen's list, not sample content ---
  {
    _id: 'item_paneer_tikka',
    restaurantId: RESTAURANT_ID,
    type: 'pizza',
    name: 'Paneer Tikka',
    basePrice: 34900,
    currency: 'INR',
    available: true,
    tags: ['veg', 'spicy'],
    stockKey: 'pizza_base',
    modifierGroups: [
      {
        name: 'Crust', required: true, min: 1, max: 1,
        options: [
          { id: 'thin', label: 'Thin', priceDelta: 0 },
          { id: 'gf', label: 'Gluten-free', priceDelta: 6000, stockKey: 'gf_base' },
        ],
      },
      {
        name: 'Toppings', required: false, min: 0, max: 3,
        options: [
          { id: 'xpaneer', label: 'Extra paneer', priceDelta: 5000, stockKey: 'paneer' },
          { id: 'xcheese', label: 'Extra cheese', priceDelta: 4000, stockKey: 'cheese' },
        ],
      },
    ],
  },
  {
    _id: 'item_chicken_supreme',
    restaurantId: RESTAURANT_ID,
    type: 'pizza',
    name: 'Chicken Supreme',
    basePrice: 44900,
    currency: 'INR',
    available: true,
    tags: ['non-veg'],
    stockKey: 'pizza_base',
    modifierGroups: [
      {
        name: 'Crust', required: true, min: 1, max: 1,
        options: [
          { id: 'thin', label: 'Thin', priceDelta: 0 },
          { id: 'gf', label: 'Gluten-free', priceDelta: 6000, stockKey: 'gf_base' },
        ],
      },
      {
        name: 'Toppings', required: false, min: 0, max: 3,
        options: [
          { id: 'xchicken', label: 'Extra chicken', priceDelta: 6000, stockKey: 'chicken' },
          { id: 'pep_half_left', label: 'Half pepperoni (left)', priceDelta: 5000, portion: 'LEFT', stockKey: 'pepperoni' },
        ],
      },
    ],
  },
  {
    _id: 'item_garlic_bread',
    restaurantId: RESTAURANT_ID,
    type: 'side',
    name: 'Garlic Breadsticks',
    basePrice: 14900,
    currency: 'INR',
    available: true,
    tags: ['veg'],
    stockKey: 'bread',
  },
  {
    _id: 'item_masala_fries',
    restaurantId: RESTAURANT_ID,
    type: 'side',
    name: 'Masala Fries',
    basePrice: 11900,
    currency: 'INR',
    available: true,
    tags: ['veg'],
    stockKey: 'fries',
  },
  {
    _id: 'item_choco_lava',
    restaurantId: RESTAURANT_ID,
    type: 'dessert',
    name: 'Choco Lava Cake',
    basePrice: 9900,
    currency: 'INR',
    available: true,
    tags: ['veg', 'dessert'],
    stockKey: 'dessert',
  },
  {
    _id: 'item_mango_lassi',
    restaurantId: RESTAURANT_ID,
    type: 'drink',
    name: 'Mango Lassi',
    sizes: [{ ml: 250, price: 7900 }, { ml: 400, price: 10900 }],
    available: true,
  },
  {
    _id: 'item_cold_coffee',
    restaurantId: RESTAURANT_ID,
    type: 'drink',
    name: 'Cold Coffee',
    sizes: [{ ml: 300, price: 8900 }],
    available: true,
  },
];

export const allMenuItems = () => [...menuItems, ...listedMenuItems];

/** pizza_base/gf_base/cheese/pepperoni stay small so concurrency checks are easy. */
export const stockLevels = [
  { _id: `${RESTAURANT_ID}:pizza_base`, restaurantId: RESTAURANT_ID, onHand: 20, reserved: 0 },
  { _id: `${RESTAURANT_ID}:gf_base`, restaurantId: RESTAURANT_ID, onHand: 5, reserved: 0 },
  { _id: `${RESTAURANT_ID}:cheese`, restaurantId: RESTAURANT_ID, onHand: 10, reserved: 0 },
  { _id: `${RESTAURANT_ID}:pepperoni`, restaurantId: RESTAURANT_ID, onHand: 8, reserved: 0 },
  { _id: `${RESTAURANT_ID}:paneer`, restaurantId: RESTAURANT_ID, onHand: 24, reserved: 0 },
  { _id: `${RESTAURANT_ID}:chicken`, restaurantId: RESTAURANT_ID, onHand: 24, reserved: 0 },
  { _id: `${RESTAURANT_ID}:bread`, restaurantId: RESTAURANT_ID, onHand: 30, reserved: 0 },
  { _id: `${RESTAURANT_ID}:fries`, restaurantId: RESTAURANT_ID, onHand: 40, reserved: 0 },
  { _id: `${RESTAURANT_ID}:dessert`, restaurantId: RESTAURANT_ID, onHand: 18, reserved: 0 },
];

/** Local delivery partners near the kitchen (Bibwewadi, Pune). */
export const drivers = [
  { name: 'Rahul Shinde', lat: 18.4642, lng: 73.8690, status: 'AVAILABLE' },
  { name: 'Amit Pawar', lat: 18.4621, lng: 73.8662, status: 'AVAILABLE' },
  { name: 'Sneha Kulkarni', lat: 18.4658, lng: 73.8671, status: 'AVAILABLE' },
];

/**
 * Restaurants. The house kitchen takes orders. "listed" places are real Pune
 * names with a credited Wikimedia Commons photo or the brand's own logo; they
 * open for ordering when their owner registers and publishes a menu.
 */
export const restaurants = [
  { _id: RESTAURANT_ID, name: 'Gather Kitchen', kind: 'house', cuisine: ['Pizza', 'Sides', 'Desserts'], area: 'Bibwewadi', address: 'Bibwewadi, Pune', phone: '', description: '', veg: false, prepMinutes: 25, lat: 18.4636, lng: 73.8681, image: '', imageCredit: '', logo: '', status: 'live', createdAt: '2026-01-01T00:00:00.000Z' },
  { _id: 'rest_vaishali', lat: 18.5223, lng: 73.8412, name: 'Vaishali', kind: 'listed', cuisine: ['South Indian'], area: 'FC Road', address: 'FC Road, Pune', veg: true, image: '/assets/places/vaishali.jpg', imageCredit: 'Photo: Nehakale, CC BY-SA 3.0, Wikimedia Commons', status: 'live' },
  { _id: 'rest_goodluck', lat: 18.5167, lng: 73.8761, name: 'Cafe Goodluck', kind: 'listed', cuisine: ['Irani cafe'], area: 'Deccan', address: 'Deccan Gymkhana, Pune', veg: false, image: '/assets/places/cafe-goodluck.jpg', imageCredit: 'Photo: Djknusper, CC BY-SA 4.0, Wikimedia Commons', status: 'live' },
  { _id: 'rest_bhadait', lat: 18.5062, lng: 73.8296, name: 'Bhadait Misal', kind: 'listed', cuisine: ['Misal'], area: 'Karve Road', address: 'Karve Road, Pune', veg: true, image: '/assets/places/bhadait-misal.jpg', imageCredit: 'Photo: DesiBoy101, CC BY 4.0, Wikimedia Commons', status: 'live' },
  { _id: 'rest_badshah', lat: 18.5196, lng: 73.8777, name: 'Badshah', kind: 'listed', cuisine: ['Pure veg'], area: 'Camp', address: 'Camp, Pune', veg: true, image: '/assets/places/badshah.jpg', imageCredit: 'Photo: Nehakale, CC BY-SA 3.0, Wikimedia Commons', status: 'live' },
  { _id: 'rest_bbq_nation', lat: 18.559, lng: 73.8077, name: 'Barbeque Nation', kind: 'listed', cuisine: ['Grills'], area: 'Aundh', address: 'Aundh, Pune', veg: false, image: '/assets/places/barbecue-nation.jpg', imageCredit: 'Photo: Ganesh Dhamodkar, CC BY 4.0, Wikimedia Commons', status: 'live' },
  { _id: 'rest_german_bakery', lat: 18.5362, lng: 73.8938, name: 'German Bakery', kind: 'listed', cuisine: ['Bakery'], area: 'Koregaon Park', address: 'Koregaon Park, Pune', veg: false, image: '/assets/places/german-bakery.jpg', imageCredit: 'Photo: KevinScott.Org, CC BY 2.0, Wikimedia Commons', status: 'live' },
  { _id: 'rest_dominos', lat: 18.5204, lng: 73.8567, name: "Domino's", kind: 'listed', cuisine: ['Pizza'], area: 'Across Pune', address: 'Pune', veg: false, logo: '/assets/brands/dominos.svg', status: 'live' },
  { _id: 'rest_mcdonalds', lat: 18.5204, lng: 73.8567, name: "McDonald's", kind: 'listed', cuisine: ['Burgers'], area: 'Across Pune', address: 'Pune', veg: false, logo: '/assets/brands/mcdonalds.svg', status: 'live' },
  { _id: 'rest_burger_king', lat: 18.5204, lng: 73.8567, name: 'Burger King', kind: 'listed', cuisine: ['Burgers'], area: 'Across Pune', address: 'Pune', veg: false, logo: '/assets/brands/burgerking.svg', status: 'live' },
  { _id: 'rest_subway', lat: 18.5204, lng: 73.8567, name: 'Subway', kind: 'listed', cuisine: ['Subs'], area: 'Across Pune', address: 'Pune', veg: false, logo: '/assets/brands/subway.svg', status: 'live' },
  { _id: 'rest_pizza_hut', lat: 18.5204, lng: 73.8567, name: 'Pizza Hut', kind: 'listed', cuisine: ['Pizza'], area: 'Across Pune', address: 'Pune', veg: false, logo: '/assets/brands/pizzahut.svg', status: 'live' },
];
