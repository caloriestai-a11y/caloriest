import type { NutritionSummary, UserProfile } from './types';

const activityMultipliers = {
  sedentary: 1.2,
  low: 1.375,
  moderate: 1.55,
  active: 1.725,
};

export function getNutritionSummary(profile: UserProfile): NutritionSummary {
  const weight = Math.max(1, Number(profile.currentWeight) || 1);
  const height = Math.max(1, Number(profile.height) || 1);
  const age = Math.max(14, Number(profile.age) || 14);
  const bmr = Math.round(10 * weight + 6.25 * height - 5 * age - 78);
  const tdee = Math.round(bmr * activityMultipliers[profile.activity || 'moderate']);
  const difference = Number(profile.targetWeight) - weight;
  const weeks = Math.max(1, Number(profile.goalWeeks) || 1);
  const desiredDailyChange = (difference * 7700) / (weeks * 7);
  const safeChange = Math.max(-500, Math.min(500, desiredDailyChange));
  const target = profile.goal === 'lose'
    ? Math.max(1200, tdee - (safeChange < 0 ? Math.min(500, Math.max(200, Math.abs(safeChange))) : 250))
    : profile.goal === 'gain'
      ? tdee + (safeChange > 0 ? Math.min(400, Math.max(150, safeChange)) : 250)
      : tdee;
  const expectedChangePerWeek = profile.goal === 'lose'
    ? -Math.min(0.5, Math.max(0.2, (tdee - target) * 7 / 7700))
    : profile.goal === 'gain'
      ? Math.min(0.35, Math.max(0.1, (target - tdee) * 7 / 7700))
      : 0;
  return {
    bmr,
    tdee,
    target: Math.round(target),
    projectedWeight: Math.max(1, Math.round((weight + expectedChangePerWeek * weeks) * 10) / 10),
    projectedWeeklyChange: Math.round(expectedChangePerWeek * 10) / 10,
  };
}

export function getTodayKey(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function getTodayMeals(profile: UserProfile): UserProfile['meals'] {
  return (profile.meals || []).filter((meal) => meal.date.slice(0, 10) === getTodayKey());
}

export function calculateBMI(weight: number, heightCm: number) {
  const height = heightCm / 100;
  const bmi = weight / (height * height);
  const category = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy range' : bmi < 30 ? 'Overweight' : 'Obesity range';
  return {
    value: Math.round(bmi * 10) / 10,
    category,
    healthyLow: Math.round(18.5 * height * height * 10) / 10,
    healthyHigh: Math.round(24.9 * height * height * 10) / 10,
  };
}

const ingredients = {
  economy: [
    ['Oatmeal with banana', 'Lentil rice bowl', 'Eggs with potatoes'],
    ['Peanut butter toast', 'Bean and veggie chili', 'Chicken rice bowl'],
    ['Yogurt with oats', 'Chickpea salad wrap', 'Baked potato with cottage cheese'],
    ['Egg and spinach toast', 'Lentil soup with bread', 'Turkey and veggie pasta'],
    ['Apple oatmeal', 'Tuna and bean bowl', 'Tofu with rice and greens'],
    ['Cottage cheese toast', 'Chicken and potato tray', 'Tomato egg skillet'],
    ['Banana yogurt bowl', 'Bean burrito bowl', 'Vegetable omelet and toast'],
  ],
  balanced: [
    ['Greek yogurt, berries and oats', 'Salmon quinoa bowl', 'Roast chicken with vegetables'],
    ['Avocado and egg toast', 'Chicken grain bowl', 'Tofu stir-fry with brown rice'],
    ['Overnight oats and fruit', 'Turkey hummus wrap', 'Baked salmon and sweet potato'],
    ['Cottage cheese fruit bowl', 'Lentil feta salad', 'Chicken and wholegrain pasta'],
    ['Spinach mushroom omelet', 'Tuna quinoa salad', 'Lean beef and roasted vegetables'],
    ['Chia yogurt and berries', 'Chicken avocado bowl', 'Tofu curry with brown rice'],
    ['Banana nut porridge', 'Chickpea grain bowl', 'Turkey meatballs and vegetables'],
  ],
  flexible: [
    ['Smoked salmon and eggs', 'Prawn avocado grain bowl', 'Steak with seasonal greens'],
    ['Protein smoothie bowl', 'Tuna poke bowl', 'Miso salmon and vegetables'],
    ['Ricotta fruit toast', 'Chicken pesto quinoa', 'Lamb with roasted vegetables'],
    ['Mushroom omelet and greens', 'Fresh tuna salad', 'Seared tofu and sesame greens'],
    ['Berry protein pancakes', 'Shrimp and avocado wrap', 'Herb chicken and farro'],
    ['Eggs with smoked salmon', 'Burrata tomato grain bowl', 'Lean steak and vegetables'],
    ['Greek yogurt and nuts', 'Sushi-inspired salmon bowl', 'Roasted chicken and seasonal sides'],
  ],
} as const;

export function createWeeklyPlan(profile: UserProfile) {
  const budget = profile.budget || 'balanced';
  const templates = ingredients[budget];
  const mealCount = Math.max(2, Math.min(5, Number(profile.mealsPerDay) || 3));
  const mealNames = ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Snack'];
  const calorieShares = mealCount === 2
    ? [0.45, 0.55]
    : mealCount === 3
      ? [0.28, 0.37, 0.35]
      : mealCount === 4
        ? [0.25, 0.32, 0.33, 0.10]
        : [0.22, 0.28, 0.30, 0.10, 0.10];
  const estimatedDailyCost = budget === 'economy' ? 6 : budget === 'flexible' ? 18 : 11;
  const target = getNutritionSummary(profile).target;
  return templates.map((day, index) => {
    const baseMeals = day.slice(0, Math.min(mealCount, 3));
    const additions = Array.from({ length: Math.max(0, mealCount - 3) }, (_, extra) =>
      extra === 0 ? 'Fruit and yogurt' : 'Nuts and seasonal fruit');
    const labels = mealNames.slice(0, mealCount);
    const meals = [...baseMeals, ...additions].map((food, mealIndex) => ({
      type: labels[mealIndex],
      name: food,
      calories: Math.round((target * calorieShares[mealIndex]) / 5) * 5,
    }));
    return {
      day: `Day ${index + 1}`,
      meals,
      estimatedCost: estimatedDailyCost,
      currency: profile.currency || 'USD',
    };
  });
}

export function getDayTotals(meals: UserProfile['meals']) {
  return meals.reduce((total, meal) => ({
    calories: total.calories + (Number(meal.calories) || 0),
    protein: total.protein + (Number(meal.protein) || 0),
    carbs: total.carbs + (Number(meal.carbs) || 0),
    fat: total.fat + (Number(meal.fat) || 0),
  }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
}
