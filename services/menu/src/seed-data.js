/** Seed: one restaurant with polymorphic items (pizza / drink / parcel add-on). */
export const RESTAURANT_ID = 'rest_42';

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
  // --- Full catalog: a real kitchen's list, not demo content ---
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

/** pizza_base/gf_base/cheese/pepperoni stay small so the concurrency/oversell demo is easy. */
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
