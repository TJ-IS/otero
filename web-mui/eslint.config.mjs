import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const directory = dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({ baseDirectory: directory });

const config = [
  ...compat.extends('next/core-web-vitals'),
  {
    files: ['**/*.jsx'],
    rules: {
      'react/jsx-no-undef': 'error',
      'react/jsx-no-duplicate-props': 'error',
    },
  },
  {
    ignores: ['.next*/**', 'components/liquid-glass/**'],
  },
];

export default config;
