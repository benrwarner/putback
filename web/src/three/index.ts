import { lazy } from 'react';
import type { Category, ModelRef } from '../../../src/core/types.js';

export interface ModelViewProps {
  src?: string;
  format?: ModelRef['format'];
  package?: string;
  category: Category;
  /** Helps the stand-in shape when there is no src ("Pin header 2x5"). */
  name?: string;
  autoRotate?: boolean;
}

/** Put it in a <Suspense>, in a box with a height. It fills the box. */
export const ModelView = lazy(() => import('./ModelView.js'));
