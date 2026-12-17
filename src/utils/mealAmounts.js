import { numberOptions, withCurrentOption } from './wheelOptions.js';

const gramOptions = [{ value: 1, label: '1 g' }, ...numberOptions(5, 2000, (value) => `${value} g`, 5)];
const calorieOptions = numberOptions(0, 3000, (value) => `${value} kcal`, 10);

export function optionsForAmount(field, currentValue) {
  const grams = field === 'grams';
  return withCurrentOption(grams ? gramOptions : calorieOptions, currentValue, grams ? 'g' : 'kcal');
}

function nutrients({ grams, calories, protein, carbs, fat }) {
  return { grams, calories, protein, carbs, fat };
}

// Keep the food independent from the source log, its date and any AI review state.
export function mealItem(item) {
  const { foodId = '', name, portionText = `${item.grams}g`, portionBasis } = item;
  const result = { foodId, name, portionText, ...nutrients(item) };
  if (portionBasis) result.portionBasis = nutrients(portionBasis);
  return result;
}

function scaleNutrition(basis, grams) {
  const macro = (value) => Number(((value * grams) / basis.grams).toFixed(1));
  return {
    calories: Math.round((basis.calories * grams) / basis.grams),
    protein: macro(basis.protein),
    carbs: macro(basis.carbs),
    fat: macro(basis.fat)
  };
}

export function foodNutrition(food, grams) {
  return scaleNutrition({ ...food, grams: 100, calories: food.kcalPer100g }, grams);
}

export function resizeMeal(item, grams, food) {
  if (grams === item.grams || (!food && !(item.grams > 0))) return item;
  const resized = { ...item, grams, portionText: `${grams}g` };
  if (food) return { ...resized, ...foodNutrition(food, grams) };

  // Scale AI estimates and deleted custom foods from the original, unrounded portion.
  const portionBasis = item.portionBasis ?? nutrients(item);
  return { ...resized, portionBasis, ...scaleNutrition(portionBasis, grams) };
}
