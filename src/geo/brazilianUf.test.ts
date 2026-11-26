import { describe, expect, it } from 'vitest';
import { UF_LIST } from '@/routes/mapas/ufCodes';
import { resolveBrazilianUf, ufHeaderEvidence } from './brazilianUf';

describe('identificação de unidades federativas brasileiras', () => {
  it('reconhece nome, sigla e código IBGE de todas as 27 UFs', () => {
    expect(UF_LIST).toHaveLength(27);
    for (const uf of UF_LIST) {
      expect(resolveBrazilianUf(uf.name.toUpperCase())).toEqual({ status: 'matched', uf, tag: 'name' });
      expect(resolveBrazilianUf(uf.sigla.toLowerCase())).toEqual({ status: 'matched', uf, tag: 'sigla' });
      expect(resolveBrazilianUf(uf.ibgeCode)).toEqual({ status: 'matched', uf, tag: 'code' });
    }
  });

  it('aceita marcadores compostos da mesma UF, acentos, pontuação e diferenças de maiúsculas', () => {
    for (const value of [' 29 Bahia ', 'BA – BAHIA (29)', 'Estado da Bahia', 'UF: bA', '29BA']) {
      expect(resolveBrazilianUf(value)).toMatchObject({ status: 'matched', uf: { sigla: 'BA', name: 'Bahia', ibgeCode: '29' } });
    }
    expect(resolveBrazilianUf('35 - sao   PAULO (sp)')).toMatchObject({ status: 'matched', uf: { sigla: 'SP', name: 'São Paulo' } });
    expect(resolveBrazilianUf('ESPÍRITO SANTO')).toMatchObject({ status: 'matched', uf: { sigla: 'ES' } });
  });

  it('mantém etiquetas não reconhecidas e informações conflitantes como problemas distintos', () => {
    expect(resolveBrazilianUf('BA / São Paulo')).toEqual({ status: 'ambiguous', candidates: ['BA', 'SP'] });
    expect(resolveBrazilianUf('Rio Grande do Sul / Rio Grande do Norte')).toEqual({ status: 'ambiguous', candidates: ['RN', 'RS'] });
    for (const value of ['Brasil', '99', 'Salvador', '2927408', 'hospital de Bahia', '-29', '29.0']) {
      expect(resolveBrazilianUf(value)).toEqual({ status: 'unknown' });
    }
  });

  it('distingue cabeçalhos de UF de estados clínicos ou civis', () => {
    for (const name of ['UF', 'UF de Residência', 'CD_UF', 'sigla_uf', 'aux_uf_int', 'Código da UF', 'state_code']) {
      expect(ufHeaderEvidence(name)).toBe('explicit');
    }
    expect(ufHeaderEvidence('Código do Estado')).toBe('state');
    expect(ufHeaderEvidence('Estado civil')).toBeUndefined();
    expect(ufHeaderEvidence('Estado clínico')).toBeUndefined();
  });
});
