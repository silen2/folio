import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

Object.defineProperty(window.navigator, 'language', {
  value: 'zh-CN',
  configurable: true,
});
Object.defineProperty(window.navigator, 'languages', {
  value: ['zh-CN'],
  configurable: true,
});

afterEach(() => cleanup());
