import { configDefaults, defineConfig } from 'vitest/config';

// billing/ and cloud/ are their own packages with their own tests
export default defineConfig({ test: { exclude: [...configDefaults.exclude, 'billing/**', 'cloud/**'] } });
