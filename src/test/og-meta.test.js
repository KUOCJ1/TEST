/* global process */
import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// 分享預覽（Sprint 53-B）：LINE 等不執行 JavaScript，所以 og 標籤要寫在 index.html，圖片要是 1200×630、絕對網址、不要太大。
const root = process.cwd();
const html = readFileSync(join(root, 'index.html'), 'utf8');
const meta = (attr, key) => new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]+)"`).exec(html)?.[1];

describe('og 標籤', () => {
  it('標題、描述、網址、圖片、語系都有；圖片是絕對的 https 網址', () => {
    for (const k of ['og:title', 'og:description', 'og:url', 'og:image', 'og:site_name', 'og:locale', 'og:type']) expect(meta('property', k), k).toBeTruthy();
    expect(meta('property', 'og:image')).toMatch(/^https:\/\/assess\.rong-rise\.com\/og-image\.png$/);
    expect(meta('property', 'og:locale')).toBe('zh_TW');
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
    expect(meta('property', 'og:image:width')).toBe('1200');
    expect(meta('property', 'og:image:height')).toBe('630');
  });

  it('分享圖是 1200×630 的 PNG，小於 300KB（LINE 預覽限制）', () => {
    const file = join(root, 'public/og-image.png');
    const buf = readFileSync(file);
    expect(buf.subarray(1, 4).toString()).toBe('PNG');
    expect(buf.readUInt32BE(16)).toBe(1200);
    expect(buf.readUInt32BE(20)).toBe(630);
    expect(statSync(file).size).toBeLessThan(300 * 1024);
  });
});
