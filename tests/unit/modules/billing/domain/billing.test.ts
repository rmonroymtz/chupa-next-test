import { describe, expect, it } from 'vitest';
import type { RegimenOption, UsoCfdiOption } from '@/modules/billing/application/ports';
import {
  catalogDisplay,
  personTypeLabel,
  regimenesFor,
  usosCfdiFor,
} from '@/modules/billing/domain/billing';

const REGIMENES: RegimenOption[] = [
  { code: '601', label: 'General de Ley Personas Morales', fisica: false, moral: true, usos: [] },
  { code: '605', label: 'Sueldos y Salarios', fisica: true, moral: false, usos: ['S01'] },
  { code: '626', label: 'Simplificado de Confianza', fisica: true, moral: true, usos: [] },
];
const USOS: UsoCfdiOption[] = [
  { code: 'G03', label: 'Gastos en general', fisica: true, moral: true },
  { code: 'D01', label: 'Honorarios médicos', fisica: true, moral: false },
  { code: 'I01', label: 'Construcciones', fisica: false, moral: true },
];

describe('catalog filtering by person type', () => {
  it('keeps only the regimenes of the person type', () => {
    expect(regimenesFor(REGIMENES, 'moral').map((entry) => entry.code)).toEqual(['601', '626']);
    expect(regimenesFor(REGIMENES, 'fisica').map((entry) => entry.code)).toEqual(['605', '626']);
    expect(regimenesFor(REGIMENES, '')).toEqual([]);
  });

  it('keeps only the usos de CFDI of the person type', () => {
    expect(usosCfdiFor(USOS, 'moral').map((entry) => entry.code)).toEqual(['G03', 'I01']);
    expect(usosCfdiFor(USOS, 'fisica').map((entry) => entry.code)).toEqual(['G03', 'D01']);
    expect(usosCfdiFor(USOS, '')).toEqual([]);
  });
});

describe('card display', () => {
  it('shows code and label, or the code alone when the catalog lacks it', () => {
    expect(catalogDisplay('601', REGIMENES)).toBe('601 - General de Ley Personas Morales');
    expect(catalogDisplay('999', REGIMENES)).toBe('999');
    expect(catalogDisplay('', REGIMENES)).toBe('');
  });

  it('labels the person type like the legacy card', () => {
    expect(personTypeLabel('moral')).toBe('Moral');
    expect(personTypeLabel('fisica')).toBe('Física');
  });
});
