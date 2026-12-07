// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const packageRoot = resolve(import.meta.dirname, '..');
const distDir = resolve(packageRoot, 'dist');
const srcDir = resolve(packageRoot, 'src');

function collectSourceFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test.tsx')
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('@promotion-console/ui-kit artefactos compilados', () => {
  it('genera bundle ESM, declaraciones TypeScript y CSS con directiva use client', () => {
    const jsPath = resolve(distDir, 'index.js');
    const dtsPath = resolve(distDir, 'index.d.ts');
    const cssPath = resolve(distDir, 'ui-kit.css');

    expect(existsSync(jsPath)).toBe(true);
    expect(existsSync(dtsPath)).toBe(true);
    expect(existsSync(cssPath)).toBe(true);

    const jsContent = readFileSync(jsPath, 'utf8');
    expect(jsContent.startsWith('"use client";') || jsContent.startsWith("'use client';")).toBe(
      true,
    );
    expect(jsContent).toContain('react/jsx-runtime');
    expect(jsContent).toContain('Button');
    expect(jsContent).toContain('StatusBadge');
    expect(jsContent).toContain('DataTable');
    expect(jsContent).toContain('PlusIcon');
    expect(jsContent).toContain('SaveIcon');
    expect(jsContent).toContain('RefreshIcon');
    expect(jsContent).toContain('ArrowLeftIcon');
    expect(jsContent).toContain('ArrowRightIcon');
    expect(jsContent).toContain('EditIcon');

    const dtsContent = readFileSync(dtsPath, 'utf8');
    expect(dtsContent).toContain('Button');
    expect(dtsContent).toContain('StatusBadge');
    expect(dtsContent).toContain('DataTable');
    expect(dtsContent).toContain('PlusIcon');
    expect(dtsContent).toContain('SaveIcon');
    expect(dtsContent).toContain('RefreshIcon');
    expect(dtsContent).toContain('ArrowLeftIcon');
    expect(dtsContent).toContain('ArrowRightIcon');
    expect(dtsContent).toContain('EditIcon');

    const iconsDtsPath = resolve(distDir, 'icons/index.d.ts');
    expect(existsSync(iconsDtsPath)).toBe(true);
    const iconsDtsContent = readFileSync(iconsDtsPath, 'utf8');
    expect(iconsDtsContent).not.toContain('.svg?react');
    expect(iconsDtsContent).not.toContain('vite-plugin-svgr');

    const distEntries = readdirSync(distDir, { recursive: true, encoding: 'utf8' });
    expect(
      distEntries.some((entry) => entry.includes('stories') || entry.includes('storybook')),
    ).toBe(false);

    const cssContent = readFileSync(cssPath, 'utf8');
    expect(cssContent).toContain('--pc-color-primary');
    expect(cssContent).toContain('--pc-badge-success-bg');
  });

  it('no contiene dependencias de Next.js ni del dominio de promociones en src', () => {
    const sourceFiles = collectSourceFiles(srcDir);
    expect(sourceFiles.length).toBeGreaterThan(0);

    for (const filePath of sourceFiles) {
      const content = readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/from\s+['"]next/);
      expect(content).not.toContain('@promotion-console/core');
      expect(content).not.toMatch(/PORCENTAJE|MONTO_FIJO|DOS_POR_UNO|PRECIO_ESPECIAL/);
    }
  });
});
