import { ALL_CHIP, FAVORITES_CHIP, filterRecipes, recipeFilterChips, type FilterableRecipe } from './recipeFilter';

function recipe(overrides: Partial<FilterableRecipe> = {}): FilterableRecipe {
  return {
    name: 'Roast Chicken',
    summary: '',
    cuisine: '',
    course: '',
    tags: '',
    is_favorite: false,
    ingredients: [],
    ...overrides,
  };
}

describe('recipeFilterChips', () => {
  it('lists All, Favorites, then courses by frequency', () => {
    const chips = recipeFilterChips([
      recipe({ course: 'Dinner', is_favorite: true }),
      recipe({ course: 'dinner' }),
      recipe({ course: 'Baking' }),
      recipe({ course: 'Lunch' }),
      recipe({ course: 'Lunch' }),
      recipe({ course: 'Dinner' }),
    ]);
    expect(chips).toEqual([ALL_CHIP, FAVORITES_CHIP, 'Dinner', 'Lunch', 'Baking']);
  });

  it('omits Favorites when nothing is a favorite, and blank courses', () => {
    expect(recipeFilterChips([recipe({ course: '  ' }), recipe({ course: 'Snack' })])).toEqual([ALL_CHIP, 'Snack']);
  });

  it('caps course chips at four, ties alphabetical', () => {
    const courses = ['E', 'D', 'C', 'B', 'A'].map((course) => recipe({ course }));
    expect(recipeFilterChips(courses)).toEqual([ALL_CHIP, 'A', 'B', 'C', 'D']);
  });
});

describe('filterRecipes', () => {
  const chicken = recipe({ name: 'Roast Chicken', course: 'Dinner', is_favorite: true, ingredients: [{ name: 'lemon' }] });
  const soup = recipe({ name: 'Tomato Soup', course: 'Lunch', tags: 'vegetarian, quick', summary: 'Silky and bright' });
  const cookies = recipe({ name: 'Brown Butter Cookies', course: 'Baking', cuisine: 'American' });
  const all = [chicken, soup, cookies];

  it('returns everything for All with an empty query', () => {
    expect(filterRecipes(all, '  ', ALL_CHIP)).toEqual(all);
  });

  it('filters by Favorites and by course, case-insensitively', () => {
    expect(filterRecipes(all, '', FAVORITES_CHIP)).toEqual([chicken]);
    expect(filterRecipes(all, '', 'lunch')).toEqual([soup]);
  });

  it.each([
    ['chicken', 'name'],
    ['LEMON', 'ingredient'],
    ['vegetarian', 'tag'],
    ['silky', 'summary'],
    ['american', 'cuisine'],
  ])('matches %j by %s', (query) => {
    expect(filterRecipes(all, query, ALL_CHIP)).toHaveLength(1);
  });

  it('requires every term and combines with the chip', () => {
    expect(filterRecipes(all, 'tomato quick', ALL_CHIP)).toEqual([soup]);
    expect(filterRecipes(all, 'tomato cookies', ALL_CHIP)).toEqual([]);
    expect(filterRecipes(all, 'chicken', 'Lunch')).toEqual([]);
  });
});
