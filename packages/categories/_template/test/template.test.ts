import { runCategoryPluginContract } from '@rip/core/testing';
import { createTemplatePlugin } from '../src/index';

runCategoryPluginContract(() => createTemplatePlugin(), {
  valid: [{ title: 'Example item', attributes: { sku: 'ABC-1', referenceValueCents: '12500' } }],
  invalid: [{ sku: '' }, { sku: 'ABC-1', referenceValueCents: '125.00' }, null],
  authFailure: { title: 'Rejected item', attributes: { sku: 'REJECT-1', referenceValueCents: '100' } },
});
