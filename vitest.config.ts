import { configDefaults, defineConfig } from 'vitest/config';

// billing/ is its own package with its own tests
export default defineConfig({ test: { exclude: [...configDefaults.exclude, 'billing/**'] } });
