import { Suspense, useState } from 'react';
import type { Category, ModelRef, PartView } from '../../../src/core/types';
import { PartIcon } from '../icons/index';
import { ModelView } from '../three/index';
import { fileUrl } from '../lib/api';

type Pictured = Pick<PartView, 'category' | 'icon' | 'imageKey' | 'name' | 'package'>;
/** The person's own photo, or the drawn icon for this kind of part. Always beside a name, so it is decorative. */
export function Pic({ part, className = '' }: { part: Pictured; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span className={`pic ${className}`} aria-hidden="true">
      {part.imageKey && broken !== part.imageKey
        ? <img src={fileUrl(part.imageKey)} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(part.imageKey)} />
        : <PartIcon category={part.category} icon={part.icon} name={part.name} package={part.package} size="100%" />}
    </span>
  );
}
export function Model({ model, category, pkg, name }: { model: ModelRef | null; category: Category; pkg: string; name: string }) {
  return (
    <Suspense fallback={<p className="quiet">Loading the 3D model</p>}>
      <ModelView {...(model && { src: fileUrl(model.key), format: model.format })} package={pkg} category={category} name={name} />
    </Suspense>
  );
}
