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
];

/** Deliberately small numbers so the concurrency/oversell demo is easy. */
export const stockLevels = [
  { _id: `${RESTAURANT_ID}:pizza_base`, restaurantId: RESTAURANT_ID, onHand: 20, reserved: 0 },
  { _id: `${RESTAURANT_ID}:gf_base`, restaurantId: RESTAURANT_ID, onHand: 5, reserved: 0 },
  { _id: `${RESTAURANT_ID}:cheese`, restaurantId: RESTAURANT_ID, onHand: 10, reserved: 0 },
  { _id: `${RESTAURANT_ID}:pepperoni`, restaurantId: RESTAURANT_ID, onHand: 8, reserved: 0 },
];
