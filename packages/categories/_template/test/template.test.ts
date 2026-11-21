import { runCategoryPluginContract } from '@rip/core/testing';
import catalogJson from '../data/catalog.json' with { type: 'json' };
import { createTemplatePlugin, parseTemplateCatalog } from '../src/index';

const item = { brand: 'Example Co', model: 'Model A', sku: 'ABC-1', referenceValueCents: '12500' };

runCategoryPluginContract(() => createTemplatePlugin(), {
  valid: [{ title: 'Example Co Model A', attributes: item }],
  invalid: [{ ...item, sku: '' }, { ...item, referenceValueCents: '125.00' }, null],
  authFailure: { title: 'Rejected item', attributes: { ...item, sku: 'REJECT-1' } },
  catalog: parseTemplateCatalog(catalogJson),
});
