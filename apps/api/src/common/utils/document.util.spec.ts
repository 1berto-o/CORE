
import { isValidCnpj, isValidCpf, onlyDigits } from './document.util';

describe('document.util', () => {
  it('validates CPF', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
    expect(isValidCpf('11111111111')).toBe(false);
  });
  it('validates CNPJ', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
    expect(isValidCnpj('11222333000100')).toBe(false);
  });
  it('strips digits', () => {
    expect(onlyDigits('12.3')).toBe('123');
  });
});
