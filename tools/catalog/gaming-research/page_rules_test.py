"""python3 tools/catalog/gaming-research/page_rules_test.py (run by packages/categories/gaming/test/reader.test.ts)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from page_rules import own_stock, selling_price, you_save  # noqa: E402


class PageRules(unittest.TestCase):
    def test_you_save_by_the_title_is_a_markdown_at_the_last_price(self):
        main = 'Display Stand for Super NES Game Cartridges - Trogg Tech $5.99 $4.49 (You save $1.50) Quantity Add to Cart'
        self.assertTrue(you_save(main))
        self.assertEqual(selling_price(main), (5.99, 4.49))

    def test_one_price_is_not_a_markdown(self):
        main = '3DO Xport ODE Vertical Stand - Humble Bazooka $14.99 (No reviews yet) Write a Review'
        self.assertFalse(you_save(main))
        self.assertEqual(selling_price(main), (None, None))

    def test_you_save_far_down_belongs_to_another_product(self):
        main = 'Some Stand $14.99 ' + 'x' * 500 + ' Related: Other Stand $5.99 $4.49 (You save $1.50)'
        self.assertFalse(you_save(main))

    def test_bigcommerce_stock_is_only_the_own_flag(self):
        self.assertEqual(own_stock('stoneagegamer.com', {'ownFlags': {'instock': 'true', 'purchasable': 'true'}, 'stockText': ['Add to Cart']}), 'InStock')
        self.assertEqual(own_stock('stoneagegamer.com', {'ownFlags': {'instock': 'false'}, 'stockText': ['in stock', 'Add to Cart']}), 'OutOfStock')
        self.assertEqual(own_stock('stoneagegamer.com', {'ownFlags': {'instock': 'true', 'purchasable': 'false'}}), 'OutOfStock')
        self.assertEqual(own_stock('stoneagegamer.com', {'stockText': ['in stock', 'Add to Cart']}), 'OutOfStock')

    def test_stoneagegamer_preorder_is_not_in_stock(self):
        self.assertEqual(own_stock('stoneagegamer.com', {'ownFlags': {'instock': 'true', 'purchasable': 'true'}, 'preorder': 'Expected release date is Dec 23rd 2026'}), 'PreOrder')

    def test_powera_backorder_is_not_in_stock(self):
        self.assertEqual(own_stock('www.powera.com', {'ldAvail': 'https://schema.org/InStock', 'backorder': 'item(s) are backordered. Expected in stock 02/05/2027'}), 'BackOrder')
        self.assertEqual(own_stock('www.powera.com', {'ldAvail': 'https://schema.org/InStock'}), '')


if __name__ == '__main__':
    unittest.main()
