import { categorizeGroceryItem } from './groceryCategorizer';

// Ported 1:1 from TestFixtures/TestGroceryCategorizer.swift (31 assertions).

describe('categorizeGroceryItem', () => {
  describe('one representative per category', () => {
    it.each([
      ['apple', 'Produce'],
      ['milk', 'Dairy'],
      ['chicken', 'Meat'],
      ['bread', 'Bakery'],
      ['rice', 'Dry & Canned'],
      ['coffee', 'Beverages'],
      ['chips', 'Snacks'],
      ['ketchup', 'Condiments'],
      ['cumin', 'Spices'],
      ['soap', 'Household'],
      ['ice cream', 'Frozen'],
    ])('%s -> %s', (item, expected) => {
      expect(categorizeGroceryItem(item)).toBe(expected);
    });
  });

  describe('compound overrides', () => {
    it.each([
      ['chicken broth', 'Dry & Canned'],
      ['onion soup mix', 'Dry & Canned'],
      ['cake mix', 'Dry & Canned'],
    ])('%s -> %s', (item, expected) => {
      expect(categorizeGroceryItem(item)).toBe(expected);
    });
  });

  describe('multi-word and spices', () => {
    it.each([
      ['bell pepper', 'Produce'],
      ['cream cheese', 'Dairy'],
      ['ground beef', 'Meat'],
      ['peanut butter', 'Dry & Canned'],
      ['garam masala', 'Spices'],
      ['chili powder', 'Spices'],
      ['vanilla extract', 'Spices'],
    ])('%s -> %s', (item, expected) => {
      expect(categorizeGroceryItem(item)).toBe(expected);
    });
  });

  describe('category priority', () => {
    it('garlic outranks clove', () => {
      expect(categorizeGroceryItem('cloves garlic minced')).toBe('Produce');
    });
    it('chicken multi-word match', () => {
      expect(categorizeGroceryItem('chicken thighs')).toBe('Meat');
    });
  });

  describe('baking and dry & canned', () => {
    it.each([
      ['baking powder', 'Dry & Canned'],
      ['flour', 'Dry & Canned'],
      ['cornstarch', 'Dry & Canned'],
      ['Granulated Sugar Or Honey', 'Dry & Canned'],
    ])('%s -> %s', (item, expected) => {
      expect(categorizeGroceryItem(item)).toBe(expected);
    });
  });

  describe('edge cases', () => {
    it('trims whitespace', () => {
      expect(categorizeGroceryItem('  Milk  ')).toBe('Dairy');
    });
    it('handles all caps', () => {
      expect(categorizeGroceryItem('CHICKEN')).toBe('Meat');
    });
    it('empty -> Other', () => {
      expect(categorizeGroceryItem('')).toBe('Other');
    });
    it('build67 regression (embedded size/weight)', () => {
      expect(categorizeGroceryItem('16-Oz (450G) Tomato Sauce')).toBe('Dry & Canned');
    });
  });

  describe('expanded vocabulary (common freehand items that used to land in Other)', () => {
    it.each([
      ['capsicum', 'Produce'],
      ['rocket', 'Produce'],
      ['beetroot', 'Produce'],
      ['spring onions', 'Produce'],
      ['fresh coriander', 'Produce'],
      ['natural yoghurt', 'Dairy'],
      ['halloumi', 'Dairy'],
      ['firm tofu', 'Dairy'],
      ['creme fraiche', 'Dairy'],
      ['beef mince', 'Meat'],
      ['lamb chops', 'Meat'],
      ['chicken thighs', 'Meat'],
      ['barramundi', 'Meat'],
      ['passata', 'Dry & Canned'],
      ['coconut cream', 'Dry & Canned'],
      ['tinned tomatoes', 'Dry & Canned'],
      ['muesli', 'Dry & Canned'],
      ['udon noodles', 'Dry & Canned'],
      ['lollies', 'Snacks'],
      ['salted peanuts', 'Snacks'],
      ['corn chips', 'Snacks'],
      ['soft drink', 'Beverages'],
      ['cordial', 'Beverages'],
      ['tahini', 'Condiments'],
      ['gherkins', 'Condiments'],
      ['black pepper', 'Spices'],
      ['chilli flakes', 'Spices'],
      ['ground ginger', 'Spices'],
      ['dried oregano', 'Spices'],
      ['dumplings', 'Frozen'],
      ['ice', 'Frozen'],
      ['toothpaste', 'Household'],
      ['shampoo', 'Household'],
      ['tin foil', 'Household'],
      ['bin liners', 'Household'],
      ['toilet roll', 'Household'],
      ['toast', 'Bakery'],
      ['birthday card', 'Household'],
    ])('%s -> %s', (item, expected) => {
      expect(categorizeGroceryItem(item)).toBe(expected);
    });
  });

  describe('fuzzy fallback for misspellings', () => {
    it.each([
      ['brocoli', 'Produce'],
      ['bannana', 'Produce'],
      ['zuchini', 'Produce'],
      ['tomatoe', 'Produce'],
      ['milz', 'Dairy'],
      ['yougurt', 'Dairy'],
      ['sasuage', 'Meat'],
      ['spagetti', 'Dry & Canned'],
      ['ketchap', 'Condiments'],
      ['tumeric', 'Spices'],
    ])('%s -> %s', (item, expected) => {
      expect(categorizeGroceryItem(item)).toBe(expected);
    });

    it.each(['stamps', 'envelopes', 'gift', 'lightswitch', 'xyz'])(
      'leaves unrelated words in Other: %s',
      (item) => {
        expect(categorizeGroceryItem(item)).toBe('Other');
      },
    );

    it('does not fuzzy-match across first letters', () => {
      // "toast" is exact Bakery now, but "boast" must not drift to "roast"/"toast".
      expect(categorizeGroceryItem('boast')).toBe('Other');
    });
  });
});
