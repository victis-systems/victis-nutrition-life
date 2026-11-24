// Nutrition Life specifics: how to open it, how to move around, and sample data.
const { openApp, seedStorage } = require('./fixtures');

// Storage keys that hold the user's food and water tracking. These are what a backup must keep.
const NUTRITION_KEYS = ['ft_nutrition_log', 'ft_water', 'ft_foods', 'ft_weights'];

// A few days of tracking, in the shapes the app itself saves.
// - Food entries are what "Log Breakfast" (logFood in Nutrition) writes, plus the
//   estimate victisApplyNutrition adds once foods.json has loaded (nutri: 1).
// - Water entries are what the water "+" (logWater) writes.
// - Weights are what the weight "+" (logWeight) writes.
// - ft_foods is the personal food database; the app starts it with Water only.
const SAMPLE = {
  ft_nutrition_log: [
    {
      id: 1795400000000, date: '2026-11-20', meal: 'Breakfast', desc: '2 eggs and toast', serving: 'Medium', synced: false,
      calories: 236, protein: 15, carbs: 16, fat: 12, nutri: 1,
      foodItems: [
        { text: '2 eggs', name: 'Egg, whole, cooked, hard-boiled', grams: 100, cal: 155, p: 12.6, c: 1.1, f: 10.6 },
        { text: 'toast', name: 'Bread, white, commercially prepared, toasted', grams: 28, cal: 81, p: 2.5, c: 15.3, f: 1.1 },
      ],
    },
    {
      id: 1795410000000, date: '2026-11-21', meal: 'Dinner', desc: 'chicken breast and rice', serving: 'Large', synced: false,
      calories: 610, protein: 52, carbs: 68, fat: 11, nutri: 1, foodItems: [],
    },
  ],
  ft_water: [
    { date: '2026-11-20', amount: 16, id: 1795400000100 },
    { date: '2026-11-21', amount: 24, id: 1795410000100 },
  ],
  ft_foods: [
    { id: 'water', name: 'Water', calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0, sugar: 0, servingSize: 240, servingUnit: 'ml', category: 'Beverage' },
    { id: 'custom1', name: 'Grandma oatmeal', calories: 180, protein: 6, carbs: 30, fat: 4, fiber: 5, sodium: 90, sugar: 8, servingSize: 1, servingUnit: 'cup', category: 'Custom' },
  ],
  ft_weights: [
    { date: '2026-11-20', v: 182.4, unit: 'lbs' },
    { date: '2026-11-21', v: 181.8, unit: 'lbs' },
  ],
  // The weights above earn the "First Step" badge. Mark it as already seen, or its
  // popup covers the screen when the app opens.
  ft_badges: [{ id: 'first_weight', phase: null, icon: '🌱', name: 'First Step', desc: 'Logged your very first weight entry', color: '#00E5BB', earnedDate: '2026-11-20' }],
  ft_badges_shown: ['first_weight'],
};

// Nothing to skip today: Nutrition Life opens straight on the Meals screen.
const RAW = { vs_welcome_seen: '1' };

async function start(page, data = {}) {
  await seedStorage(page, data, RAW);
  await openApp(page);
  await page.getByText('What did you eat?').waitFor();
}

/** Open the profile and settings sheet (the gear in the header). */
async function openSettings(page) {
  await page.locator('button', { hasText: '⚙' }).first().click();
  await page.getByText('Your Profile').waitFor();
}

/** Open the Data sheet from settings (backup, restore and CSV files). */
async function openDataSheet(page, which = 'export') {
  await openSettings(page);
  await page.getByRole('button', { name: '💾 Data' }).click();
  await page.getByRole('button', { name: which === 'import' ? /Restore from Backup/ : /Backup Now/ }).click();
  await page.getByText(which === 'import' ? /Import from ZIP/ : /Backup as ZIP/).first().waitFor();
}

/** Log a food through the "What did you eat?" card. */
async function logFood(page, text, meal = 'Breakfast') {
  await page.getByRole('button', { name: meal, exact: true }).click();
  await page.locator('textarea').fill(text);
  await page.locator('button', { hasText: new RegExp(`^Log ${meal}$`) }).click();
}

/** Log water through the 💧 card (the first "+" on the Meals screen). */
async function logWater(page, amount) {
  await page.locator('input[type=number]').first().fill(String(amount));
  await page.locator('button', { hasText: /^\+$/ }).first().click();
}

module.exports = { NUTRITION_KEYS, SAMPLE, RAW, start, openSettings, openDataSheet, logFood, logWater };
