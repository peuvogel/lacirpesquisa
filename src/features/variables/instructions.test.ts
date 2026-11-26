import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { downloadedRunCommand, packageCommand, troubleshootingFor } from './instructions';

const temShell = (sh: string) => { try { execFileSync(sh, ['-c', 'true']); return true; } catch { return false; } };

describe('rodar o script baixado (armadilha do download duplicado)', () => {
  it('Windows: pega o lacir_coleta*.py mais recente de Downloads e avisa se não houver nenhum', () => {
    const cmd = downloadedRunCommand('windows');
    expect(cmd).toContain(`Get-ChildItem -Filter 'lacir_coleta*.py' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1`);
    expect(cmd).toContain('$n = $f.Name;');
    expect(cmd).toContain('uv run $n');
    expect(cmd).toContain('Não achei nenhum lacir_coleta*.py em Downloads');
    expect(cmd).not.toMatch(/uv run lacir_coleta\.py/);
  });

  for (const sh of ['bash', 'zsh']) {
    it.skipIf(!temShell(sh))(`Mac/Linux (${sh}): roda o mais recente, aceita "lacir_coleta (1).py" e ignora download pela metade`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'lacir-dl-'));
      const rodar = () => execFileSync(sh, ['-c', `uv() { echo "UV:[$*]"; }; ${downloadedRunCommand('mac').replace('cd ~/Downloads', `cd "${dir}"`)}`], { encoding: 'utf-8' });
      try {
        expect(rodar()).toContain('Não achei nenhum lacir_coleta*.py em Downloads');
        const arquivo = (nome: string, minutos: number) => {
          writeFileSync(join(dir, nome), '#');
          const t = new Date(Date.UTC(2026, 10, 25, 12, minutos));
          utimesSync(join(dir, nome), t, t);
        };
        arquivo('lacir_coleta.py', 0);
        arquivo('lacir_coleta (1).py', 30);
        arquivo('lacir_coleta-2.py', 10);
        arquivo('lacir_coleta (2).py.crdownload', 59);
        expect(rodar()).toContain('UV:[run lacir_coleta (1).py]');
        arquivo('lacir_coleta-2.py', 45);
        expect(rodar()).toContain('UV:[run lacir_coleta-2.py]');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  it('o tutorial de problemas explica a rede bloqueada, onde ficam os arquivos e como limpar', () => {
    const ids = troubleshootingFor('mac').map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['ftp', 'disk', 'where']));
    const ftp = troubleshootingFor('windows').find((t) => t.id === 'ftp')!;
    expect(ftp.porque).toMatch(/UFBA-VISITANTE/);
    expect(ftp.passos.some((p) => p.cmd === 'uv run lacir_coleta.py --testar-rede')).toBe(true);
  });
});

describe('comando curto pelo pacote lacir-coletor', () => {
  const plan = { versao: '1.0.0', receita: 'L1q1ZKoGAA-_x9Z', pyarrow: false };

  it('é uma linha só, com a versão fixada, Python 3.12 e a receita sem aspas', () => {
    for (const os of ['mac', 'linux', 'windows'] as const) {
      const cmd = packageCommand(os, plan);
      expect(cmd).not.toContain('\n');
      expect(cmd.endsWith(' uvx --python 3.12 lacir-coletor@1.0.0 L1q1ZKoGAA-_x9Z')).toBe(true);
    }
    expect(packageCommand('windows', plan)).toMatch(/^if \(-not \(Get-Command uv -ErrorAction SilentlyContinue\)\) \{ powershell -ExecutionPolicy ByPass/);
    expect(packageCommand('mac', { ...plan, pyarrow: true })).toContain('uvx --python 3.12 --with pyarrow==26.0.1 lacir-coletor@1.0.0 L1');
  });

  for (const sh of ['sh', 'bash', 'zsh']) {
    it.skipIf(!temShell(sh))(`${sh}: com o uv instalado, não chama o instalador e passa a receita intacta ao uvx`, () => {
      const stub = 'uv() { :; }; curl() { echo instalador; }; uvx() { printf "[%s]" "$@"; }; ';
      const out = execFileSync(sh, ['-c', stub + packageCommand('mac', { ...plan, pyarrow: true })], { encoding: 'utf-8' });
      expect(out).toBe('[--python][3.12][--with][pyarrow==26.0.1][lacir-coletor@1.0.0][L1q1ZKoGAA-_x9Z]');
    });
  }
});
