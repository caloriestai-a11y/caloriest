export type Goal = 'lose' | 'gain' | 'maintain';
export type ActivityLevel = 'sedentary' | 'low' | 'moderate' | 'active';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snacks' | string;

export interface MealEntry {
  id: string;
  name: string;
  date: string;
  mealType: MealType;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  grams?: number;
  vitamins?: string[];
  source?: 'ai' | 'manual';
}

export interface DailyActivity {
  water: number;
  steps: number;
}

export interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  country: string;
  height: number;
  age: number;
  currentWeight: number;
  targetWeight: number;
  goal: Goal;
  goalWeeks: number;
  mealsPerDay: number;
  activity: ActivityLevel;
  dailyTarget: number;
  meals: MealEntry[];
  water: number;
  steps: number;
  dailyLogs?: Record<string, DailyActivity>;
  budget: 'economy' | 'balanced' | 'flexible';
  currency: string;
  language?: string;
  onboardingComplete?: boolean;
  registeredAt?: string;
  lastSignInAt?: string;
}

export interface NutritionSummary {
  bmr: number;
  tdee: number;
  target: number;
  projectedWeight: number;
  projectedWeeklyChange: number;
}

export interface FoodAnalysis {
  name: string;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  vitamins: string[];
  rating: 'beneficial' | 'balanced' | 'limit';
  pros: string;
  cons: string;
  recommendation: string;
}
