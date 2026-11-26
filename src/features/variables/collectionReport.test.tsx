import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AnalysisRun } from '@/features/advanced-analysis/recipe';
import { buildAiTechnicalReport } from '@/features/advanced-analysis/aiTechnicalReport';
import { StudyContextBar } from '@/features/tests/shared/StudyContextBar';
import { readAdvancedXlsxTables } from '@/shared/data-input/xlsxReader';
import { flowFromRun, walk, type FlowNode } from '@/shared/flow/studyFlow';
import { collectionMethodsText, collectionProvenanceLines, collectionStudyContext, columnOrigin } from './collectionReport';
import { isCollectionWorkbook, parseCollectionJson, parseCollectionWorkbook } from './collectionSchema';
import type { CollectionMetadata } from './types';

// Planilha REAL gerada pelo script no teste ponta a ponta: Sergipe, J86, jan–mar/2024 (SIH/SUS + Censo 2022 + NASA POWER + calendário).
const FIXTURE = resolve(process.cwd(), 'src/features/variables/testData/coleta-se-j86-2024t1.xlsx');
let collection: CollectionMetadata;
let sheetNames: string[];

beforeAll(async () => {
  const bytes = readFileSync(FIXTURE);
  const tables = await readAdvancedXlsxTables(new File([bytes], 'dados.xlsx'));
  sheetNames = tables.map(({ name }) => name);
  collection = parseCollectionWorkbook(tables)!;
});

function runWith(meta: CollectionMetadata): AnalysisRun {
  return {
    version: 1, engine: 'LACIR Estatística 1.0', executedAt: '2026-11-24T15:00:00.000Z', dataName: 'dados.xlsx', formula: 'aih_j86_empiema ~ temperatura_media_c',
    missingPolicy: 'complete-cases', references: {},
    recipe: { version: 1, fingerprint: 'f'.repeat(64), sheet: 'dados', question: 'Temperatura e empiema', model: 'poisson', outcome: 'aih_j86_empiema', variance: 'robust',
      predictors: [{ column: 'temperatura_media_c', kind: 'numeric' }], interactions: [], filters: [] },
    cohort: { imported: 225, empty: 0, filtered: 0, missing: 0, analyzed: 225, events: 5, attrition: { filters: [], missing: [] } },
    result: { coefficients: [], covariance: [], confidenceCritical: 1.96, warnings: [], predictions: [], deviance: 0, dispersion: 1, observedZeros: 0, expectedZeros: 0, dfResid: 1 },
    collection: meta,
  } as unknown as AnalysisRun;
}

describe('reimportação da coleta (planilha real)', () => {
  it('lê as seis abas pelo leitor do site e reconhece a coleta', () => {
    expect(sheetNames).toEqual(['dados', 'metadados', 'proveniencia', 'fluxo', 'contexto', 'parametros']);
    expect(isCollectionWorkbook(sheetNames)).toBe(true);
    expect(collection.linhas).toBe(225);
    expect(collection.contexto.cids).toEqual([{ codigo: 'J86', rotulo: 'Empiema pleural (J86)' }]);
    expect(collection.contexto.municipios_n).toBe(75);
    expect(collection.metadados.find(({ variavel }) => variavel === 'aih_j86_empiema')?.ferramenta_extracao).toMatch(/datasus-dbc 0\.1\.3/);
    expect(collection.proveniencia).toHaveLength(85);
    expect(collection.fluxo.find(({ etapa }) => etapa === 'Recortes CID/SIGTAP')).toMatchObject({ n_antes: 28809, excluidos: 28804, n_depois: 5 });
    expect((collection.parametros as { periodo: { inicio: string } }).periodo.inicio).toBe('2024-01');
  });

  it('o lacir-coleta.json traz o mesmo conteúdo das abas', () => {
    const json = parseCollectionJson(readFileSync(FIXTURE.replace('.xlsx', '.json'), 'utf-8'))!;
    expect(json.contexto.cids).toEqual(collection.contexto.cids);
    expect(json.metadados.map(({ variavel }) => variavel)).toEqual(collection.metadados.map(({ variavel }) => variavel));
    expect(json.fluxo).toHaveLength(collection.fluxo.length);
  });

  it('preenche o contexto do estudo sozinho (CID, território, anos e variáveis)', async () => {
    const detected = collectionStudyContext(collection);
    expect(detected.cids.map(({ code }) => code)).toEqual(['J86']);
    expect(detected.groupsLabel).toBe('Sergipe (residência)');
    expect(detected.studyNote).toBe('2024');
    expect(detected.variablesLabel).toMatch(/Fontes: .*SIH\/SUS.*Granularidade mensal/);
    const onChange = vi.fn();
    render(<StudyContextBar testKey="advanced-series" value={{ cids: [] }} onChange={onChange} detectedContext={detected} detectedCids={detected.cids} />);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)![0]).toMatchObject({
      cids: [{ code: 'J86', origin: 'table' }], groupsLabel: 'Sergipe (residência)', studyNote: '2024', variablesLabel: detected.variablesLabel,
    });
  });

  it('o fluxograma antepõe a extração (fontes com n, exclusões, coorte) à atrição da análise', () => {
    const flow = flowFromRun(runWith(collection));
    const nodes: FlowNode[] = [];
    walk(flow.root, (node) => nodes.push(node));
    expect(flow.root.title).toBe('Registros identificados nas fontes de dados');
    expect(flow.root.n).toBe(295076);
    expect(flow.root.detail).toMatch(/SIH\/SUS: n = 295\.076/);
    expect(flow.root.exclusions.map(({ n }) => n)).toEqual([266267, 28804]);
    expect(nodes[1]).toMatchObject({ title: 'Registros extraídos para a base de análise', n: 5 });
    expect(nodes[1]!.detail).toMatch(/Sergipe \(75 municípios, residência\).*CID-10 J86/);
    expect(nodes[2]).toMatchObject({ n: 225 });
    expect(flow.note).toMatch(/Coletor de variáveis LACIR/);
  });

  it('o relatório para IA ganha a proveniência por variável', () => {
    const report = buildAiTechnicalReport(runWith(collection));
    expect(report).toMatch(/## 2\. Data provenance/);
    expect(report).toMatch(/- aih_j86_empiema(?: \(unit: [^)]+\))?: Ministério da Saúde — SIH\/SUS \(DATASUS\); SIH\/SUS; DIAG_PRINC começa com J86.*extracted with FTP DATASUS \(\.dbc\) · datasus-dbc 0\.1\.3.*on 2026-11-24/);
    expect(report).toMatch(/- temperatura_media_c(?: \(unit: [^)]+\))?: NASA — POWER\/MERRA-2 \(GMAO\).*POWER Daily API v2\.10\.5/);
    expect(report).toMatch(/\[SIH\/SUS\] Território: residência \(MUNIC_RES\) fora dos 75 municípios \(before 295\.076, excluded 266\.267, after 28\.809\)/);
    expect(collectionProvenanceLines(collection).length).toBeGreaterThan(20);
  });

  it('gera texto de métodos em português e origem por coluna', () => {
    const text = collectionMethodsText(collection);
    expect(text).toMatch(/^Os dados foram obtidos de .*Ministério da Saúde — SIH\/SUS \(DATASUS\) \(variáveis aih_j86_empiema\), por meio de FTP DATASUS/);
    expect(text).toMatch(/75 municípios, segundo o município de residência\), no período de 01\/01\/2024 a 31\/03\/2024, com granularidade mensal\. Foram selecionados os códigos da CID-10 J86\./);
    expect(columnOrigin(collection, 'populacao_2022')).toMatch(/IBGE — Censo Demográfico 2022/);
    expect(columnOrigin(collection, 'inexistente')).toBeUndefined();
  });
});
