import { z } from 'zod';

export const id = z.uuid();
export const date = z.iso.date().refine(value => value >= '1900-01-01', 'Date must be in 1900 or later.');
export const label = z.string().trim().min(1).max(160);
export const reason = z.string().trim().min(3).max(500);
export const quantity = z.number().int().min(1).max(1000000);
export const amount = z.number().int().min(0).max(2147483647);
export const email = z.email().max(254).transform(value => value.toLowerCase());
export const password = z.string().min(12).max(128);
export const payment = z.enum(['cash','card','mobile','other']);
export const catalogItem = z.object({
  sku: label.transform(value => value.toUpperCase()),
  name: label,
  category: label,
  selling_unit: label,
  purchase_unit: label,
  units_per_purchase: quantity,
  price: amount,
  reorder_level: amount
}).refine(item => item.purchase_unit.toLowerCase() !== item.selling_unit.toLowerCase() || item.units_per_purchase === 1,
  { path: ['units_per_purchase'], message: 'Matching purchase and selling units must use a conversion of 1.' });
